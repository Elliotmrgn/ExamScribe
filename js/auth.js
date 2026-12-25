// Session storage is separate from IndexedDB. Only the account page initiates authentication.
const key = 'examscribe.auth.v1';
const flowKey = key + '.flow';
const callback = new URL('../account.html', import.meta.url).href;
const read = k => {
  try { return JSON.parse(localStorage.getItem(k)); } catch { return null; }
};
export const session = () => read(key);
export const identity = () => {
  const s = session();
  return s?.enrolled && s.project && s.user?.id ? s.project + ':' + s.user.id : '';
};
export function watchAccount(onChange) {
  const initial = identity();
  const check = () => { if (initial !== identity()) onChange(); };
  window.addEventListener('storage', check);
  window.addEventListener('pageshow', check);
}
let config;
export async function configure() {
  const r = await fetch(new URL('../cloud-config.json', import.meta.url), {cache:'no-store',signal:AbortSignal.timeout(8000)});
  const c = r.ok && await r.json();
  if (!/^https:\/\/[a-z0-9]+\.supabase\.co$/.test(c.url) || !/^sb_publishable_[\w-]+$/.test(c.key))
    throw Error('Accounts are unavailable on this installation. You can continue studying locally.');
  config = c;
}
async function request(path, body, token, method = body ? 'POST' : 'GET') {
  if (!config) throw Error('Connect to the internet to use your account.');
  const headers = {apikey:config.key, 'Content-Type':'application/json'};
  if (token) headers.Authorization = 'Bearer ' + token;
  if (method === 'PATCH') headers.Prefer = 'return=representation';
  const res = await fetch(config.url + path, {headers,method,body:body && JSON.stringify(body),
    redirect:'error',cache:'no-store',signal:AbortSignal.timeout(15000)});
  const data = await res.json().catch(()=>null);
  if (!res.ok) throw Object.assign(Error(data?.msg || data?.message || data?.error_description || 'Account request failed.'), {status:res.status});
  return data;
}
export const settings = () => request('/auth/v1/settings');
const lock = fn => navigator.locks ? navigator.locks.request(key,fn) : fn();
const members = '/rest/v1/study_accounts?select=owner_id,display_name';
async function accept(data, recovery = false) {
  if (!data?.access_token || !data.refresh_token || !data.user?.id || !Number.isFinite(data.expires_in))
    throw Error('Unable to verify this session.');
  const s = {project:config.url,user:{id:data.user.id,email:data.user.email},token:data.access_token,
    refresh:data.refresh_token,expires:Date.now()+data.expires_in*1000,recovery,enrolled:false};
  // Preserve rotated credentials if the profile request fails during renewal.
  const previous = session();
  if (previous?.project===s.project && previous.user.id===s.user.id && previous.recovery===recovery) {
    s.enrolled=previous.enrolled;
    s.name=previous.name;
    localStorage.setItem(key, JSON.stringify(s));
  }
  return membership(s);
}
async function membership(s) {
  const rows = await request(members, null, s.token);
  const row = rows.find(r=>r.owner_id===s.user.id);
  s.enrolled = !!row && !s.recovery;
  s.name = row?.display_name || '';
  localStorage.setItem(key, JSON.stringify(s));
  return s;
}
async function current(checkMembership=false) {
  const s = session();
  if (!s) return null;
  if (!config || config.url !== s.project) throw Error('Account configuration changed. Sign out before switching projects.');
  if (s.expires > Date.now()+60000) return checkMembership ? membership(s) : s;
  let data;
  try {
    data = await request('/auth/v1/token?grant_type=refresh_token',{refresh_token:s.refresh});
  } catch (e) {
    if (e.status===400 || e.status===401) localStorage.removeItem(key);
    throw e;
  }
  return accept(data,s.recovery);
}
export const restore = () => lock(()=>current(true));
export const login = body => lock(async()=>accept(await request('/auth/v1/token?grant_type=password',body)));
export const logout = () => lock(async()=>{
  const s = session();
  localStorage.removeItem(key);
  localStorage.removeItem(flowKey);
  if (s && s.project===config?.url) await request('/auth/v1/logout?scope=local',null,s.token,'POST');
});

// PKCE binds the authorization code to the browser that requested it.
function base64url(bytes) {
  return btoa(String.fromCharCode(...bytes)).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'');
}
export async function startFlow(kind, body) {
  const verifier = base64url(crypto.getRandomValues(new Uint8Array(48)));
  const digest = await crypto.subtle.digest('SHA-256',new TextEncoder().encode(verifier));
  const params = {code_challenge:base64url(new Uint8Array(digest)),code_challenge_method:'s256'};
  localStorage.setItem(flowKey,JSON.stringify({kind,verifier,project:config.url,created:Date.now()}));
  if (kind==='google') {
    location.assign(config.url+'/auth/v1/authorize?'+new URLSearchParams({provider:'google',redirect_to:callback,...params}));
    return;
  }
  const data = await request('/auth/v1/'+kind+'?redirect_to='+encodeURIComponent(callback),{...body,...params});
  if (data?.access_token) {
    localStorage.removeItem(flowKey);
    return lock(()=>accept(data));
  }
}
export const exchange = code => lock(async()=>{
  const flow = read(flowKey);
  if (!flow || flow.project!==config.url || Date.now()-flow.created>3600000)
    throw Error('Open the link in the browser where you requested it, or request a new link.');
  const data = await request('/auth/v1/token?grant_type=pkce',{auth_code:code,code_verifier:flow.verifier});
  localStorage.removeItem(flowKey);
  return accept(data,flow.kind==='recover');
});
export const update = (id, changes) => lock(async()=>{
  const s = await current();
  if (!s || s.user.id!==id) throw Error('Session changed. Reload before saving.');
  if (changes.password) {
    await request('/auth/v1/user',changes,s.token,'PUT');
    s.recovery=false;
  } else {
    const rows = await request(members+'&owner_id=eq.'+encodeURIComponent(id),changes,s.token,'PATCH');
    if (rows?.length!==1) throw Error('Profile could not be saved.');
  }
  return membership(s);
});

// Bind every request to the original account, including after token renewal.
export async function cloud() {
  const owner=identity();
  await configure();
  const s=await restore();
  if (!owner || !s?.enrolled || owner!==identity()) throw Error('Sign in again to sync.');
  const user=s.user.id;
  async function send(path,body,method) {
    const active=await lock(()=>current());
    if (owner!==identity() || active?.user.id!==user || !active.enrolled)
      throw Error('Account changed. Sync stopped.');
    if (path.startsWith('/rest/v1/')) return request(path,body,active.token,method);
    const headers={apikey:config.key,Authorization:'Bearer '+active.token};
    if (body) headers['Content-Type']=body.type;
    const r=await fetch(config.url+path,{method:body?'POST':'GET',headers,body,
      cache:'no-store',redirect:'error',signal:AbortSignal.timeout(30000)});
    if (!r.ok) throw Object.assign(Error('Image transfer failed.'),{status:r.status});
    return r.blob();
  }
  return {user,send};
}
