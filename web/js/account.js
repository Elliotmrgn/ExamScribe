import * as auth from './auth.js';
const $ = id => document.getElementById(id);
const params = new URLSearchParams(location.search);
const fragment = new URLSearchParams(location.hash.slice(1));
history.replaceState(null,'',location.pathname);
let mode, user, google=false, ready=false, pending=false;
const labels = {
  login:['Sign in','Sign in'], signup:['Create an account','Create account'],
  recover:['Reset password','Send reset link'], password:['New password','Save password'],
  profile:['Your account','Save name'], waiting:['Approval pending',''], unavailable:['Account unavailable','']
};
function message(text='', error=false) {
  $('message').textContent=text;
  $('message').classList.toggle('error',error);
}
function render(next, s=auth.session()) {
  mode=next;
  user=s?.user;
  const [title,action]=labels[mode];
  $('title').textContent=title;
  $('subtitle').textContent=mode==='waiting' ? 'Signed in as '+user.email+'. Ask the project owner for study access.' :
    user ? user.email : mode==='recover' ? 'Use this browser to open the reset link.' :
    mode==='signup' ? 'Study accounts require approval after email confirmation.' : '';
  $('submit').textContent=action;
  $('accountForm').hidden=!action;
  $('password').value='';
  $('password').autocomplete=mode==='login'?'current-password':'new-password';
  $('password').minLength=mode==='login'?1:8;
  $('displayName').value=s?.name||'';
  for (const [id,enabled] of [['email',['login','signup','recover'].includes(mode)],
      ['password',['login','signup','password'].includes(mode)],['displayName',mode==='profile']]) {
    $(id).disabled=!enabled;
    $(id).parentElement.hidden=!enabled;
  }
  $('forgot').hidden=mode!=='login';
  $('google').hidden=!google || !['login','signup'].includes(mode);
  $('toggle').hidden=!!user || !ready;
  $('toggle').textContent=mode==='login'?'Create an account':'Back to sign in';
  $('logout').hidden=!user;
  $('change').hidden=!(mode==='profile'||(mode==='password'&&!s?.recovery));
  $('change').textContent=mode==='profile'?'Change password':'Back to account';
  $('back').textContent=s?.enrolled?'Return to study':'Continue as guest';
}
function present(s) {
  render(!s?'login':s.recovery?'password':s.enrolled?'profile':'waiting',s);
}
async function run(task) {
  if (pending) return;
  pending=true;
  const buttons=document.querySelectorAll('button');
  buttons.forEach(b=>b.disabled=true);
  message('Please wait…');
  try { await task(); }
  catch(e) {
    const s=auth.session();
    if (!mode || s?.user.id!==user?.id) render(s||!ready?'unavailable':'login',s);
    message(e.message||'Account request failed. Please try again.',true);
  } finally {
    pending=false;
    buttons.forEach(b=>b.disabled=false);
  }
}
$('accountForm').onsubmit=event=>{
  event.preventDefault();
  run(async()=>{
    const email=$('email').value.trim(), password=$('password').value;
    $('password').value='';
    let s;
    if (mode==='login') s=await auth.login({email,password});
    else if (mode==='profile') {
      s=await auth.update(user.id,{display_name:$('displayName').value.trim()||null});
    } else if (mode==='password') s=await auth.update(user.id,{password});
    else {
      s=await auth.startFlow(mode,mode==='recover'?{email}:{email,password});
      if (!s) {
        render('login');
        message('Check your email and open the link in this browser.');
        return;
      }
    }
    const saved=mode==='profile'||mode==='password';
    present(s);
    message(saved?'Changes saved.':'');
  });
};
$('google').onclick=()=>run(()=>auth.startFlow('google'));
$('forgot').onclick=()=>{render('recover');message();};
$('toggle').onclick=()=>{render(mode==='login'?'signup':'login');message();};
$('change').onclick=()=>{render(mode==='profile'?'password':'profile');message();};
$('logout').onclick=()=>run(async()=>{
  let local=false;
  try { await auth.logout(); } catch {local=true;}
  render(ready?'login':'unavailable',null);
  message(local?'Signed out locally. The server could not confirm sign-out.':'Signed out.');
});
window.addEventListener('storage',e=>{
  if (!pending && e.key==='examscribe.auth.v1') location.reload();
});
run(async()=>{
  await auth.configure();
  ready=true;
  if (params.has('error') || fragment.has('error')) throw Error('Sign-in link declined or expired. Please try again.');
  const s=params.has('code') ? await auth.exchange(params.get('code')) : await auth.restore();
  present(s);
  message('');
  auth.settings().then(data=>{
    google=data?.external?.google===true;
    $('google').hidden=!google||!['login','signup'].includes(mode);
  }).catch(()=>{});
});
