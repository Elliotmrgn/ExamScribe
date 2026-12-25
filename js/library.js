import {cloud} from './auth.js';
import {pendingChanges,acknowledge,localState,receiveBank} from './store.js';
import {validateBook} from './banks.js';

const api='/rest/v1/';
const storage='/storage/v1/object/';
const conflict=()=>{ throw Error('This book changed on another device. Local edits are safe. Back up both copies before resolving the conflict.'); };

export async function rows(client,table,order,filters='') {
  const out=[];
  for (;;) {
    const page=await client.send(api+table+'?order='+order+'&limit=100&offset='+out.length+filters);
    if (!Array.isArray(page) || page.some(r=>r.owner_id!==client.user)) throw Error('Invalid account data.');
    if (!page.length) return out;
    out.push(...page);
  }
}

async function imageKey(blob) {
  const bytes=await crypto.subtle.digest('SHA-256',await blob.arrayBuffer());
  const hex=Array.from(new Uint8Array(bytes),x=>x.toString(16).padStart(2,'0')).join('');
  return hex.slice(0,32).replace(/^(.{8})(.{4})(.{4})(.{4})(.*)$/,'$1-$2-$3-$4-$5')+
    (blob.type==='image/png'?'.png':'.jpg');
}

async function media(client,bank,item,upload) {
  if (!item.image) return;
  let key=item.image;
  const prefix='study-images/'+client.user+'/'+bank+'/';
  if (upload) {
    if (!/^data:image\/(png|jpeg);base64,/.test(key)) throw Error('Unsupported exhibit.');
    const blob=await (await fetch(key)).blob();
    if (blob.size>5242880) throw Error('Exhibit exceeds 5 MiB.');
    key=await imageKey(blob);
    try { await client.send(storage+prefix+key,blob); }
    catch(e) { if (![400,409].includes(e.status)) throw e; }
  }
  if (!/^[a-f0-9-]{36}\.(png|jpg)$/.test(key)) throw Error('Invalid image reference.');
  const saved=await client.send(storage+'authenticated/'+prefix+key);
  if (await imageKey(saved)!==key) throw Error('Image verification failed.');
  if (upload) item.image=key;
  else item.image=await new Promise((resolve,reject)=>{
    const reader=new FileReader();
    reader.onload=()=>resolve(reader.result);
    reader.onerror=()=>reject(reader.error);
    reader.readAsDataURL(saved);
  });
}

export async function pack(client,change) {
  const {book,savedAt}=change.value;
  validateBook(book);
  const questions=[];
  for (const chapter of book.chapters) {
    const ids=[];
    for (const q of chapter.questions) {
      const {active=0,notes='',collections=[],excluded=false,reviewed=false,revisions=[],...source}=q;
      const versions=[source,...revisions];
      for (const item of versions) await media(client,change.uuid,item,true);
      questions.push({id:q.id,active,notes,collections,excluded,reviewed,versions});
      ids.push(q.id);
    }
    chapter.questions=ids;
  }
  return {questions,metadata:{format:1,book,savedAt,operation:change.operation}};
}

export async function unpack(client,bank) {
  const {book,savedAt}=bank.metadata;
  const filter='&bank_id=eq.'+bank.bank_id;
  const revisions=await rows(client,'study_revisions','question_id,revision',filter);
  const annotations=await rows(client,'study_annotations','question_id',filter);
  const map=new Map();
  for (const row of revisions) {
    const versions=map.get(row.question_id)||[];
    if (versions.length!==row.revision) throw Error('Incomplete revision history.');
    await media(client,bank.bank_id,row.content,false);
    versions.push(row.content);
    map.set(row.question_id,versions);
  }
  const notes=new Map(annotations.map(a=>[a.question_id,a]));
  for (const chapter of book.chapters) {
    chapter.questions=chapter.questions.map(id=>{
      const a=notes.get(id);
      if (!map.has(id)||!a) throw Error('Incomplete book. Retry sync.');
      const [source,...edits]=map.get(id);
      if (source.id!==id) throw Error('Incorrect question ID.');
      return {...source,revisions:edits,active:a.active_revision,notes:a.notes,
        collections:a.collections,reviewed:a.reviewed,excluded:a.excluded};
    });
  }
  const [check]=await client.send(api+'study_banks?select=version,owner_id'+filter);
  if (check?.owner_id!==client.user || check.version!==bank.version) conflict();
  return {book,id:bank.source_key,savedAt};
}

export async function syncLibrary(client) {
  const banks=await rows(client,'study_banks','bank_id');
  const byKey=new Map(banks.map(b=>[b.source_key,b]));
  let sent=0,received=0;
  for (;;) {
    const [change]=await pendingChanges('banks',1);
    if (!change) break;
    const {id,uuid,operation,removed}=change;
    let bank=byKey.get(id);
    if (bank && bank.bank_id!==uuid) conflict();
    if (!bank && removed) {
      await acknowledge(change);
      continue;
    }
    const title=String(change.value?.book.source.fileName||change.value?.book.source.title||bank?.title||'Untitled').slice(0,512);
    if (!bank) {
      await client.send(api+'study_banks',{bank_id:uuid,source_key:id,title,metadata:{staging:true}});
      bank={bank_id:uuid,version:1,metadata:{staging:true}};
    }
    if (bank.metadata.operation!==operation) {
      if (!bank.metadata.staging && change.remote?.version!==bank.version) conflict();
      const {metadata,questions}=removed?{metadata:{...bank.metadata,operation},questions:[]}:
        await pack(client,change);
      const version=await client.send(api+'rpc/save_study_library',{p_bank:uuid,p_title:title,
        p_version:bank.version,p_metadata:metadata,p_questions:questions,p_archived:removed});
      if (version!==bank.version+1) conflict();
      bank={...bank,version,metadata,archived:removed,source_key:id};
    }
    byKey.set(id,bank);
    if (!await acknowledge(change,{version:bank.version})) throw Error('A newer local edit is queued. Sync again.');
    sent++;
  }
  for (const bank of banks) {
    if (bank.metadata.format!==1 || bank.metadata.staging || bank.metadata.probe) continue;
    const local=await localState('banks',bank.source_key);
    if (local?.remote?.version>=bank.version) continue;
    if (local?.pending) conflict();
    await receiveBank(bank,bank.archived?null:await unpack(client,bank));
    received++;
  }
  return {sent,received};
}

export async function sync() {
  const client=await cloud();
  const books=await syncLibrary(client);
  const {syncProgress}=await import('./progress.js');
  const results=await syncProgress(client);
  return {...books,results};
}
