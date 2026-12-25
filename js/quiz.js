import { chapterTable, answerReview } from './review.js';
import { addExplanation } from './tutor.js';
import { focusNames, focusPool, studyPlan, weightedPool } from './adaptive.js';
import { bankItems } from './questions.js';
import { quizItems, correctKeys, isCorrect, isGradable, buildAttempts } from './grading.js';
import { getBank, getStudy, saveStudy, listResults } from './store.js';

const params = new URLSearchParams(location.search);
const bankId = params.get('bank');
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
  const home = document.createElement('a');
  home.href = 'index.html';
  home.textContent = ' Return home';
  fatal.append(home);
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
const study = bankId ? await getStudy(bankId).catch(err => die(err.message)) : {};
const prior = study.draft;
const draft = params.has('session') && params.get('session') === prior?.session ? prior : null;
const mode = draft?.mode ?? (params.get('mode') === 'test' ? 'test' : 'practice');

let book;
try {
  book = await getBank(bankId);
} catch (err) {
  die(`Could not open the question bank: ${err.message || err}`);
}
if (!book) die('Bank unavailable. Choose another bank on the home page.');

bookName.textContent = String(book.source.fileName || book.source.title || 'Question bank').replace(/\.pdf$/i,'');
const config = draft ? new URLSearchParams(draft.settings) : params;
const requested = config.get('focus');
const focus = mode === 'practice' && Object.hasOwn(focusNames,requested) ? requested : '';
const target = mode === 'test' ? Math.min(100,Math.max(1,parseInt(config.get('target'),10) || 70)) : 70;
modeBadge.textContent = mode === 'test' ? 'Test' : focusNames[focus] ?? 'Practice';

// ---------- build pool ----------

if (params.has('session') && !draft) die('This quiz is no longer active.');
const session = draft?.session ?? crypto.randomUUID();
const bookmarks = new Set(study.bookmarks);
const chapters = params.getAll('chapter');
const all = draft ? bankItems(book,new Map(draft.items.map(i=>[i.id,i.revision ?? 0]))) : quizItems(book);
const collection = params.get('collection');
const byId = new Map(all.map(it => [it.q.id, it]));
let gradable = all.filter(it => (!collection || it.source.collections?.includes(collection)) && (!chapters.length || chapters.includes(String(it.chKey))) &&
  (params.get('bookmarks') !== '1' || bookmarks.has(it.q.id)));
if (params.has('retry') && !draft) {
  const result = (await listResults(bankId)).find(r => String(r.id) === params.get('retry'));
  const misses = new Set(result?.attempts?.filter(a => !a.correct).map(a => a.questionId));
  gradable = all.filter(it => misses.has(it.q.id));
}
if (!draft && focus) {
  const plan = studyPlan(all,await listResults(bankId));
  gradable = focusPool(shuffleWanted ? shuffle(gradable) : gradable,plan,focus);
  if (!gradable.length) die('No questions match this review. Choose another practice set.');
}
if (draft) gradable = all;
if (!gradable.length) { die('This bank has no gradable questions.'); }

function selectItems() {
  if (params.has('retry')) return shuffle(gradable);
  if (focus) return gradable.slice(0,count);
  if (mode === 'test' && params.has('weight')) {
    const values = params.getAll('weight').map(Number);
    const weights = new Map(chapters.map((key,i)=>[key,values[i]]));
    if (values.length !== chapters.length || values.some(n=>!Number.isInteger(n) || n<1 || n>100)) {
      die('Invalid chapter weights. Check your exam profile.');
    }
    const pool = weightedPool(shuffleWanted ? shuffle(gradable) : gradable,count,weights);
    return shuffleWanted ? shuffle(pool) : pool;
  }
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

const items = draft ? draft.items.map(i => byId.get(i.id)) : selectItems();
if (items.some(it => !it)) die('This bank has changed. Start a new quiz.');
if (!draft && prior && !confirm('Replace the unfinished quiz for this bank?')) {
  location.replace('index.html');
  die('Kept your previous quiz.');
}

function choiceOrder(q) {
  const keys = q.choices.map(c => c.key);
  const dependent = /\b(above|below|preceding|following options|(?:both|either|neither|option|choice|answer)\s+[A-H]\b|[A-H]\s+(?:and|or)\s+[A-H]\b)/i;
  return params.get('mix') === '1' && !/\b(?:choice|option|answer)\s+[A-H]\b/i.test(q.text) && !q.choices.some(c => dependent.test(c.text))
    ? shuffle(keys) : keys;
}

const orders = items.map((it,i) => draft?.items[i].order ?? choiceOrder(it.q));
const answers = items.map((_,i) => new Set(draft?.items[i].answers));
const revealed = items.map((_,i) => draft?.items[i].revealed ?? false);
const flags = items.map((_,i) => draft?.items[i].flag ?? false);
let idx = draft?.index ?? 0;
let answeredCount = revealed.filter(Boolean).length;
let correctCount = items.filter((it,i) => revealed[i] && isCorrect(it,answers[i])).length;
const minutes = mode === 'test' ? Math.min(1440, Math.max(0, Number(params.get('minutes')) || 0)) : 0;
const deadline = draft?.deadline ?? (minutes ? Date.now() + minutes * 60000 : 0);
const settings = draft?.settings ?? params.toString();
history.replaceState(null, '', 'quiz.html?' + new URLSearchParams({bank:bankId, session}));

// Serialize writes so rapid navigation cannot overwrite a newer answer.
let pending = Promise.resolve(), previous = prior?.session, finished = false;
function persist(result = null) {
  const state = { id:bankId, bookmarks:[...bookmarks], draft:result ? null : {
    session, mode, settings, deadline, index:idx,
    items:items.map((it,i) => ({
      id:it.q.id, revision:it.revision, order:orders[i], answers:[...answers[i]], revealed:revealed[i], flag:flags[i],
    })),
  }};
  pending = pending.catch(() => {}).then(async () => {
    const id = await saveStudy(state, previous, result, study.syncRevision);
    previous = session;
    $('draftError').textContent = '';
    return id;
  });
  pending.catch(err => { $('draftError').textContent = 'Could not save progress. ' + err.message; });
  return pending;
}

function displayKeys(i, keys) {
  return [...keys].map(key => items[i].q.choices[orders[i].indexOf(key)]?.key ?? key).join(', ');
}

function sourceNote(i) {
  const choices = items[i].q.choices;
  if (orders[i].every((key,j) => key === choices[j].key)) return '';
  const labels = orders[i].map((key,j) => choices[j].key + ' = original ' + key);
  return '<div class="help">Shuffled answers · ' + escapeHtml(labels.join(' · ')) + '</div>';
}

const chapterCount = new Set(items.map(i => i.chKey)).size;
bookSub.textContent = `${items.length} question${items.length === 1 ? '' : 's'} · ${chapterCount} chapter${chapterCount === 1 ? '' : 's'}`;

// ---------- rendering ----------

// A resumed quiz may already have answers and flags throughout the bank.
function updateDot(i) {
  const d = dots.children[i];
  const state = revealed[i] ? (isCorrect(items[i], answers[i]) ? 'correct' : 'incorrect') :
    answers[i].size ? 'answered' : 'unanswered';
  d.classList.toggle('flagged', flags[i]);
  d.classList.toggle('answered', !!answers[i].size);
  d.classList.toggle('current', i === idx);
  d.classList.toggle('correct', state === 'correct');
  d.classList.toggle('wrong', state === 'incorrect');
  d.setAttribute('aria-label', 'Question ' + (i+1) + ', ' + state + (flags[i] ? ', flagged' : ''));
  if (i === idx) d.setAttribute('aria-current','step');
  else d.removeAttribute('aria-current');
  d.tabIndex = i === idx ? 0 : -1;
}

function renderDots() {
  if (dots.childElementCount) {
    if (renderedIndex !== idx) updateDot(renderedIndex);
    updateDot(idx);
    return;
  }
  items.forEach((it, i) => {
    const d = document.createElement('button');
    d.className = 'dot';
    d.textContent = String(i + 1);
    d.title = `${it.chTitle} — #${it.q.number}`;
    d.addEventListener('click', () => { idx = i; render(); });
    dots.appendChild(d);
    updateDot(i);
  });
}

// Keep one Tab stop even in a full-book session. Browsing does not change the answer.
dots.addEventListener('keydown', e => {
  if (e.ctrlKey || e.altKey || e.metaKey || !e.target.matches('.dot')) return;
  const i = Number(e.target.textContent) - 1;
  const target = { ArrowLeft:i-1, ArrowRight:i+1, Home:0, End:items.length-1 }[e.key];
  if (!Number.isInteger(target)) return;
  e.preventDefault();
  e.stopPropagation();
  const next = dots.children[target];
  next?.focus();
});
dots.addEventListener('focusin', e => {
  if (!e.target.matches('.dot')) return;
  dots.children[idx].tabIndex = -1;
  e.target.tabIndex = 0;
});
dots.addEventListener('focusout', e => {
  if (!e.target.matches('.dot')) return;
  e.target.tabIndex = -1;
  dots.children[idx].tabIndex = 0;
});

let renderedIndex;
function render() {
  if (finished) return;
  persist();
  const marked = bookmarks.has(items[idx].q.id);
  $('bookmark').textContent = marked ? 'Bookmarked' : 'Bookmark';
  $('bookmark').setAttribute('aria-pressed', marked);
  $('flag').textContent = flags[idx] ? 'Flagged' : 'Flag';
  $('flag').setAttribute('aria-pressed', flags[idx]);
  $('nextFlag').hidden = !flags.some(Boolean);
  $('nextFlag').textContent = 'Next flag (' + flags.filter(Boolean).length + ')';
  const it = items[idx];
  const q = it.q;
  const done = mode === 'practice' ? answeredCount : answers.filter(a=>a.size).length;
  $('completion').textContent = done + ' of ' + items.length + (mode === 'practice' ? ' checked' : ' answered');
  qBar.style.width = (done / items.length * 100) + '%';
  qCount.textContent = `Question ${idx + 1} of ${items.length}`;
  chips.innerHTML = `
    <span class="chip">${escapeHtml(it.chTitle)}</span>
    <span class="chip">Book question ${escapeHtml(q.number)}</span>
    ${q.page ? `<span class="chip">Page ${escapeHtml(q.page)}</span>` : ''}
    ${q.multiAnswer ? '<span class="chip">Select all that apply</span>' : ''}`;
  qText.textContent = q.text;
  if (q.image) { qImg.src = q.image; qImg.style.display = 'block'; }
  else { qImg.style.display = 'none'; qImg.removeAttribute('src'); }

  const focusedChoice = optionsEl.contains(document.activeElement) ? document.activeElement.dataset.key : null;
  optionsEl.innerHTML = '';
  optionsEl.classList.remove('locked');
  feedback.className = 'feedback';
  feedback.innerHTML = '';

  const locked = mode === 'practice' && revealed[idx];

  for (const [pos,key] of orders[idx].entries()) {
    const ch = q.choices.find(c => c.key === key);
    const label = q.choices[pos].key;
    const opt = document.createElement('button');
    opt.className = 'option';
    opt.dataset.key = label;
    opt.innerHTML = `<span class="key">${escapeHtml(label)}</span><span class="choiceText">${escapeHtml(ch.text)}</span>`;
    opt.setAttribute('aria-pressed',answers[idx].has(ch.key));
    if (answers[idx].has(ch.key)) opt.classList.add('selected');
    if (locked) {
      const ck = correctKeys(it);
      if (ck.has(ch.key)) opt.classList.add('correct');
      else if (answers[idx].has(ch.key)) opt.classList.add('wrong');
      opt.disabled = true;
      optionsEl.classList.add('locked');
      if (ck.has(ch.key) || answers[idx].has(ch.key)) {
        const mark = document.createElement('span');
        mark.className = 'answerMark';
        mark.textContent = ck.has(ch.key) ? 'Correct' : 'Incorrect';
        opt.append(mark);
      }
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
  const active = dots.children[idx];
  if (active) dots.scrollTop = active.offsetTop - (dots.clientHeight - active.offsetHeight) / 2;
  updateScoreChip();
  if (renderedIndex !== undefined && renderedIndex !== idx) {
    qCount.focus({preventScroll:true});
    window.scrollTo(0,0);
  } else if (focusedChoice && !locked) {
    [...optionsEl.children].find(el=>el.dataset.key === focusedChoice)?.focus({preventScroll:true});
  }
  renderedIndex = idx;
}

function escapeHtml(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function onChoice(key) {
  if (finished || expired()) return;
  if (mode === 'practice' && revealed[idx]) return;
  const it = items[idx];
  if (it.q.multiAnswer) {
    if (answers[idx].has(key)) answers[idx].delete(key); else answers[idx].add(key);
    render();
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
  nextBtn.focus({preventScroll:true});
  if (feedback.getBoundingClientRect().top > innerHeight - 140) {
    feedback.scrollIntoView({block:'start'});
  }
}

function showFeedback(it) {
  const ok = isCorrect(it, answers[idx]);
  feedback.className = `feedback show ${ok ? 'good' : 'bad'}`;
  const your = displayKeys(idx, answers[idx]) || '(none)';
  feedback.innerHTML = `
    <div class="verdict">${ok ? '✓ Correct!' : `✗ Incorrect — answer: ${escapeHtml(displayKeys(idx, correctKeys(it)))}`}</div>
    <div class="explain-label">Your answer: ${escapeHtml(your)}</div>
    ${sourceNote(idx)}
    ${it.source.notes ? `<div class="explain-label">My notes</div><div class="explain">${escapeHtml(it.source.notes)}</div>` : ''}
    ${it.q.explanation ? `<div class="explain-label">Explanation</div><div class="explain">${escapeHtml(it.q.explanation)}</div>` : ''}`;
  addExplanation(feedback,it.q,answers[idx]);
}

function updateScoreChip() {
  if (mode === 'practice') {
    scoreChip.style.display = 'inline-block';
    scoreChip.textContent = answeredCount ? `${correctCount} / ${answeredCount} correct` : '';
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
    confirmModal.returnValue = '';
    confirmModal.onclose = () => resolve(confirmModal.returnValue === 'finish');
    $('confirmOk').onclick = () => confirmModal.close('finish');
    $('confirmCancel').onclick = () => confirmModal.close();
    confirmModal.showModal();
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

async function finishTest(timedOut = false) {
  if (finished) return;
  const flagged = flags.filter(Boolean).length;
  let skipped = 0;
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    if (isGradable(it) && !answers[i].size) skipped++;
  }
  if (!timedOut && (skipped || flagged) &&
      !(await askConfirm(`${skipped} unanswered · ${flagged} flagged. Finish anyway?`))) return;
  if (finished) return;
  if (timedOut) {
    if (confirmModal.open) confirmModal.close();
    $('viewer').close();
  }
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    if (isGradable(it) && !revealed[i]) {
      revealed[i] = true;
      answeredCount++;
      if (isCorrect(it, answers[i])) correctCount++;
    }
  }
  await showResults(timedOut);
}

function finishPractice() { showResults(); }

async function showResults(timedOut = false) {
  if (finished) return;
  finished = true;
  clearInterval(timer);
  $('leave').hidden = $('clock').hidden = true;
  window.scrollTo(0,0);
  quizArea.hidden = true;
  resultsArea.style.display = 'block';
  const gradeableCount = items.filter(isGradable).length;
  const pct = gradeableCount ? Math.round((correctCount / gradeableCount) * 100) : 0;
  const pctEl = $('resPct');
  pctEl.textContent = `${pct}%`;
  const passed = correctCount * 100 >= gradeableCount * target;
  const perfect = correctCount === gradeableCount;
  const celebrate = perfect || (mode === 'test' && passed);
  scoreChip.style.display = 'none';
  $('resultsTitle').textContent = perfect ? 'Perfect score!' : mode === 'test' ? 'Test complete' : 'Practice complete';
  $('resultMango').src = celebrate ? 'art/celebrate.png' : 'art/reading.png';
  $('resultsTitle').focus({preventScroll:true});
  if (mode === 'test') {
    const required = Math.ceil(gradeableCount * target / 100);
    $('targetResult').className = passed ? 'passed' : 'below';
    $('targetResult').textContent = (passed ? 'Passed' : 'Below target') + ' · Pass mark ' + target + '% (' + required + ' correct required)';
  }
  if (focus) $('retakeBtn').hidden = true;
  $('resFrac').textContent = `${correctCount} correct out of ${gradeableCount} graded question${gradeableCount === 1 ? '' : 's'}`;

  if (timedOut) $('resFrac').textContent += ' · Time expired';
  const rows = chapterBreakdown();
  const table = chapterTable(rows);
  table.id = 'resTable';
  $('chapterScores').replaceChildren(table);
  const attempts = buildAttempts(items, answers, revealed);
  const questions = new Map(items.map(it=>[it.q.id,it]));
  const orderById = new Map(items.map((it,i)=>[it.q.id,orders[i]]));
  $('missList').replaceChildren(answerReview({attempts,perChapter:rows},questions,orderById));

  const status = $('saveStatus');
  status.textContent = 'Saving…';
  try {
    const resultId = await persist({
      session, timedOut, focus, ...(mode === 'test' ? {target,passed} : {}),
      attempts,
      bankId,
      bankName: book.source.fileName || book.source.title || '',
      mode, date: Date.now(),
      total: gradeableCount, correct: correctCount, pct,
      perChapter: rows,
    });
    status.textContent = 'Results saved';
    $('retry').hidden = perfect;
    $('retry').onclick = () => {
      location.href = 'quiz.html?' + new URLSearchParams({bank:bankId, retry:resultId});
    };
  } catch (err) { status.textContent = 'Results could not be saved: ' + err.message; }
}

$('retakeBtn').onclick = async () => {
  await pending;
  location.href = 'quiz.html?' + new URLSearchParams(settings);
};

$('leave').onclick = async () => {
  try {
    await pending;
    if (!finished) location.href = 'index.html';
  } catch { /* keep the visible save error */ }
};
$('flag').onclick = () => { flags[idx] = !flags[idx]; render(); };
$('nextFlag').onclick = () => {
  for (let n = 1; n <= items.length; n++) {
    const target = (idx + n) % items.length;
    if (flags[target]) { idx = target; render(); break; }
  }
};
$('bookmark').onclick = () => {
  const id = items[idx].q.id;
  if (bookmarks.has(id)) bookmarks.delete(id);
  else bookmarks.add(id);
  render();
};

let zoom;
function setZoom(value) {
  zoom = Math.min(4, Math.max(1,value));
  $('largeImage').style.width = zoom * 100 + '%';
}
qImg.onclick = () => {
  if (!items[idx].q.image) return;
  $('largeImage').src = qImg.src;
  setZoom(1);
  $('viewer').showModal();
  $('viewport').scrollTo(0,0);
};
$('zoomIn').onclick = () => setZoom(zoom + 0.5);
$('zoomOut').onclick = () => setZoom(zoom - 0.5);
$('closeImage').onclick = () => $('viewer').close();

document.addEventListener('keydown', e => {
  if (finished || e.ctrlKey || e.altKey || e.metaKey || e.repeat ||
      $('viewer').open || confirmModal.open) return;
  const key = e.key.toUpperCase();
  if (key === 'ENTER' && e.target.matches('button,summary')) return;
  const pos = items[idx].q.choices.findIndex(c => c.key === key);
  if (key === 'B' && e.shiftKey) $('bookmark').click();
  else if (key === 'F' && e.shiftKey) $('flag').click();
  else if (pos >= 0) {
    qCount.focus({preventScroll:true});
    onChoice(orders[idx][pos]);
  }
  else if (key === 'ARROWLEFT') prevBtn.click();
  else if (key === 'ARROWRIGHT' && idx < items.length-1) nextBtn.click();
  else if (key === 'F') $('flag').click();
  else if (key === 'Z' || (['ENTER',' '].includes(key) && e.target === qImg)) qImg.click();
  else if (key === 'ENTER') (checkBtn.style.display === 'none' ? nextBtn : checkBtn).click();
  else return;
  e.preventDefault();
});

function expired() {
  if (!deadline || finished) return false;
  const seconds = Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
  $('clock').textContent = Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2,'0');
  $('clock').classList.toggle('urgent', seconds <= 60);
  if (!seconds) finishTest(true);
  return !seconds;
}

// A cached page may hold a finished or replaced draft.
window.addEventListener('pageshow', e => { if (e.persisted && !finished) location.reload(); });
const timer = deadline ? setInterval(expired, 250) : null;
document.addEventListener('visibilitychange', expired);
loading.style.display = 'none';
quizArea.hidden = false;
$('leave').hidden = false;
if (!expired()) render();
