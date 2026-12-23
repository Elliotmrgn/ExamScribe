// ExamScribe cache + backup store.
// Scraped question banks are cached in IndexedDB keyed by a fingerprint of
// the PDF (name + size + sampled byte hash) so a book only needs to be
// scraped once. Banks can also be exported/imported as JSON files for
// portable backups.

const DB_NAME = 'examscribe';
const DB_VERSION = 1;
const BANKS_STORE = 'banks';
const RESULTS_STORE = 'results';

function openDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(BANKS_STORE)) {
        db.createObjectStore(BANKS_STORE, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(RESULTS_STORE)) {
        const store = db.createObjectStore(RESULTS_STORE, { keyPath: 'id', autoIncrement: true });
        store.createIndex('bankId', 'bankId');
      }
    };
    req.onsuccess = () => resolve(req.result);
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
  const id = await fingerprintPdf(file);
  book.source.fileName = file.name;
  book.source.fileSize = file.size;
  const record = { id, savedAt: Date.now(), book };
  const db = await openDb();
  await new Promise((resolve, reject) => {
    const tx = db.transaction(BANKS_STORE, 'readwrite');
    tx.objectStore(BANKS_STORE).put(record);
    tx.oncomplete = resolve;
    tx.onerror = () => reject(tx.error);
  });
  db.close();
  return id;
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
      chapters: r.book.stats.chapters,
      questions: r.book.stats.questions,
      answered: r.book.stats.answered,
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
    const tx = db.transaction(BANKS_STORE, 'readwrite');
    tx.objectStore(BANKS_STORE).delete(id);
    tx.oncomplete = resolve;
    tx.onerror = () => reject(tx.error);
  });
  db.close();
}

// Quiz results tracking (per-question records for study analytics).
export async function saveResult(result) {
  const db = await openDb();
  await new Promise((resolve, reject) => {
    const tx = db.transaction(RESULTS_STORE, 'readwrite');
    tx.objectStore(RESULTS_STORE).add(result);
    tx.oncomplete = resolve;
    tx.onerror = () => reject(tx.error);
  });
  db.close();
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
  const blob = new Blob([JSON.stringify(book)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const base = (book.source.fileName || 'bank').replace(/\.pdf$/i, '');
  a.href = url;
  a.download = `${base} - ExamScribe backup.json`;
  a.click();
  URL.revokeObjectURL(url);
}

export async function importBankJson(file) {
  const text = await file.text();
  const book = JSON.parse(text);
  if (!book?.chapters || !Array.isArray(book.chapters)) {
    throw new Error('Not a valid ExamScribe backup file.');
  }
  book.version = book.version || 1;
  // Store under a synthetic id derived from its own content.
  const bytes = new TextEncoder().encode(JSON.stringify(book));
  const hashBuf = await crypto.subtle.digest('SHA-256', bytes);
  const hash = [...new Uint8Array(hashBuf)].map(b => b.toString(16).padStart(2, '0')).join('');
  const db = await openDb();
  const record = { id: `import::${hash.slice(0, 32)}`, savedAt: Date.now(), book };
  await new Promise((resolve, reject) => {
    const tx = db.transaction(BANKS_STORE, 'readwrite');
    tx.objectStore(BANKS_STORE).put(record);
    tx.oncomplete = resolve;
    tx.onerror = () => reject(tx.error);
  });
  db.close();
  return record.id;
}