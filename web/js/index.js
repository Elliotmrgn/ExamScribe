import { bankItems, collectionNames } from './questions.js';
import { renderDashboard } from './dashboard.js';
import { quizItems, isGradable, quizSummary } from './grading.js';
import { getStudy, exportAll, restoreAll, listBanks, saveBank, deleteBank, exportBankJson, importBankJson, listResults } from './store.js';

const bankList = document.getElementById('bankList');
const emptyBanks = document.getElementById('emptyBanks');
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
let available = [], bookmarks = new Set();

function clearSelection() {
  selectedBankId = selectedBook = null;
  $('scope').hidden = $('resume').hidden = true;
  startBtn.disabled = false;
}

function selectedChapters() {
  return [...$('chapters').querySelectorAll('input:checked')].map(el => el.value);
}

function updateCount() {
  const selected = new Set(selectedChapters());
  const total = $('chapters').childElementCount;
  $('allChapters').checked = selected.size === total;
  $('allChapters').indeterminate = selected.size > 0 && selected.size < total;
  const collection = $('collection').value;
  const n = available.filter(it => (!collection || it.source.collections?.includes(collection)) && selected.has(String(it.chKey)) &&
    (!$('onlyBookmarks').checked || bookmarks.has(it.q.id))).length;
  slider.disabled = startBtn.disabled = !n;
  slider.max = Math.max(1, n);
  slider.value = desiredCount;
  maxLabel.textContent = `(max ${n})`;
  badge.textContent = n ? slider.value : '0';
}

$('allChapters').onchange = () => {
  for (const el of $('chapters').querySelectorAll('input')) el.checked = $('allChapters').checked;
};
$('scope').onchange = updateCount;

async function selectBank(id, book) {
  clearSelection();
  selectedBankId = id;
  selectedBook = book;
  startBtn.disabled = true;
  const study = await getStudy(id);
  if (id !== selectedBankId) return;
  available = quizItems(book);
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
    count.textContent = chapter.count;
    label.append(checkbox, chapter.title, count);
    $('chapters').append(label);
  }
  $('scope').hidden = false;
  notice.style.display = 'none';
  updateCount();

  localStorage.setItem('examscribe.currentBank', id);
  $('historyBank').value = 'bank';
  refreshDashboard();
  const draft = study.draft;
  if (draft) {
    const expired = draft.deadline && draft.deadline <= Date.now();
    $('resume').textContent = expired ? 'Grade expired test' :
      `Resume ${draft.mode} · question ${draft.index + 1} of ${draft.items.length}`;
    $('resume').hidden = false;
    $('resume').onclick = () => {
      location.href = 'quiz.html?' + new URLSearchParams({ bank:id, session:draft.session });
    };
  }
}

// ---------- bank list ----------

async function refreshBanks() {
  const [banks, history] = await Promise.all([listBanks(),listResults()]);
  library = banks;
  results = history;
  const preferred = selectedBankId || localStorage.getItem('examscribe.currentBank');
  const current = banks.find(b => b.id === preferred) || banks[0];
  if (current) await selectBank(current.id,current.book);
  else {
    localStorage.removeItem('examscribe.currentBank');
    clearSelection();
    available = [];
    refreshDashboard();
  }
  bankList.innerHTML = '';
  emptyBanks.style.display = banks.length ? 'none' : 'block';
  for (const bank of banks) {
    const item = document.createElement('div');
    item.className = 'bank-item' + (bank.id === selectedBankId ? ' selected' : '');
    item.dataset.id = bank.id;
    item.innerHTML = `
      <button class="body" type="button">
        <span class="name"></span>
        <span class="meta">${bank.questions} questions · ${bank.chapters} chapters</span>
      </button>
      <div class="actions">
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
    item.querySelector('.name').textContent = bank.fileName || bank.title || bank.id;
    item.addEventListener('click', e => {
      if (e.target.closest('.actions')) return;

      for (const b of bankList.children) {
        b.classList.toggle('selected', b === item);
        b.querySelector('.body').setAttribute('aria-pressed', b === item);
      }
      selectBank(bank.id, bank.book).catch(err => showError(err.message));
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
}

// ---------- mode selection ----------

document.querySelectorAll('.mode').forEach(m => {
  m.addEventListener('click', () => {
    document.querySelectorAll('.mode').forEach(x => x.classList.remove('selected'));
    m.classList.add('selected');
    document.querySelectorAll('.mode').forEach(x => x.setAttribute('aria-pressed', x === m));
    $('modeHint').textContent = m.dataset.mode === 'test' ? 'Review answers after submitting.' : 'Get feedback after each answer.';
    selectedMode = m.dataset.mode;
    $('timing').hidden = selectedMode !== 'test';
  });
});

slider.addEventListener('input', () => { desiredCount = Number(slider.value); badge.textContent = slider.value; });

// ---------- file selection & scraping ----------

document.getElementById('browseBtn').addEventListener('click', () => fileInput.click());
dropzone.addEventListener('click', () => fileInput.click());
dropzone.onkeydown = e => {
  if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fileInput.click(); }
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

async function handlePdf(file) {
  errorMsg.style.display = 'none';
  if (!/\.pdf$/i.test(file.name)) { showError('Please choose a PDF file.'); return; }
  setProgress(0.02, `Reading ${file.name}…`);
  try {
    const { scrapePdf } = await import("./scraper.js");
    const buffer = await file.arrayBuffer();
    const book = await scrapePdf(buffer, ({ phase, page, totalPages, pages }) => {
      if (phase === 'scan') {
        setProgress(0.05 + 0.75 * (page / totalPages), `Scanning page ${page} of ${totalPages}…`);
      } else if (phase === 'images') {
        setProgress(0.85 + 0.1 * (pages / totalPages), `Extracting exhibit images (${pages}/${totalPages} pages)…`);
      }
    });
    setProgress(0.97, 'Saving to cache…');
    const id = await saveBank(book, file);
    const summary = quizSummary(book);
    setProgress(1, `Done — ${summary.questions} questions from ${summary.chapters} chapters.`);
    selectedBankId = id;
    await refreshBanks();
    if (selectedBook.editToken) setProgress(1,'This bank already has edits. Your saved version was kept.');
    setTimeout(() => { progress.style.display = 'none'; }, 2500);
  } catch (err) {
    console.error(err);
    progress.style.display = 'none';
    showError(`Scraping failed: ${err.message || err}`);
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
  } catch (err) {
    showError(`Import failed: ${err.message || err}`);
  }
  importInput.value = '';
});

// ---------- start ----------

startBtn.addEventListener('click', () => {
  if (!selectedBankId) { notice.style.display = 'block'; return; }
  if (selectedMode === 'test' && !$('minutes').reportValidity()) return;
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
  for (const key of selectedChapters()) qs.append('chapter', key);
  location.href = `quiz.html?${qs.toString()}`;
});

function refreshDashboard() {
  $('quizLink').hidden = !selectedBankId;
  $('history').hidden = $('historyLink').hidden = !selectedBankId && !results.length;
  const name = selectedBook?.source.fileName || selectedBook?.source.title || 'Question bank';
  renderDashboard(available, results, selectedBankId, name.replace(/\.pdf$/i,''),
    id => {
      const bank = library.find(b => b.id === id);
      return bank ? bankItems(bank.book).map(it => ({...it, playable:!it.source.excluded && isGradable(it)})) : [];
    },
    key => {
      $('modePractice').click();
      $('collection').value = '';
      $('onlyBookmarks').checked = false;
      for (const box of $('chapters').querySelectorAll('input')) box.checked = box.value === String(key);
      updateCount();
      $('settings').scrollIntoView({block:'start'});
      startBtn.focus({preventScroll:true});
    });
}

const restoreFile = document.getElementById('restoreFile');
const backupStatus = document.getElementById('backupStatus');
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

refreshBanks().catch(err => showError(err.message));


window.addEventListener('pageshow', e => { if (e.persisted) location.reload(); });
