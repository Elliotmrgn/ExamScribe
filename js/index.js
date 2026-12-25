import { bookCover, paintCover, initCoverEditor } from './covers.js';
import { setupModel } from './tutor.js';
import { studyPlan, focusPool, recommendation } from './adaptive.js';
import { initProfiles, showWeights, previewWeights, testReady, testChapters } from './profiles.js';
import { bankItems, collectionNames } from './questions.js';
import { renderDashboard } from './dashboard.js';
import { quizItems, isGradable, quizSummary } from './grading.js';
import { pendingCount, copyGuest, currentBankKey, saveCover, getStudy, exportAll, restoreAll, listBanks, saveBank, deleteBank, exportBankJson, importBankJson, listResults } from './store.js';

import { identity, session } from './auth.js';
function accountLabel() {
  document.getElementById('accountLink').textContent = session() ? 'Account' : 'Sign in';
}
accountLabel();
window.addEventListener('storage',accountLabel);
window.addEventListener('pageshow',accountLabel);

const bankList = document.getElementById('bankList');

const notice = document.getElementById('notice');
const startBtn = document.getElementById('startBtn');
const slider = document.getElementById('lengthSlider');
const badge = document.getElementById('lengthBadge');
const maxLabel = document.getElementById('maxLabel');
const dropzone = document.getElementById('dropzone');
const fileInput = document.getElementById('fileInput');
const importInput = document.getElementById('importInput');
const progress = document.getElementById('progress');
const progressBar = document.getElementById('progressBar');
const progressLabel = document.getElementById('progressLabel');
const errorMsg = document.getElementById('errorMsg');
const shuffleToggle = document.getElementById('shuffleToggle');
const balanceToggle = document.getElementById('balanceToggle');
let library = [], results = [];

let selectedBankId = null;
let selectedBook = null;
let selectedMode = 'practice';

const $ = id => document.getElementById(id);
let desiredCount = 20;
let plan;
const focusHelp = {
  '':'Draw from the chapters you select.',
  smart:'Due reviews first, then new questions and previous answers. Weaker chapters get priority within each group.',
  due:'Review missed answers after 10 minutes. Correct answers return after 1, 3, 7, 14 and then 30 days.',
  weak:'Practice chapters below 80% on the latest answers to current question versions.',
  unseen:'Only questions you have not answered in their current version.',
};

function refreshSuggestion() {
  $('suggestion').hidden = !available.length;
  if (!available.length) return;
  const next = recommendation(available,plan);
  $('nextStudy').textContent = next.title;
  $('schedule').textContent = next.context;
  $('prepare').onclick = () => {
    $('modePractice').click();
    $('focus').value = next.focus;
    $('collection').value = '';
    $('onlyBookmarks').checked = false;
    for (const box of $('chapters').querySelectorAll('[type=checkbox]')) {
      box.checked = !next.chapter || box.value === String(next.chapter.key);
    }
    updateCount();
    $('settings').scrollIntoView({block:'start'});
    $('settings').focus({preventScroll:true});
  };
}

function refreshTime() {
  if (!selectedBankId || !plan || document.hidden) return;
  refreshSuggestion();
  if (selectedMode === 'practice' && $('focus').value === 'due') updateCount();
}
setInterval(refreshTime,30000);
document.addEventListener('visibilitychange',refreshTime);
$('focus').onchange = updateCount;


let available = [], bookmarks = new Set();

function clearSelection() {
  selectedBankId = selectedBook = null;
  $('scope').hidden = $('resume').hidden = true;
  startBtn.disabled = false;
}

function selectedChapters() {
  return [...$('chapters').querySelectorAll('input:checked')].map(el => el.value);
}

function refreshSessionSummary() {
  const count = Number(badge.textContent);
  const test = selectedMode === 'test';
  const parts = [test ? 'Test' : 'Practice', count + (count === 1 ? ' question' : ' questions')];
  if (test) {
    if ($('minutes').validity.valid) parts.push(Number($('minutes').value) ? $('minutes').value + ' min' : 'Untimed');
    if ($('target').validity.valid) parts.push($('target').value + '% to pass');
  } else if ($('focus').value) {
    parts.push($('focus').selectedOptions[0].textContent);
  }
  if ($('onlyBookmarks').checked) parts.push('Bookmarks only');
  $('sessionSummary').textContent = parts.join(' \u00b7 ');
  for (const button of $('lengthPresets').children) {
    const all = button.dataset.count === 'all';
    button.hidden = !all && Number(button.dataset.count) >= Number(slider.max);
    button.disabled = slider.disabled;
    button.setAttribute('aria-pressed', !button.hidden && !button.disabled && count === Number(all ? slider.max : button.dataset.count));
  }
}

$('lengthPresets').onclick = event => {
  const value = event.target.dataset.count;
  if (!value) return;
  slider.value = value === 'all' ? slider.max : value;
  slider.dispatchEvent(new Event('input'));
};
$('minutes').oninput = $('target').oninput = refreshSessionSummary;

function updateCount() {
  const selected = new Set(selectedChapters());
  const total = $('chapters').childElementCount;
  $('chapterCount').textContent = selected.size + ' of ' + total + ' selected';
  $('allChapters').checked = selected.size === total;
  $('allChapters').indeterminate = selected.size > 0 && selected.size < total;
  const collection = $('collection').value;
  const focus = selectedMode === 'practice' ? $('focus').value : '';
  const weighted = selectedMode === 'test' && $('weighted').checked;
  $('modeHint').textContent = focusHelp[focus];
  $('balanceRow').hidden = !!focus || weighted;
  $('shuffleToggle').closest('.toggle-row').querySelector('.sublabel').textContent = focus
    ? 'Randomize ties within each priority.' : 'Questions are shuffled each time you start.';
  showWeights(weighted);
  const scoped = available.filter(it => (!collection || it.source.collections?.includes(collection)) && selected.has(String(it.chKey)) &&
    (!$('onlyBookmarks').checked || bookmarks.has(it.q.id)));
  const n = focusPool(scoped,plan,focus).length;
  notice.style.display = n ? 'none' : 'block';
  notice.textContent = !scoped.length ? 'No questions match these filters.' :
    focus === 'due' ? 'No reviews due in this selection.' : 'No matching questions. Try regular practice.';
  slider.disabled = startBtn.disabled = !n;
  slider.max = Math.max(1, n);
  slider.value = desiredCount;
  maxLabel.textContent = `(max ${n})`;
  badge.textContent = n ? slider.value : '0';
  previewWeights(scoped,Number(badge.textContent),weighted);
  refreshSessionSummary();
}

$('allChapters').onchange = () => {
  for (const el of $('chapters').querySelectorAll('[type=checkbox]')) el.checked = $('allChapters').checked;
};
$('scope').onchange = updateCount;
$('scope').oninput = e => {
  if (e.target.classList.contains('weight')) updateCount();
};

async function selectBank(id, book) {
  clearSelection();
  selectedBankId = id;
  selectedBook = book;
  startBtn.disabled = true;
  const study = await getStudy(id);
  if (id !== selectedBankId) return;
  available = quizItems(book);
  plan = studyPlan(available,results.filter(r=>r.bankId === id));
  $('focus').value = '';
  initProfiles(id,study,n=>{ desiredCount=n; updateCount(); });
  const names = collectionNames(available);
  $('collection').replaceChildren(new Option('All questions',''), ...names.map(name=>new Option(name,name)));
  $('collectionField').hidden = !names.length;
  bookmarks = new Set(study.bookmarks);
  $('onlyBookmarks').checked = false;
  $('bookmarkCount').textContent = '(' + available.filter(it => bookmarks.has(it.q.id)).length + ')';
  const chapters = new Map();
  for (const it of available) {
    if (!chapters.has(it.chKey)) chapters.set(it.chKey, { title: it.chTitle, count: 0 });
    chapters.get(it.chKey).count++;
  }
  $('chapters').replaceChildren();
  for (const [key, chapter] of chapters) {
    const label = document.createElement('label');
    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    checkbox.value = key;
    checkbox.checked = true;
    const count = document.createElement('small');
    count.dataset.total = chapter.count;
    count.textContent = chapter.count;
    label.append(checkbox, chapter.title, count);
    const line = document.createElement('div');
    line.className = 'chapterLine';
    const weight = document.createElement('input');
    Object.assign(weight,{type:'number',min:'1',max:'100',required:true,value:'1',className:'weight'});
    weight.setAttribute('aria-label','Weight for ' + chapter.title);
    line.append(label,weight);
    $('chapters').append(line);
  }
  $('setupBook').textContent = String(book.source.fileName || book.source.title || 'Question bank').replace(/\.pdf$/i,'');
  $('scope').hidden = false;
  notice.style.display = 'none';
  updateCount();

  localStorage.setItem(currentBankKey, id);
  $('historyBank').value = 'bank';
  refreshDashboard();
  refreshSuggestion();
  const draft = study.draft;
  $('studyLabel').textContent = draft ? 'Continue studying' : 'Selected book';
  $('studyInfo').textContent = draft
    ? (draft.mode === 'test' ? 'Test' : 'Practice') + ' / Question ' + (draft.index + 1) + ' of ' + draft.items.length
    : available.length + (available.length === 1 ? ' question' : ' questions') + ' available';
  if (draft) {
    const expired = draft.deadline && draft.deadline <= Date.now();
    $('resume').textContent = expired ? 'Grade expired test' :
      'Resume ' + draft.mode + ' \u2192';
    $('resume').hidden = false;
    $('resume').onclick = () => {
      location.href = 'quiz.html?' + new URLSearchParams({ bank:id, session:draft.session });
    };
  }
}

// ---------- bank list ----------

const editCover = initCoverEditor(saveCover);
const search = $('bookSearch');
function filterShelf() {
  const query = search.value.trim().replace(/_+/g,' ').toLowerCase();
  const expanded = bankList.classList.contains('expanded');
  const items = Array.from(bankList.children);
  const selected = items.findIndex(item => item.classList.contains('selected'));
  let matches = 0;
  items.forEach((item,index) => {
    const match = item.querySelector('.name').textContent.replace(/_+/g,' ').toLowerCase().includes(query);
    if (match) matches++;
    item.hidden = query ? !match : !expanded && index !== selected && index >= (selected >= 3 ? 2 : 3);
  });
  expandShelf.hidden = !!query || items.length <= 3;
  $('searchStatus').textContent = query ? (matches ? matches + (matches === 1 ? ' book' : ' books') : 'No matching books. Try another title.') : '';
}
search.oninput = filterShelf;
const expandShelf = $('expandShelf');
function setShelfExpanded(expanded) {
  expandShelf.setAttribute('aria-expanded', String(expanded));
  expandShelf.textContent = expanded ? 'Show fewer' : 'View all (' + library.length + ')';
  bankList.classList.toggle('expanded', expanded);
  filterShelf();
}
expandShelf.onclick = () => setShelfExpanded(!bankList.classList.contains('expanded'));

async function refreshBanks() {
  const [banks, history] = await Promise.all([listBanks(),listResults()]);
  library = banks;
  results = history;
  const preferred = selectedBankId || localStorage.getItem(currentBankKey);
  const current = banks.find(b => b.id === preferred) || banks[0];
  if (current) await selectBank(current.id,current.book);
  else {
    localStorage.removeItem(currentBankKey);
    clearSelection();
    available = [];
    refreshDashboard();
  }
  bankList.replaceChildren();
  search.value = '';

  for (const bank of banks) {
    const item = document.createElement('div');
    item.className = 'bank-item' + (bank.id === selectedBankId ? ' selected' : '');
    item.dataset.id = bank.id;
    const title = String(bank.fileName || bank.title || bank.id).replace(/\.pdf$/i,'');

    item.setAttribute('role','group');
    item.setAttribute('aria-label',title);
    item.innerHTML = `
      <button class="body" type="button">
        <span class="cover" aria-hidden="true"></span>
        <span class="name"></span>
        <span class="meta">${bank.questions} question${bank.questions === 1 ? '' : 's'} / ${bank.chapters} chapter${bank.chapters === 1 ? '' : 's'}</span>
      </button>
      <div class="actions">
        <button class="customize">Customize cover</button>
        <button class="export" title="Export backup">Export</button>
        <button class="remove" title="Remove">Remove</button>
      </div>`;
    item.querySelector('.body').setAttribute('aria-pressed', bank.id === selectedBankId);
    const issues = bankItems(bank.book).filter(it => it.issues.length && !it.source.excluded).length;
    const manage = document.createElement('a');
    manage.href = 'manage.html?' + new URLSearchParams({bank:bank.id});
    manage.textContent = 'Manage';
    item.querySelector('.actions').prepend(manage);
    if (issues) {
      const review = document.createElement('a');
      review.href = manage.href + '&review=1';
      review.className = 'reviewLink';
      review.textContent = 'Review ' + issues + (issues === 1 ? ' issue' : ' issues');
      item.querySelector('.actions').append(review);
    }
    item.querySelector('.name').textContent = title;
    const node = item.querySelector('.cover');
    paintCover(node, bookCover(title,bank.id,bank.book.cover));
    item.querySelector('.customize').onclick = () => editCover(bank,title,node);
    item.addEventListener('click', e => {
      if (e.target.closest('.actions')) return;

      for (const b of bankList.children) {
        b.classList.toggle('selected', b === item);
        b.querySelector('.body').setAttribute('aria-pressed', b === item);
      }
      search.value = '';
      filterShelf();
      selectBank(bank.id, bank.book).then(() => {
        if (selectedBankId === bank.id) $('current').focus();
      }).catch(err => showError(err.message));
    });
    item.querySelector('.remove').addEventListener('click', async () => {
      if (!confirm('Remove this bank, its bookmarks and unfinished quiz? Completed results will remain.')) return;
      await deleteBank(bank.id);
      if (selectedBankId === bank.id) clearSelection();
      await refreshBanks();
    });
    item.querySelector('.export').addEventListener('click', () => exportBankJson(bank.book));
    bankList.appendChild(item);
  }
  setShelfExpanded(false);
}

// ---------- mode selection ----------

document.querySelectorAll('.mode').forEach(m => {
  m.addEventListener('click', () => {
    document.querySelectorAll('.mode').forEach(x => x.classList.remove('selected'));
    m.classList.add('selected');
    document.querySelectorAll('.mode').forEach(x => x.setAttribute('aria-pressed', x === m));
    selectedMode = m.dataset.mode;
    $('weightOptions').hidden = $('timing').hidden = $('saveOptions').hidden = selectedMode !== 'test';
    $('practiceOptions').hidden = selectedMode === 'test';
    updateCount();
  });
});

slider.addEventListener('input', () => {
  desiredCount = Number(slider.value);
  if (selectedMode === 'test' && $('weighted').checked) updateCount();
  else {
    badge.textContent = slider.value;
    refreshSessionSummary();
  }
});

// ---------- file selection & scraping ----------

for (const button of document.querySelectorAll('.importPdf')) {
  button.onclick = () => $('browseBtn').click();
}
document.getElementById('browseBtn').addEventListener('click', () => fileInput.click());
dropzone.addEventListener('click', () => $('browseBtn').click());
dropzone.onkeydown = e => {
  if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); dropzone.click(); }
};
dropzone.addEventListener('dragover', e => { e.preventDefault(); dropzone.classList.add('drag'); });
dropzone.addEventListener('dragleave', () => dropzone.classList.remove('drag'));
dropzone.addEventListener('drop', e => {
  e.preventDefault(); dropzone.classList.remove('drag');
  if (e.dataTransfer.files.length) handlePdf(e.dataTransfer.files[0]);
});
fileInput.addEventListener('change', () => { const file = fileInput.files[0]; fileInput.value = ""; if (file) handlePdf(file); });

function setProgress(fraction, label) {
  progress.style.display = 'block';
  progressBar.style.width = `${Math.round(fraction * 100)}%`;
  progressLabel.textContent = label;
}

function showError(msg) {
  errorMsg.textContent = msg;
  errorMsg.style.display = 'block';
}

setupModel();
$('ocr').onchange = () => { $('ocrHint').hidden = !$('ocr').value; };
let scanning;
$('stopScan').onclick = () => {
  scanning?.abort();
  progressLabel.textContent = 'Stopping after this page…';
};

async function handlePdf(file) {
  if (scanning) return;
  errorMsg.textContent = '';
  errorMsg.style.display = 'none';
  if (!/\.pdf$/i.test(file.name)) { showError('Please choose a PDF file.'); return; }
  $('imports').scrollIntoView({block:'center'});
  scanning = new AbortController();
  const options = {ocr:$('ocr').value,signal:scanning.signal};
  $('stopScan').hidden = false;
  for (const el of document.querySelectorAll('.importPdf,#ocr,#browseBtn,#importBtn')) el.disabled = true;
  dropzone.setAttribute('aria-disabled','true');
  setProgress(0.02, `Reading ${file.name}…`);
  try {
    const { scrapePdf } = await import("./scraper.js");
    const buffer = await file.arrayBuffer();
    const book = await scrapePdf(buffer, ({ phase, page, totalPages, pages }) => {
      if (phase === 'ocr') {
        setProgress(0.05 + 0.75 * (page - 1) / totalPages, `Recognizing page ${page} of ${totalPages}…`);
      } else if (phase === 'scan') {
        setProgress(0.05 + 0.75 * (page / totalPages), `Scanning page ${page} of ${totalPages}…`);
      } else if (phase === 'images') {
        setProgress(0.85 + 0.1 * (pages / totalPages), `Extracting exhibit images (${pages}/${totalPages} pages)…`);
      }
    }, options);
    options.signal.throwIfAborted();
    $('stopScan').hidden = true;
    if (!book.stats.questions && !options.ocr) throw Error('No questions found. Try OCR on every page for a scanned PDF.');
    setProgress(0.97, 'Saving to cache…');
    const id = await saveBank(book, file);
    const summary = quizSummary(book);
    setProgress(1, `Done — ${summary.questions} question${summary.questions === 1 ? '' : 's'} from ${summary.chapters} chapter${summary.chapters === 1 ? '' : 's'}.`);
    selectedBankId = id;
    await refreshBanks();
    $('current').focus();
    if (book.source.ocrPages) setProgress(1,`OCR read ${book.source.ocrPages} pages. Check the extracted answers in Manage.`);
    if (selectedBook.editToken) setProgress(1,'This bank already has edits. Your saved version was kept.');
    setTimeout(() => { if (!scanning) progress.style.display = 'none'; }, options.ocr ? 10000 : 2500);
  } catch (err) {
    progress.style.display = 'none';
    showError(options.signal.aborted ? 'Import canceled.' : `Import failed: ${err.message || err}`);
  } finally {
    scanning = null;
    for (const el of document.querySelectorAll('.importPdf,#ocr,#browseBtn,#importBtn')) el.disabled = false;
    dropzone.removeAttribute('aria-disabled');
    $('stopScan').hidden = true;
  }
}

// ---------- backup export / import ----------

document.getElementById('importBtn').addEventListener('click', () => importInput.click());
importInput.addEventListener('change', async () => {
  if (!importInput.files.length) return;
  try {
    selectedBankId = await importBankJson(importInput.files[0]);
    errorMsg.style.display = 'none';
    await refreshBanks();
    $('current').focus();
  } catch (err) {
    showError(`Import failed: ${err.message || err}`);
  }
  importInput.value = '';
});

// ---------- start ----------

startBtn.addEventListener('click', () => {
  if (!selectedBankId) { notice.style.display = 'block'; return; }
  if (selectedMode === 'test' && !testReady()) return;
  const qs = new URLSearchParams({
    minutes: selectedMode === 'test' ? $('minutes').value : '0',
    mix: $('mixAnswers').checked ? '1' : '0',
    collection: $('collection').value,
    bookmarks: $('onlyBookmarks').checked ? '1' : '0',
    bank: selectedBankId,
    mode: selectedMode,
    count: String(slider.value),
    shuffle: shuffleToggle.checked ? '1' : '0',
    balance: balanceToggle.checked ? '1' : '0',
  });
  if (selectedMode === 'test') {
    qs.set('target',$('target').value);
    if ($('weighted').checked) for (const [,value] of testChapters()) qs.append('weight',value);
  } else if ($('focus').value) qs.set('focus',$('focus').value);
  for (const key of selectedChapters()) qs.append('chapter', key);
  location.href = `quiz.html?${qs.toString()}`;
});

function refreshDashboard() {
  $('current').hidden = $('spread').hidden = !selectedBankId;
  $('booksLink').href = selectedBankId ? '#library' : '#imports';
  $('history').hidden = $('historyLink').hidden = !selectedBankId && !results.length;
  const name = selectedBook?.source.fileName || selectedBook?.source.title || 'Question bank';
  renderDashboard(available, results, selectedBankId, name.replace(/\.pdf$/i,''),
    id => {
      const bank = library.find(b => b.id === id);
      return bank ? bankItems(bank.book).map(it => ({...it, playable:!it.source.excluded && isGradable(it)})) : [];
    },
    key => {
      $('modePractice').click();
      $('focus').value = '';
      $('collection').value = '';
      $('onlyBookmarks').checked = false;
      for (const box of $('chapters').querySelectorAll('[type=checkbox]')) box.checked = box.value === String(key);
      updateCount();
      $('settings').scrollIntoView({block:'start'});
      $('settings').focus({preventScroll:true});
    });
}

const restoreFile = document.getElementById('restoreFile');
const backupStatus = document.getElementById('backupStatus');
if (identity()) {
  $('guestCopy').hidden=false;
  $('syncSummary').hidden=false;
  $('syncOwner').textContent='Signed in as '+session().user.email;
  const stamp=currentBankKey+':lastSync';
  let syncing=false, queued=false, failed=false;
  async function showSync() {
    if (queued) return;
    queued=true;
    try {
      const n=await pendingCount();
      const last=Number(localStorage.getItem(stamp));
      const state=!navigator.onLine?'Offline':syncing?'Syncing...':failed?'Sync stopped':
        last?'Last synced '+new Date(last).toLocaleString():'No sync yet';
      $('syncLabel').textContent=state+(n?' · '+n+' pending '+(n===1?'change':'changes'):'');
      $('syncLibrary').disabled=syncing||!navigator.onLine;
      $('syncLibrary').textContent=syncing?'Syncing...':!navigator.onLine?'Reconnect to sync':failed?'Retry sync':'Sync now';
    } catch { $('syncLabel').textContent='Could not check local changes.'; }
    finally { queued=false; }
  }
  for (const event of ['online','offline','focus','studychange','storage']) window.addEventListener(event,showSync);
  showSync();
  $('syncLibrary').onclick=async()=>{
    if (!confirm('Sync books, edits, results, bookmarks, profiles and unfinished quizzes with '+session().user.email+'? Removed books will be archived across devices.')) return;
    syncing=true;
    $('syncLibrary').disabled=true;
    $('copyGuest').disabled=true;
    showSync();
    $('syncStatus').textContent='Syncing books...';
    try {
      const {sync}=await import('./library.js');
      const {sent,received,results}=await sync();
      await refreshBanks();
      failed=false;
      localStorage.setItem(stamp,String(Date.now()));
      $('syncStatus').textContent=`Books uploaded: ${sent}. Books received: ${received}. Results uploaded: ${results.sent}. Results received: ${results.received}.`;
    } catch(e) {
      failed=true;
      $('syncStatus').textContent='Sync stopped. '+e.message+' Local changes are retained.';
    } finally {
      syncing=false;
      $('copyGuest').disabled=false;
      showSync();
    }
  };
  $('copyGuest').onclick=async()=>{
    $('copyGuest').disabled=true;
    try {
      if (await copyGuest((books,results)=>confirm(
        `Copy ${books} books and ${results} results, including bookmarks and unfinished quizzes, to ${session().user.email} on this device?`))) {
        $('copyStatus').textContent='Guest library copied. The original is unchanged.';
        await refreshBanks();
      }
    } catch (e) { $('copyStatus').textContent=e.message; }
    finally { $('copyGuest').disabled=false; }
  };
}

document.getElementById('backupAll').onclick = async () => {
  try {
    await exportAll();
    backupStatus.textContent = 'Backup download started.';
  } catch (err) { showError('Backup failed: ' + err.message); }
};
document.getElementById('restoreAll').onclick = () => restoreFile.click();
restoreFile.onchange = async () => {
  const file = restoreFile.files[0];
  restoreFile.value = '';
  if (!file) return;
  errorMsg.style.display = 'none';
  backupStatus.textContent = '';
  try {
    const restored = await restoreAll(file, (banks, results) =>
      confirm(`Replace ALL banks, bookmarks, unfinished quizzes and results with ${banks} banks and ${results} results? This cannot be undone.`));
    if (!restored) return;
    clearSelection();
    backupStatus.textContent = 'Backup restored. Choose a bank to start.';
    await refreshBanks();
  } catch (err) { showError('Restore failed: ' + err.message); }
};

refreshBanks().then(() => {
  if (location.hash === '#settings' && selectedBankId) $('settings').scrollIntoView();
}).catch(err => showError(err.message));


window.addEventListener('pageshow', e => { if (e.persisted) location.reload(); });
