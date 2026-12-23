import { quizSummary } from './grading.js';
import { exportAll, restoreAll, listBanks, saveBank, deleteBank, exportBankJson, importBankJson, listResults } from './store.js';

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
const resultsList = document.getElementById('resultsList');

let selectedBankId = null;
let selectedBook = null;
let selectedMode = 'practice';

// ---------- bank list ----------

async function refreshBanks() {
  const banks = await listBanks();
  bankList.innerHTML = '';
  emptyBanks.style.display = banks.length ? 'none' : 'block';
  for (const bank of banks) {
    const item = document.createElement('div');
    item.className = 'bank-item' + (bank.id === selectedBankId ? ' selected' : '');
    item.dataset.id = bank.id;
    item.innerHTML = `
      <span class="icon">📕</span>
      <div class="body">
        <div class="name"></div>
        <div class="meta">${bank.questions} questions · ${bank.chapters} chapters</div>
      </div>
      <div class="actions">
        <button class="export" title="Export backup">⬇</button>
        <button class="remove" title="Remove">✕</button>
      </div>`;
    item.querySelector('.name').textContent = bank.fileName || bank.title || bank.id;
    item.addEventListener('click', e => {
      if (e.target.closest('.actions')) return;
      if (!bank.questions) { showError('This bank has no playable questions.'); return; }
      selectedBankId = bank.id;
      selectedBook = bank.book;
      document.querySelectorAll('.bank-item').forEach(b => b.classList.remove('selected'));
      item.classList.add('selected');
      slider.max = bank.questions;
      if (+slider.value > bank.questions) slider.value = bank.questions;
      badge.textContent = slider.value;
      maxLabel.textContent = `(max ${bank.questions})`;
      notice.style.display = 'none';
    });
    item.querySelector('.remove').addEventListener('click', async () => {
      if (!confirm('Remove this question bank from the cache?')) return;
      await deleteBank(bank.id);
      if (selectedBankId === bank.id) { selectedBankId = null; selectedBook = null; }
      refreshBanks();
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
    selectedMode = m.dataset.mode;
  });
});

slider.addEventListener('input', () => { badge.textContent = slider.value; });

// ---------- file selection & scraping ----------

document.getElementById('browseBtn').addEventListener('click', () => fileInput.click());
dropzone.addEventListener('click', () => fileInput.click());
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
    selectedBook = book;
    await refreshBanks();
    slider.max = summary.questions;
    slider.value = Math.min(20, summary.questions);
    badge.textContent = slider.value;
    maxLabel.textContent = `(max ${summary.questions})`;
    setTimeout(() => { progress.style.display = 'none'; }, 2500);
  } catch (err) {
    console.error(err);
    progress.style.display = 'none';
    showError(`Scraping failed: ${err.message || err}`);
  }
}

// ---------- backup export / import ----------

document.getElementById('exportBtn').addEventListener('click', () => {
  if (!selectedBook) { showError('Select a question bank first.'); return; }
  exportBankJson(selectedBook);
});
document.getElementById('importBtn').addEventListener('click', () => importInput.click());
importInput.addEventListener('change', async () => {
  if (!importInput.files.length) return;
  try {
    await importBankJson(importInput.files[0]);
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
  const qs = new URLSearchParams({
    bank: selectedBankId,
    mode: selectedMode,
    count: String(slider.value),
    shuffle: shuffleToggle.checked ? '1' : '0',
    balance: balanceToggle.checked ? '1' : '0',
  });
  location.href = `quiz.html?${qs.toString()}`;
});

// ---------- recent results ----------

async function refreshResults() {
  let results = [];
  try { results = await listResults(null); } catch { /* db unavailable */ }
  results.sort((a, b) => b.date - a.date);
  results = results.slice(0, 8);
  if (!results.length) {
    resultsList.innerHTML = '<div class="empty-banks">No quiz attempts recorded yet.</div>';
    return;
  }
  resultsList.innerHTML = '';
  for (const r of results) {
    const div = document.createElement('div');
    div.className = 'bank-item';
    div.style.cursor = 'default';
    const when = new Date(r.date).toLocaleString();
    const pct = Math.round(r.pct ?? (r.total ? (r.correct / r.total) * 100 : 0));
    div.innerHTML = `
      <div class="icon">${r.mode === 'test' ? '📝' : '🎯'}</div>
      <div class="body">
        <div class="name">${escapeHtml(r.bankName || 'Question bank')}</div>
        <div class="meta">${r.mode === 'test' ? 'Test' : 'Practice'} · ${when} · <span style="color:${pct >= 70 ? 'var(--good)' : 'var(--bad)'};font-weight:700">${pct}%</span> (${r.correct}/${r.total})</div>
      </div>`;
    resultsList.appendChild(div);
  }
}

function escapeHtml(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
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
      confirm(`Replace ALL current banks and results with ${banks} banks and ${results} results? This cannot be undone.`));
    if (!restored) return;
    selectedBankId = selectedBook = null;
    backupStatus.textContent = 'Backup restored. Choose a bank to start.';
    await Promise.all([refreshBanks(), refreshResults()]);
  } catch (err) { showError('Restore failed: ' + err.message); }
};

refreshBanks().catch(err => showError(err.message));
refreshResults();
