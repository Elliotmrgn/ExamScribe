import {pendingChanges,acknowledge,receiveResults,localState,getStudy,receiveStudy,getBank} from './store.js';
import {validateSnapshot} from './banks.js';
import {validProfile} from './adaptive.js';
import {rows} from './library.js';

function canonical(value) {
  return JSON.stringify(value,(_,item)=>item && typeof item==='object' && !Array.isArray(item)
    ? Object.fromEntries(Object.keys(item).sort().map(k=>[k,item[k]])) : item);
}
const same=(a,b)=>canonical(a)===canonical(b);
function resultRecord(row) {
  const {result_id,bank_id,completed_at,mode,total,correct,attempts,summary}=row;
  return {result_id,bank_id,completed_at:Date.parse(completed_at),mode,total,correct,attempts,summary};
}

async function history(client,banks) {
  const records=await rows(client,'study_results','result_id');
  const known=new Map(records.map(r=>[r.result_id,r]));
  let sent=0;
  const completed=new Set(known.keys());
  for (;;) {
    const batch=await pendingChanges('results');
    if (!batch.length) break;
    for (const change of batch) {
      if (!change.removed) {
        const {id,bankId,date,mode,total,correct,attempts=null,...summary}=change.value;
        const bank=banks.find(b=>b.source_key===bankId);
        const bank_id=bank?.bank_id??(await localState('banks',bankId))?.uuid??change.uuid;
        const payload={result_id:change.uuid,bank_id,completed_at:new Date(date).toISOString(),
          mode,total,correct,attempts,summary:{...summary,bankId}};
        completed.add(change.uuid);
        const existing=known.get(change.uuid);
        if (existing) {
          if (!same(resultRecord(existing),resultRecord(payload))) throw Error('Conflicting quiz result. Local history retained.');
        } else {
          await client.send('/rest/v1/study_results',payload);
          sent++;
        }
      }
      if (!await acknowledge(change)) throw Error('History changed during sync. Retry.');
    }
  }
  const incoming=records.map(r=>{
    const {id,...summary}=r.summary;
    const bankId=banks.find(b=>b.bank_id===r.bank_id)?.source_key??summary.bankId;
    const value={...summary,bankId,mode:r.mode,date:Date.parse(r.completed_at),
      total:r.total,correct:r.correct,...(r.attempts?{attempts:r.attempts}:{})};
    validateSnapshot({format:'ExamScribe',version:2,banks:[],study:[],results:[{...value,id:1}]});
    return {uuid:r.result_id,value};
  });
  return {sent,received:await receiveResults(incoming),completed};
}

// Merge each entry against the last acknowledged value. Preserve deletions remotely.
async function merge(client,bank,table,key,field,base,local,records) {
  const before=new Map(base||[]), output=new Map();
  const remote=new Map(records.filter(r=>r.bank_id===bank.bank_id).map(r=>[r[key],r]));
  for (const name of new Set([...before.keys(),...local.keys(),...remote.keys()])) {
    const row=remote.get(name);
    const original=before.get(name)??null;
    const here=local.get(name)??null;
    const there=row?.[field]||null;
    let value=there;
    if (!same(here,original) && !same(here,there)) {
      if (!same(there,original)) throw Error('Conflicting study settings. Local changes retained.');
      value=here;
      const payload={[field]:value??(field==='marked'?false:null)};
      const path='/rest/v1/'+table;
      if (row) {
        const filters=new URLSearchParams({bank_id:'eq.'+bank.bank_id,[key]:'eq.'+name,version:'eq.'+row.version});
        const saved=await client.send(path+'?'+filters,{...payload,version:row.version+1},'PATCH');
        if (saved?.length!==1) throw Error('Settings changed during sync. Retry.');
      } else await client.send(path,{bank_id:bank.bank_id,[key]:name,...payload});
    }
    if (value) output.set(name,value);
  }
  return [...output];
}

async function syncDraft(client,bank,study,base,row,completed) {
  const original=base.draft??null;
  const here=study.draft??null;
  const there=row?.state??null;
  if (here && completed.has(here.session) && !same(here,original))
    throw Error('This quiz was completed elsewhere. Back up local answers before continuing.');
  let draft=there;
  if (!same(original,here) && !same(here,there)) {
    if (!same(original,there)) throw Error('Both devices edited the quiz. Both copies are preserved. Back up before choosing a draft.');
    draft=here;
  }
  // A lost connection between result upload and draft clearing must not revive a finished quiz.
  if (draft && completed.has(draft.session)) draft=null;
  if (draft) {
    const id=bank.source_key;
    validateSnapshot({format:'ExamScribe',version:2,results:[],
      banks:[{id,savedAt:1,book:await getBank(id)}],study:[{id,draft,bookmarks:[]}]});
  }
  if (!same(draft,there)) {
    const payload={state:draft,session_id:draft?.session??row.session_id};
    const path='/rest/v1/study_drafts';
    if (!row) await client.send(path,{...payload,bank_id:bank.bank_id});
    else {
      const saved=await client.send(path+'?bank_id=eq.'+bank.bank_id+'&version=eq.'+row.version,
        {...payload,version:row.version+1},'PATCH');
      if (saved?.length!==1) throw Error('Quiz changed during sync. Retry.');
    }
  }
  return draft;
}

export async function syncProgress(client) {
  const banks=(await rows(client,'study_banks','bank_id')).filter(b=>b.metadata.format===1&&!b.metadata.probe);
  const counts=await history(client,banks);
  const drafts=await rows(client,'study_drafts','bank_id');
  const marks=await rows(client,'study_bookmarks','bank_id,question_id');
  const profiles=await rows(client,'study_profiles','bank_id,name');
  for (const bank of banks) {
    if (bank.archived) continue;
    const id=bank.source_key;
    const local=await localState('banks',id);
    if (local?.pending || local?.remote?.version!==bank.version) throw Error('Books changed. Sync again.');
    const previous=await localState('study',id);
    const study=await getStudy(id);
    const base=previous?.remote||{};
    const bookmarks=await merge(client,bank,'study_bookmarks','question_id','marked',base.bookmarks,
      new Map(study.bookmarks.map(q=>[q,true])),marks);
    const settings=await merge(client,bank,'study_profiles','name','settings',base.settings,
      new Map((study.profiles||[]).map(p=>[p.name,p])),profiles);
    if (!settings.every(([name,p])=>validProfile(p)&&p.name===name)) throw Error('Invalid exam profile.');
    const draft=await syncDraft(client,bank,study,base,drafts.find(r=>r.bank_id===bank.bank_id),counts.completed);
    const keys=bookmarks.map(([key])=>key);
    const changed=!same(study.draft,draft)||!same(study.bookmarks,keys);
    await receiveStudy(id,previous,{draft,bookmarks:keys,profiles:settings.map(([,p])=>p),
      syncRevision:changed?crypto.randomUUID():study.syncRevision},{...base,bookmarks,settings,draft});
  }
  return counts;
}
