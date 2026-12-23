import { quizItems, correctKeys, isCorrect, isGradable, buildAttempts } from './grading.js';
import { getBank, saveResult } from './store.js';

const params = new URLSearchParams(location.search);
const bankId = params.get('bank');
const mode = params.get('mode') === 'test' ? 'test' : 'practice';
const count = Math.max(1, parseInt(params.get('count') || '20', 10) || 20);
const shuffleWanted = params.get('shuffle') !== '0';
const balance = params.get('balance') !== '0';

const $ = id => document.getElementById(id);
const loading = $('loading'), fatal = $('fatal'), quizArea = $('quizArea'), resultsArea = $('resultsArea');
const bookName = $('bookName'), bookSub = $('bookSub'), modeBadge = $('modeBadge'), scoreChip = $('scoreChip');
const qBar = $('qBar'), qCount = $('qCount'), dots = $('dots'), chips = $('chips');
const qText = $('qText'), qImg = $('qImg'), optionsEl = $('options'), feedback = $('feedback');
const prevBtn = $('prevBtn'), nextBtn = $('nextBtn'), checkBtn = $('checkBtn');

function die(msg) {
  loading.style.display = 'none';
  fatal.style.display = 'block';
  fatal.textContent = msg;
  throw new Error(msg);
}

function shuffle(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// ---------- load bank ----------

if (!bankId) die('Choose a bank on the home page first.');
let book;
try {
  book = await getBank(bankId);
} catch (err) {
  die(`Could not open the question bank: ${err.message || err}`);
}
if (!book) die('Bank unavailable. Choose another bank on the home page.');

bookName.textContent = book.source.fileName || book.source.title || 'Question bank';
modeBadge.textContent = mode === 'test' ? '📝 Test Mode' : '🎯 Practice Mode';

// ---------- build pool ----------

const gradable = quizItems(book);
if (!gradable.length) { die('This bank has no gradable questions.'); }

function selectItems() {
  let pool;
  if (balance) {
    // round-robin across chapters so every domain is represented
    const byCh = new Map();
    for (const it of gradable) {
      if (!byCh.has(it.chKey)) byCh.set(it.chKey, []);
      byCh.get(it.chKey).push(it);
    }
    const lists = [...byCh.values()].map(l => (shuffleWanted ? shuffle(l) : l));
    pool = [];
    let added = true;
    while (pool.length < count && added) {
      added = false;
      for (const l of lists) {
        if (l.length && pool.length < count) { pool.push(l.shift()); added = true; }
      }
    }
  } else {
    pool = (shuffleWanted ? shuffle(gradable) : gradable).slice(0, count);
  }
  return pool;
}

let items = selectItems();
// answers[i] = Set of chosen keys; revealed[i] = practice-mode reveal state
let answers = items.map(it => new Set(it.q.multiAnswer ? [] : null));
let revealed = items.map(() => false);
let idx = 0;
let correctCount = 0, answeredCount = 0;

bookSub.textContent = `${items.length} questions · ${new Set(items.map(i => i.chKey)).size} chapters`;

// ---------- rendering ----------

function renderDots() {
  dots.innerHTML = '';
  items.forEach((it, i) => {
    const d = document.createElement('div');
    d.className = 'dot';
    if (answers[i].size) d.classList.add('answered');
    if (i === idx) d.classList.add('current');
    if (revealed[i]) d.classList.add(isCorrect(it, answers[i]) ? 'correct' : 'wrong');
    d.textContent = String(i + 1);
    d.title = `${it.chTitle} — #${it.q.number}`;
    d.addEventListener('click', () => { idx = i; render(); });
    dots.appendChild(d);
  });
}

function render() {
  const it = items[idx];
  const q = it.q;
  qBar.style.width = `${Math.round(((idx + 1) / items.length) * 100)}%`;
  qCount.textContent = `Question ${idx + 1} of ${items.length}`;
  chips.innerHTML = `
    <span class="chip">📖 ${escapeHtml(it.chTitle)}</span>
    <span class="chip">Question ${escapeHtml(q.number)}</span>
    <span class="chip">page ${escapeHtml(q.page)}</span>
    ${q.multiAnswer ? '<span class="chip">multiple answers</span>' : ''}`;
  qText.textContent = q.text;
  if (q.image) { qImg.src = q.image; qImg.style.display = 'block'; }
  else { qImg.style.display = 'none'; qImg.removeAttribute('src'); }

  optionsEl.innerHTML = '';
  optionsEl.classList.remove('locked');
  feedback.className = 'feedback';
  feedback.innerHTML = '';

  const locked = mode === 'practice' && revealed[idx];

  for (const ch of q.choices) {
    const opt = document.createElement('div');
    opt.className = 'option';
    opt.dataset.key = ch.key;
    opt.innerHTML = `<div class="key">${escapeHtml(ch.key)}</div><div>${escapeHtml(ch.text)}</div>`;
    if (answers[idx].has(ch.key)) opt.classList.add('selected');
    if (locked) {
      const ck = correctKeys(it);
      if (ck.has(ch.key)) opt.classList.add('correct');
      else if (answers[idx].has(ch.key)) opt.classList.add('wrong');
      optionsEl.classList.add('locked');
    }
    opt.addEventListener('click', () => onChoice(ch.key));
    optionsEl.appendChild(opt);
  }
  if (locked) showFeedback(it);

  prevBtn.disabled = idx === 0;
  checkBtn.style.display = (mode === 'practice' && q.multiAnswer && !locked && answers[idx].size) ? 'inline-flex' : 'none';
  const last = idx === items.length - 1;
  nextBtn.textContent = last ? (mode === 'test' ? 'Finish ✓' : 'See results ✓') : 'Next →';
  renderDots();
  updateScoreChip();
}

function escapeHtml(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function onChoice(key) {
  if (mode === 'practice' && revealed[idx]) return;
  const it = items[idx];
  if (it.q.multiAnswer) {
    if (answers[idx].has(key)) answers[idx].delete(key); else answers[idx].add(key);
    render();
    if (mode === 'practice') checkBtn.style.display = answers[idx].size ? 'inline-flex' : 'none';
  } else {
    answers[idx] = new Set([key]);
    if (mode === 'practice') { reveal(); }
    else { render(); }
  }
}

function reveal() {
  if (revealed[idx]) return;
  const it = items[idx];
  revealed[idx] = true;
  answeredCount++;
  if (isCorrect(it, answers[idx])) correctCount++;
  render();
}

function showFeedback(it) {
  const ok = isCorrect(it, answers[idx]);
  feedback.className = `feedback show ${ok ? 'good' : 'bad'}`;
  const your = [...answers[idx]].join(', ') || '(none)';
  feedback.innerHTML = `
    <div class="verdict">${ok ? '✓ Correct!' : `✗ Incorrect — answer: ${escapeHtml([...correctKeys(it)].join(', '))}`}</div>
    <div class="explain-label">Your answer: ${escapeHtml(your)}</div>
    ${it.q.explanation ? `<div class="explain-label">Explanation</div><div class="explain">${escapeHtml(it.q.explanation)}</div>` : ''}`;
}

function updateScoreChip() {
  if (mode === 'practice') {
    scoreChip.style.display = 'inline-block';
    scoreChip.textContent = `✓ ${correctCount} / ${answeredCount}`;
  } else {
    scoreChip.style.display = 'none';
  }
}

prevBtn.addEventListener('click', () => { if (idx > 0) { idx--; render(); } });
nextBtn.addEventListener('click', () => {
  if (idx < items.length - 1) { idx++; render(); }
  else if (mode === 'test') finishTest();
  else finishPractice();
});
checkBtn.addEventListener('click', reveal);

// ---------- in-page confirm (native confirm() blocks automation & looks out of place) ----------

const confirmModal = $('confirmModal'), confirmMsg = $('confirmMsg');
function askConfirm(msg) {
  return new Promise(resolve => {
    confirmMsg.textContent = msg;
    confirmModal.style.display = 'grid';
    $('confirmOk').onclick = () => { confirmModal.style.display = 'none'; resolve(true); };
    $('confirmCancel').onclick = () => { confirmModal.style.display = 'none'; resolve(false); };
  });
}

// ---------- finishing ----------

function chapterBreakdown() {
  const map = new Map();
  items.forEach((it, i) => {
    if (!isGradable(it)) return;
    if (!map.has(it.chKey)) map.set(it.chKey, { title: it.chTitle, total: 0, correct: 0 });
    const row = map.get(it.chKey);
    row.total++;
    if (revealed[i] && isCorrect(it, answers[i])) row.correct++;
  });
  return [...map.entries()].map(([key, v]) => ({ key, ...v }));
}

function missItems() {
  return items
    .map((it, i) => ({ it, i }))
    .filter(({ it, i }) => isGradable(it) && !(revealed[i] && isCorrect(it, answers[i])))
    .map(({ it, i }) => ({
      chapter: it.chTitle,
      number: it.q.number,
      text: it.q.text,
      yours: [...answers[i]].join(', ') || '(no answer)',
      correct: [...correctKeys(it)].join(', '),
      explanation: it.q.explanation,
    }));
}

async function finishTest() {
  let skipped = 0;
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    if (isGradable(it) && !answers[i].size) skipped++;
  }
  if (skipped > 0 && !(await askConfirm(`${skipped} question(s) have no answer selected. Finish anyway?`))) return;
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    if (isGradable(it) && !revealed[i]) {
      revealed[i] = true;
      answeredCount++;
      if (isCorrect(it, answers[i])) correctCount++;
    }
  }
  await showResults();
}

function finishPractice() { showResults(); }

async function showResults() {
  quizArea.style.display = 'none';
  resultsArea.style.display = 'block';
  const gradeableCount = items.filter(isGradable).length;
  const pct = gradeableCount ? Math.round((correctCount / gradeableCount) * 100) : 0;
  const pctEl = $('resPct');
  pctEl.textContent = `${pct}%`;
  pctEl.className = `pct ${pct >= 70 ? 'pass' : 'fail'}`;
  $('resFrac').textContent = `${correctCount} correct out of ${gradeableCount} graded question${gradeableCount === 1 ? '' : 's'}`;

  const rows = chapterBreakdown();
  const tbody = $('resTable').querySelector('tbody');
  tbody.innerHTML = '';
  for (const r of rows) {
    const tr = document.createElement('tr');
    const p = r.total ? Math.round((r.correct / r.total) * 100) : 0;
    tr.innerHTML = `<td>${escapeHtml(r.title)}</td><td>${r.correct} / ${r.total}</td>
      <td class="bar-cell"><div class="mini-bar"><div style="width:${p}%"></div></div></td>`;
    tbody.appendChild(tr);
  }

  const misses = missItems();
  const missEl = $('missList');
  if (!misses.length) {
    missEl.innerHTML = '<p style="color:var(--good);font-weight:600">Perfect run — nothing missed. 🎉</p>';
  } else {
    missEl.innerHTML = `<h3 style="margin:18px 0 10px;font-size:15px">Missed questions (${misses.length})</h3>`;
    for (const m of misses) {
      const div = document.createElement('div');
      div.className = 'miss-item';
      div.innerHTML = `
        <div class="qline">#${escapeHtml(m.number)} · ${escapeHtml(m.chapter)} — ${escapeHtml(m.text.slice(0, 140))}${m.text.length > 140 ? '…' : ''}</div>
        <div class="answers">Your answer: <b class="no">${escapeHtml(m.yours)}</b> · Correct: <b class="yes">${escapeHtml(m.correct)}</b></div>
        ${m.explanation ? `<details><summary>Explanation</summary><div class="expl">${escapeHtml(m.explanation)}</div></details>` : ''}`;
      missEl.appendChild(div);
    }
  }

  const status = $('saveStatus');
  status.textContent = 'Saving…';
  try {
    await saveResult({
      attempts: buildAttempts(items, answers, revealed),
      bankId,
      bankName: book.source.fileName || book.source.title || '',
      mode, date: Date.now(),
      total: gradeableCount, correct: correctCount, pct,
      perChapter: rows,
    });
    status.textContent = 'Results saved';
  } catch (err) { status.textContent = 'Results could not be saved: ' + err.message; }
}

$('retakeBtn').addEventListener('click', () => {
  items = selectItems();
  answers = items.map(it => new Set(it.q.multiAnswer ? [] : null));
  revealed = items.map(() => false);
  idx = 0; correctCount = 0; answeredCount = 0;
  resultsArea.style.display = 'none';
  quizArea.style.display = 'block';
  render();
});

// ---------- go ----------

loading.style.display = 'none';
quizArea.style.display = 'block';
render();
