const status = document.getElementById('offlineStatus');
const install = document.getElementById('installApp');
const help = document.getElementById('installHelp');
let promptEvent;

if (install) {
  const standalone = matchMedia('(display-mode: standalone)').matches;
  if (standalone) help.textContent = 'Running in an app window.';
  window.addEventListener('beforeinstallprompt',event=>{
    event.preventDefault();
    promptEvent = event;
    install.hidden = standalone;
  });
  install.onclick = async () => {
    if (!promptEvent) return;
    const pending = promptEvent;
    promptEvent = null;
    install.hidden = true;
    await pending.prompt();
  };
  window.addEventListener('appinstalled',()=>{
    help.textContent = 'Installed. Open ExamScribe from your apps.';
    install.hidden = true;
  });
}

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('./sw.js',{updateViaCache:'none'}).then(async reg=>{
    if (!status) return;
    const worker = reg.installing;
    worker?.addEventListener('statechange',()=>{
      if (worker.state === 'redundant') status.textContent = 'Offline update failed. Reopen with the local server running.';
      if (worker.state === 'installed' && reg.active) status.textContent = 'Update ready. Close all ExamScribe windows and reopen.';
    });
    await navigator.serviceWorker.ready;
    status.textContent = reg.waiting ? 'Update ready. Close all ExamScribe windows and reopen.' : 'Ready for offline study';
  }).catch(()=>{
    if (status) status.textContent = navigator.serviceWorker.controller
      ? 'Using the saved offline app' : 'Offline setup unavailable. Open the app through the local server.';
  });
} else if (status) status.textContent = 'This browser does not support offline installation.';
