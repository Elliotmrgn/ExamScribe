import { quizSummary } from './grading.js';
// ExamScribe cache + backup store.
// Scraped question banks are cached in IndexedDB keyed by a fingerprint of
// the PDF (name + size + sampled byte hash) so a book only needs to be
// scraped once. Banks can also be exported/imported as JSON files for
// portable backups.

import { assignQuestionIds, validateBook, validateSnapshot } from './banks.js';

import { identity, watchAccount } from './auth.js';

// A tab holds one immutable scope. Never carry a pending write into a different account.
const scope = identity();
const DB_NAME = scope ? 'examscribe:' + scope : 'examscribe';
export const currentBankKey = scope ? DB_NAME + ':currentBank' : 'examscribe.currentBank';
watchAccount(() => location.replace(new URL('../index.html',import.meta.url)));
const DB_VERSION = 4;
const ledger = 'changes';
const dataStores = ['banks','results','study'];

// Coalesce writes by local key. Acknowledgements must match the exact operation.
function resultUuid(record) {
  return /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(record?.session) ? record.session : undefined;
}

function dirty(tx, entity, id, removed=false, initialUuid) {
  if (!scope) return;
  tx.addEventListener('complete',()=>window.dispatchEvent(new Event('studychange')),{once:true});
  const store=tx.objectStore(ledger);
  const read=store.get([entity,id]);
  read.onsuccess=()=>store.put({
    ...read.result, entity, id, removed, pending:removed && entity==='study'?0:1,
    uuid:read.result?.uuid ?? initialUuid ?? crypto.randomUUID(), operation:crypto.randomUUID()
  });
}

function edit(db,...stores) {
  return db.transaction([...stores,ledger],'readwrite');
}

const BANKS_STORE = 'banks';
const RESULTS_STORE = 'results';

function openDb(name=DB_NAME) {
  if (identity() !== scope) return Promise.reject(new Error('Account changed. Reopen your library.'));
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(name, DB_VERSION);
    req.onupgradeneeded = event => {
      const db = req.result;
      if (!db.objectStoreNames.contains(BANKS_STORE)) {
        db.createObjectStore(BANKS_STORE, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(RESULTS_STORE)) {
        const store = db.createObjectStore(RESULTS_STORE, { keyPath: 'id', autoIncrement: true });
        store.createIndex('bankId', 'bankId');
      }
      if (event.oldVersion < 3) db.createObjectStore('study', { keyPath: 'id' });
      const changes=db.createObjectStore(ledger,{keyPath:['entity','id']});
      changes.createIndex('pending','pending');
      if (scope && name===DB_NAME) {
        for (const entity of dataStores) {
          const keys=req.transaction.objectStore(entity).openKeyCursor();
          keys.onsuccess=()=>{
            if (!keys.result) return;
            dirty(req.transaction,entity,keys.result.key);
            keys.result.continue();
          };
        }
      }
      if (event.oldVersion === 1) {
        const cursor = req.transaction.objectStore(BANKS_STORE).openCursor();
        cursor.onsuccess = () => {
          const row = cursor.result;
          if (!row) return;
          const record = row.value;
          assignQuestionIds(record.book);
          row.update(record);
          row.continue();
        };
      }
    };
    req.onblocked = () => reject(new Error('Close other ExamScribe tabs and reload to upgrade.'));
    req.onsuccess = () => {
      const db = req.result;
      db.onversionchange = () => db.close();
      resolve(db);
    };
    req.onerror = () => reject(req.error);
  });
}

// Fingerprint: name + size + a hash of samples from the head/middle/tail.
// Fast (never reads the whole file) and collision-safe for our purposes.
export async function fingerprintPdf(file) {
  const samples = [];
  const chunk = 64 * 1024;
  const positions = [0];
  if (file.size > chunk * 2) positions.push(Math.floor(file.size / 2));
  if (file.size > chunk) positions.push(file.size - chunk);
  for (const pos of positions) {
    const buf = await file.slice(pos, Math.min(pos + chunk, file.size)).arrayBuffer();
    samples.push(new Uint8Array(buf));
  }
  const data = new Uint8Array(samples.reduce((s, a) => s + a.length, 0));
  let off = 0;
  for (const s of samples) { data.set(s, off); off += s.length; }
  const hashBuf = await crypto.subtle.digest('SHA-256', data);
  const hash = [...new Uint8Array(hashBuf)].map(b => b.toString(16).padStart(2, '0')).join('');
  return `${file.name}::${file.size}::${hash.slice(0, 32)}`;
}

export async function saveBank(book, file) {
  if (!book.stats.questions) throw new Error('No questions found in this PDF.');
  assignQuestionIds(book);
  const id = await fingerprintPdf(file);
  book.source.fileName = file.name;
  book.source.fileSize = file.size;
  return writeBook(id,book);
}

// A repeat import must not replace local corrections. Editors use an optimistic
// revision check so a second tab cannot silently overwrite a newer save.
async function writeBook(id, book, editing = false) {
  const db = await openDb();
  const tx = edit(db,BANKS_STORE);
  db.close();
  const store = tx.objectStore(BANKS_STORE);
  const req = store.get(id);
  return new Promise((resolve,reject) => {
    req.onsuccess = () => {
      const current = req.result;
      if (editing && (!current || current.book.editToken !== book.editToken)) {
        tx.abort();
        return;
      }
      if (!editing && current?.book.editToken) return;
      // A stale question editor or a repeat PDF scan must preserve the latest artwork.
      if (editing || current?.book.cover) {
        if (current.book.cover) book.cover = current.book.cover;
        else delete book.cover;
      }
      if (editing) book.editToken = crypto.randomUUID();
      dirty(tx,'banks',id);
      store.put({id, savedAt:editing ? current.savedAt : Date.now(), book});
    };
    tx.oncomplete = () => resolve(id);
    tx.onabort = () => reject(tx.error || new Error('Bank changed elsewhere. Reload before saving.'));
  });
}

// Update just the cover on the current record, without changing the question revision.
export async function saveCover(id, cover) {
  const db = await openDb();
  const tx = edit(db,BANKS_STORE);
  db.close();
  const store = tx.objectStore(BANKS_STORE);
  const read = store.get(id);
  return new Promise((resolve,reject) => {
    read.onsuccess = () => {
      const row = read.result;
      if (!row) return tx.abort();
      if (cover) row.book.cover = cover;
      else delete row.book.cover;
      dirty(tx,'banks',id);
      store.put(row);
    };
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error || new Error('Book no longer available. Reload the library.'));
  });
}

export async function updateBank(id, book) {
  validateBook(book);
  return writeBook(id,book,true);
}

export async function listBanks() {
  const db = await openDb();
  const records = await new Promise((resolve, reject) => {
    const tx = db.transaction(BANKS_STORE, 'readonly');
    const req = tx.objectStore(BANKS_STORE).getAll();
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  db.close();
  return records
    .sort((a, b) => b.savedAt - a.savedAt)
    .map(r => ({
      id: r.id,
      savedAt: r.savedAt,
      fileName: r.book.source.fileName,
      title: r.book.source.title,
      ...quizSummary(r.book),
      book: r.book,
    }));
}

export async function getBank(id) {
  const db = await openDb();
  const record = await new Promise((resolve, reject) => {
    const tx = db.transaction(BANKS_STORE, 'readonly');
    const req = tx.objectStore(BANKS_STORE).get(id);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  db.close();
  return record?.book || null;
}

export async function deleteBank(id) {
  const db = await openDb();
  await new Promise((resolve, reject) => {
    const tx = edit(db,BANKS_STORE,'study');
    dirty(tx,'banks',id,true);
    dirty(tx,'study',id,true);
    tx.objectStore('study').delete(id);
    tx.objectStore(BANKS_STORE).delete(id);
    tx.oncomplete = resolve;
    tx.onabort = () => reject(tx.error);
  });
  db.close();
}

export async function getStudy(id) {
  const db = await openDb();
  const req = db.transaction('study').objectStore('study').get(id);
  db.close();
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result ?? { id, bookmarks: [], draft: null });
    req.onerror = () => reject(req.error);
  });
}

// Update only profiles, keeping the latest draft and bookmarks from the quiz tab.
export async function changeProfile(id,name,profile) {
  const db = await openDb();
  const tx = edit(db,'study');
  db.close();
  return new Promise((resolve,reject)=>{
    const store = tx.objectStore('study');
    const req = store.get(id);
    let profiles;
    req.onsuccess = () => {
      const row = req.result ?? {id,bookmarks:[],draft:null};
      profiles = (row.profiles ?? []).filter(p=>p.name !== name);
      if (profile) profiles.push(profile);
      dirty(tx,'study',id);
      store.put({...row,profiles});
    };
    tx.oncomplete = () => resolve(profiles);
    tx.onabort = () => reject(tx.error);
  });
}

// Commit the result and remove its draft together. Reject stale quiz tabs.
export async function saveStudy(study, previousSession, result = null, expectedRevision) {
  const db = await openDb();
  const tx = edit(db,'study',RESULTS_STORE);
  db.close();
  return new Promise((resolve, reject) => {
    const store = tx.objectStore('study');
    const req = store.get(study.id);
    let added;
    req.onsuccess = () => {
      if (req.result?.draft?.session !== previousSession || req.result?.syncRevision!==expectedRevision) {
        tx.abort();
        return;
      }
      store.put({ ...req.result, ...study });
      dirty(tx,'study',study.id);
      if (result) {
        added = tx.objectStore(RESULTS_STORE).add(result);
        added.onsuccess=()=>dirty(tx,'results',added.result,false,resultUuid(result));
      }
    };
    tx.oncomplete = () => resolve(added?.result);
    tx.onabort = () => reject(tx.error ?? new Error('Quiz changed in another tab. Return home and resume.'));
  });
}

export async function listResults(bankId) {
  const db = await openDb();
  const results = await new Promise((resolve, reject) => {
    const tx = db.transaction(RESULTS_STORE, 'readonly');
    const req = tx.objectStore(RESULTS_STORE).getAll();
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  db.close();
  return bankId ? results.filter(r => r.bankId === bankId) : results;
}

// ---------- portable JSON backup ----------

export function exportBankJson(book) {
  const base = (book.source.fileName || 'bank').replace(/\.pdf$/i, '');
  downloadJson(book, base + ' - ExamScribe backup.json');
}

function downloadJson(book, filename) {
  const blob = new Blob([JSON.stringify(book)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function importBankJson(file) {
  const text = await file.text();
  const book = JSON.parse(text);
  validateBook(book);
  book.version = book.version || 1;
  // Store under a synthetic id derived from its own content.
  const {cover, ...content} = book;
  const bytes = new TextEncoder().encode(JSON.stringify(content));
  const hashBuf = await crypto.subtle.digest('SHA-256', bytes);
  const hash = [...new Uint8Array(hashBuf)].map(b => b.toString(16).padStart(2, '0')).join('');
  assignQuestionIds(book);
  return writeBook(`import::${hash.slice(0, 32)}`,book);
}

// Read or replace both stores in one transaction, including embedded attempts.
async function snapshotTransaction(snapshot, name=DB_NAME, emptyOnly=false) {
  const db = await openDb(name);
  try {
    return await new Promise((resolve, reject) => {
      const stores = dataStores;
      const tx = snapshot ? edit(db,...stores) : db.transaction(stores);
      const reads = {};
      tx.onabort = () => reject(tx.error || new Error('Backup transaction aborted.'));
      tx.oncomplete = () => resolve(snapshot || {
        format: 'ExamScribe', version: 2, study: reads.study.result,
        banks: reads.banks.result, results: reads.results.result,
      });
      try {
        for (const name of stores) {
          const store = tx.objectStore(name);
          if (snapshot) {
            const keys=store.getAllKeys();
            keys.onsuccess=()=>{
              if (emptyOnly && keys.result.length) {
                reject(Error('Copy requires an empty account library. No changes made.'));
                tx.abort();
                return;
              }
              const incoming=new Set(snapshot[name].map(r=>r.id));
              for (const id of keys.result) if (!incoming.has(id)) dirty(tx,name,id,true);
              store.clear();
              for (const record of snapshot[name]) {
                store.add(record);
                dirty(tx,name,record.id,false,name==='results'?resultUuid(record):undefined);
              }
            };
          } else reads[name] = store.getAll();
        }
      } catch (error) {
        tx.abort();
        reject(error);
      }
    });
  } finally {
    db.close();
  }
}

export async function exportAll() {
  const snapshot = await snapshotTransaction();
  downloadJson(snapshot, 'ExamScribe-' + new Date().toISOString().slice(0, 10) + '.json');
}

export async function restoreAll(file, approve) {
  const snapshot = JSON.parse(await file.text());
  validateSnapshot(snapshot);
  if (!approve(snapshot.banks.length, snapshot.results.length)) return false;
  await snapshotTransaction(snapshot);
  return true;
}

export async function copyGuest(approve) {
  if (!scope) throw Error('Sign in with an approved account first.');
  const snapshot=await snapshotTransaction(null,'examscribe');
  validateSnapshot(snapshot);
  if (!snapshot.banks.length && !snapshot.results.length) throw Error('Guest library is empty.');
  if (!approve(snapshot.banks.length,snapshot.results.length)) return false;
  await snapshotTransaction(snapshot,DB_NAME,true);
  return true;
}

// Read matching payloads and operation IDs from one consistent snapshot.
export async function pendingChanges(entity,limit=25) {
  if (!scope) return [];
  if (!dataStores.includes(entity) || !Number.isInteger(limit) || limit<1 || limit>100)
    throw Error('Invalid change request.');
  const db=await openDb();
  const tx=db.transaction([ledger,entity]);
  db.close();
  return new Promise((resolve,reject)=>{
    const changes=[];
    const cursor=tx.objectStore(ledger).index('pending').openCursor(1);
    cursor.onsuccess=()=>{
      const c=cursor.result;
      if (!c) return;
      const row=c.value;
      if (row.entity===entity) {
        changes.push(row);
        const read=tx.objectStore(entity).get(row.id);
        read.onsuccess=()=>{row.value=read.result;};
      }
      if (changes.length<limit) c.continue();
    };
    tx.oncomplete=()=>resolve(changes);
    tx.onabort=()=>reject(tx.error);
  });
}

export async function acknowledge({entity,id,operation,uuid:expectedId},remote={}) {
  if (!scope) return false;
  const db=await openDb();
  const tx=edit(db);
  db.close();
  return new Promise((resolve,reject)=>{
    let matched=false;
    const store=tx.objectStore(ledger);
    const read=store.get([entity,id]);
    read.onsuccess=()=>{
      const row=read.result;
      if (!row?.pending) return;
      if (row.operation!==operation) {
        // If the user edited this book while it uploaded, retain their change
        // and use the version just saved as its new base.
        if (entity==='banks' && remote.version && row.uuid===expectedId &&
            remote.version>(row.remote?.version??0)) store.put({...row,remote});
        return;
      }
      store.put({...row,pending:0,remote});
      matched=true;
    };
    tx.oncomplete=()=>resolve(matched);
    tx.onabort=()=>reject(tx.error);
  });
}

export async function localState(entity,id) {
  const db=await openDb();
  const req=db.transaction(ledger).objectStore(ledger).get([entity,id]);
  db.close();
  return new Promise((resolve,reject)=>{
    req.onsuccess=()=>resolve(req.result);
    req.onerror=()=>reject(req.error);
  });
}

export async function receiveBank(bank,value) {
  const id=bank.source_key;
  if (!scope || bank.archived===!!value) throw Error('Invalid bank state.');
  if (value) validateSnapshot({format:'ExamScribe',version:2,banks:[value],results:[],study:[]});
  const db=await openDb();
  const tx=edit(db,'banks','study');
  db.close();
  return new Promise((resolve,reject)=>{
    const ledgerStore=tx.objectStore(ledger);
    const read=ledgerStore.get(['banks',id]);
    const study=ledgerStore.get(['study',id]);
    study.onsuccess=()=>{
      const old=read.result;
      if (old?.pending || (old && old.uuid!==bank.bank_id) ||
          (bank.archived && study.result?.pending)) return tx.abort();
      if (old?.remote?.version>=bank.version) return;
      if (value) tx.objectStore('banks').put(value);
      else {
        tx.objectStore('banks').delete(id);
        tx.objectStore('study').delete(id);
      }
      ledgerStore.put({entity:'banks',id,uuid:bank.bank_id,removed:bank.archived,
        pending:0,remote:{version:bank.version}});
    };
    tx.oncomplete=()=>resolve();
    tx.onabort=()=>reject(tx.error||Error('Local edits need review. Sync stopped.'));
  });
}

// Server result IDs are UUIDs. Keep numeric IndexedDB keys for existing history links.
export async function receiveResults(incoming) {
  if (!scope || !incoming.length) return 0;
  const db=await openDb();
  const tx=edit(db,'results');
  db.close();
  return new Promise((resolve,reject)=>{
    let count=0;
    const log=tx.objectStore(ledger);
    const keys=log.getAll(IDBKeyRange.bound(['results'],['results',[]]));
    keys.onsuccess=()=>{
      const known=new Set(keys.result.map(r=>r.uuid));
      for (const {uuid,value} of incoming) {
        if (known.has(uuid)) continue;
        known.add(uuid);
        const insert=tx.objectStore('results').add(value);
        insert.onsuccess=()=>{
          log.put({entity:'results',id:insert.result,uuid,pending:0});
          count++;
        };
      }
    };
    tx.oncomplete=()=>resolve(count);
    tx.onabort=()=>reject(tx.error);
  });
}

export async function receiveStudy(id,previous,updates,remote) {
  if (!scope) throw Error('Sign in to sync.');
  const db=await openDb();
  const tx=edit(db,'study','banks');
  db.close();
  return new Promise((resolve,reject)=>{
    const log=tx.objectStore(ledger);
    const key=log.get(['study',id]);
    const bank=tx.objectStore('banks').getKey(id);
    const study=tx.objectStore('study');
    const read=study.get(id);
    read.onsuccess=()=>{
      if (!bank.result || previous?.operation!==key.result?.operation) return tx.abort();
      study.put({id,draft:null,...read.result,...updates});
      log.put({entity:'study',id,uuid:key.result?.uuid??crypto.randomUUID(),
        operation:crypto.randomUUID(),remote,pending:0,removed:false});
    };
    tx.oncomplete=()=>resolve();
    tx.onabort=()=>reject(tx.error||Error('Study data changed locally. Sync again.'));
  });
}

export async function pendingCount() {
  if (!scope) return 0;
  const db=await openDb();
  const req=db.transaction(ledger).objectStore(ledger).index('pending').count(1);
  db.close();
  return new Promise((resolve,reject)=>{
    req.onsuccess=()=>resolve(req.result);
    req.onerror=()=>reject(req.error);
  });
}
