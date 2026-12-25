// Development only. Never persist credentials, sessions, or real study data.
const statusBox = document.querySelector('output');
const form = document.querySelector('form');
const probe = document.querySelector('#probe');
const checks = document.querySelector('#checks');
const show = message => statusBox.textContent = message;
const records = '/rest/v1/phase0_records';
const fragment = new URLSearchParams(location.hash.slice(1));
history.replaceState(null, '', '/');
let session, busy = false;

async function api(path, {auth, body, method, binary = false} = {}) {
  const headers = {apikey};
  if (auth) headers.Authorization = 'Bearer ' + auth.token;
  const file = body instanceof Blob;
  if (body) headers['Content-Type'] = file ? body.type : 'application/json';
  const res = await fetch(base + path, {
    headers, method: method || (body ? 'POST' : 'GET'),
    body: file ? body : JSON.stringify(body), cache: 'no-store',
    redirect: 'error', signal: AbortSignal.timeout(15000)
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw Object.assign(new Error(err.msg || err.message || 'HTTP ' + res.status),
      {status: res.status, code: err.code});
  }
  if (binary) return new Uint8Array(await res.arrayBuffer());
  return [201, 204].includes(res.status) ? null : res.json();
}

function queue(db, action, value) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction('pending', 'readwrite');
    const req = tx.objectStore('pending')[action](value);
    tx.oncomplete = () => resolve(req.result);
    tx.onabort = () => reject(tx.error);
  });
}

async function openQueue(owner) {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open('examscribe-phase0-' + owner, 1);
    req.onupgradeneeded = () => req.result.createObjectStore('pending', {keyPath:'operation_id'});
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function stage(auth, loseAck) {
  await queue(auth.db, 'add', {
    owner_id: auth.owner, kind: 'result', record_id: crypto.randomUUID(),
    operation_id: crypto.randomUUID(), revision: 1,
    payload: {synthetic:true, total:1, correct:1, retry_test:loseAck}
  });
}

async function replay(auth, send = api) {
  const pending = await queue(auth.db, 'getAll', undefined);
  for (const row of pending) {
    if (row.owner_id !== auth.owner) throw Error('Account mismatch');
    try {
      await send(records, {auth, body:row});
      // Deliberately discard the first success and resend the same operation.
      if (row.payload.retry_test) {
        await send(records, {auth, body:row});
        throw Error('Duplicate accepted');
      }
    } catch (e) {
      if (e.status !== 409 || e.code !== '23505') throw e;
    }
    const found = await api(records + '?operation_id=eq.' + encodeURIComponent(row.operation_id), {auth});
    const match = found[0];
    if (found.length !== 1 ||
        !Object.keys(row).every(k => k === 'payload' || row[k] === match[k]) ||
        Object.keys(row.payload).length !== Object.keys(match.payload).length ||
        !Object.keys(row.payload).every(k => row.payload[k] === match.payload[k])) {
      throw Error('Readback mismatch. Queued result retained.');
    }
    await queue(auth.db, 'delete', row.operation_id);
  }
  const rows = await api(records + '?kind=eq.result&select=record_id', {auth});
  return 'Signed in. Saved results visible to this account: ' + rows.length;
}

async function media(auth) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 2;
  canvas.getContext('2d').fillRect(0,0,1,1);
  const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
  const name = auth.owner + '/' + crypto.randomUUID() + '.png';
  const bucket = '/storage/v1/object/phase0-images';
  const url = bucket + '/' + name;
  await api(url, {auth, body:blob});
  try {
    const original = new Uint8Array(await blob.arrayBuffer());
    const bytes = await api(url, {auth, binary:true});
    if (original.length !== bytes.length || original.some((v,i) => v !== bytes[i]))
      throw Error('Image changed during transfer');
    try {
      await api(url, {binary:true});
      throw Error('Anonymous image read succeeded');
    } catch (e) {
      if (![400,401,403,404].includes(e.status)) throw e;
    }
  } finally {
    const deleted = await api(bucket, {auth, method:'DELETE', body:{prefixes:[name]}});
    if (!Array.isArray(deleted) || !deleted.some(item => item.name === name))
      throw Error('Could not verify image cleanup: ' + name);
  }
}

async function run(action) {
  if (busy) return;
  busy = true;
  for (const btn of document.querySelectorAll('button')) btn.disabled = true;
  try { await action(); }
  catch (err) {
    const pending = session && await queue(session.db, 'count', undefined).catch(()=>0);
    show((pending ? 'Saved locally. Pending sync: ' + pending + '. ' : '') + err.message);
  } finally {
    busy = false;
    for (const btn of document.querySelectorAll('button')) btn.disabled = false;
  }
}

form.onsubmit = event => {
  event.preventDefault();
  run(async () => {
    session?.db.close();
    session = undefined;
    probe.hidden = checks.hidden = true;
    const signup = event.submitter?.value === 'signup';
    const body = {email:form.querySelector('#email').value.trim(), password:form.querySelector('#password').value};
    form.querySelector('#password').value = '';
    show('Contacting Supabase...');
    const data = await api(signup ? '/auth/v1/signup' : '/auth/v1/token?grant_type=password', {body});
    if (!data?.access_token) return show('Check your email to confirm your account, then sign in.');
    const auth = {token:data.access_token};
    const testers = await api('/rest/v1/phase0_testers?select=user_id', {auth});
    if (!testers.length) return show('Signed in. Waiting for tester approval. Sign in again after approval.');
    auth.owner = testers[0].user_id;
    auth.db = await openQueue(auth.owner);
    session = auth;
    probe.hidden = checks.hidden = false;
    show(await replay(auth));
  });
};

probe.onclick = () => run(async () => {
  await stage(session, false);
  show(await replay(session));
});
checks.onclick = () => run(async () => {
  show('Checking retry and private image access...');
  await stage(session, true);
  // Inject an outage into this request only. No OS connectivity changes.
  const outage = new Error('Probe offline');
  try {
    await replay(session, async () => { throw outage; });
    throw Error('No pending operation found');
  } catch (err) {
    if (err !== outage) throw err;
  }
  session.db.close();
  session.db = await openQueue(session.owner);
  if (!(await queue(session.db, 'count', undefined))) throw Error('Lost pending write');
  const result = await replay(session);
  show(result + ' Checking image access...');
  await media(session);
  show('Retry and private image checks passed. ' + result);
});
window.addEventListener('online', () => {
  if (session) run(async () => show(await replay(session)));
});
if (fragment.has('error')) show('Confirmation failed. Request a fresh link.');
else if (fragment.has('access_token')) show('Email link received. Sign in to verify your account.');
else api('/auth/v1/settings').then(s => {
  if (!session && !busy) show(s.external.email ? 'Email sign-in available.' : 'Email sign-in unavailable.');
}, e => { if (!session && !busy) show('Connection failed: ' + e.message); });
