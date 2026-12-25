import { currentBankKey, getBank, getStudy, listResults, updateBank } from './store.js';
import { bankItems, collectionNames } from './questions.js';
import { isGradable } from './grading.js';

const $ = id => document.getElementById(id);
const params = new URLSearchParams(location.search);
const id = params.get('bank');
let book, items, active, dirty = false, saving = false;
const attempts = new Map(), bookmarks = new Set();
const playable = it => !it.source.excluded && isGradable(it);
const review = it => !it.source.excluded && it.issues.length;
const fields = ['search','chapter','filter','group'];
let previousFilters;

function node(tag,text,cls) {
  const el = document.createElement(tag);
  if (text != null) el.textContent = text;
  if (cls) el.className = cls;
  return el;
}

async function init() {
  if (!id || !(book = await getBank(id))) throw Error('Bank unavailable. Choose a bank on the dashboard.');
  localStorage.setItem(currentBankKey,id);
  $('title').textContent = (book.source.fileName || book.source.title || 'Manage questions').replace(/\.pdf$/i,'');
  const study = await getStudy(id);
  for (const key of study.bookmarks) bookmarks.add(key);
  const history = await listResults(id);
  history.sort((a,b)=>b.date-a.date || b.id-a.id);
  for (const result of history) {
    for (const a of result.attempts ?? []) {
      if (a.status !== 'answered') continue;
      if (!attempts.has(a.questionId)) attempts.set(a.questionId,[]);
      attempts.get(a.questionId).push(a);
    }
  }
  for (const c of book.chapters) {
    for (const target of ['chapter','move']) $(target).add(new Option(c.title,c.number));
  }
  if (params.has('review')) $('filter').value = 'review';
  $('layout').hidden = false;
  refresh();
}

function refresh(keepId) {
  items = bankItems(book);
  const names = collectionNames(items);
  const selected = $('group').value;
  $('group').replaceChildren(new Option('All collections',''),...names.map(n=>new Option(n,n)));
  if (names.includes(selected)) $('group').value = selected;
  $('groupLabel').hidden = !names.length;
  $('subtitle').textContent = items.filter(playable).length + ' playable · ' +
    items.filter(review).length + ' to review · ' + items.filter(i=>i.source.excluded).length + ' excluded';
  list(keepId);
}

function matches(it) {
  const {q,source} = it;
  if ($('chapter').value && String(it.chKey) !== $('chapter').value) return false;
  if ($('group').value && !source.collections?.includes($('group').value)) return false;
  const term = $('search').value.trim().toLowerCase();
  if (/^#\d+$/.test(term)) {
    if (String(q.number) !== term.slice(1)) return false;
  } else if (term && ![q.text,q.explanation,source.notes,...q.choices.map(c=>c.text)].join(' ').toLowerCase().includes(term)) return false;
  const last = attempts.get(q.id)?.[0];
  switch ($('filter').value) {
    case 'review': return review(it);
    case 'missing': return !source.excluded && !q.answer;
    case 'excluded': return source.excluded;
    case 'notes': return !!source.notes;
    case 'edited': return !!it.revision;
    case 'bookmarks': return bookmarks.has(q.id) && playable(it);
    case 'unseen': return !last && playable(it);
    case 'correct': return last?.correct && playable(it);
    case 'incorrect': return last && !last.correct && playable(it);
    default: return playable(it);
  }
}

function list(keepId) {
  previousFilters = fields.map(key=>$(key).value);
  const shown = items.filter(matches);
  $('count').textContent = shown.length + (shown.length === 1 ? ' question' : ' questions');
  const rows = $('rows');
  rows.replaceChildren();
  const current = shown.find(it=>it.q.id === keepId) || shown[0];
  for (const it of shown) {
    const button = node('button');
    button.dataset.id = it.q.id;
    const label = it.chTitle + ' · #' + it.q.number;
    button.append(node('small',label),node('span',it.q.text || 'Missing prompt'));
    button.onclick = () => {
      if (!mayLeave()) return;
      $('message').textContent = '';
      openItem(it);
      if (matchMedia('(max-width:760px)').matches) $('reader').scrollIntoView();
    };
    rows.append(button);
  }
  openItem(current);
  if (!keepId) rows.scrollTop = 0;
}

function openItem(it) {
  active = it;
  dirty = false;
  $('error').textContent = '';
  $('empty').hidden = !!it;
  $('question').hidden = !it;
  $('editor').hidden = true;
  $('preview').hidden = false;
  $('edit').hidden = false;
  if (!it) return;
  const {q,source} = it;
  for (const btn of $('rows').children) btn.setAttribute('aria-current',btn.dataset.id === q.id);
  $('heading').textContent = 'Question ' + q.number;
  $('location').textContent = [it.chTitle,q.page && 'Page '+q.page,it.revision && 'Corrected'].filter(Boolean).join(' · ');
  $('reviewedRow').hidden = !it.advisories.length;
  $('reviewed').checked = !!source.reviewed;
  $('issues').hidden = !it.issues.length;
  $('issues').textContent = it.issues.join(' · ');
  $('prompt').textContent = q.text;
  $('answers').replaceChildren();
  for (const c of q.choices) {
    const row = node('p',c.key + '. ' + c.text);
    if (answerKeys(q).includes(c.key)) row.append(node('strong','Correct'));
    $('answers').append(row);
  }
  $('explanation').textContent = q.explanation || 'No explanation available.';
  $('exhibit').hidden = !q.image;
  if (q.image) $('exhibit').src = q.image;
  else $('exhibit').removeAttribute('src');
  const history = attempts.get(q.id) ?? [];
  $('attempts').textContent = !history.length ? 'No submitted answers yet.' :
    history.filter(a=>a.correct).length + ' correct out of ' + history.length +
    ' attempts. Last answer ' + (history[0].correct ? 'correct.' : 'incorrect.');
  $('notes').value = source.notes || '';
  $('exclude').checked = !!source.excluded;
  $('newGroup').value = '';
  $('membership').replaceChildren();
  for (const name of collectionNames(items)) {
    const label = node('label',null,'check');
    const box = node('input');
    box.type = 'checkbox';
    box.checked = !!source.collections?.includes(name);
    box.value = name;
    label.append(box,name);
    $('membership').append(label);
  }
  $('reset').hidden = !it.revision;
}

const answerKeys = q => (q.answer || '').split(',').map(k=>k.trim());
const letter = n => String.fromCharCode(65+n);

function addChoice(text = '',correct = false) {
  const row = node('div',null,'choice');
  const label = node('label');
  const check = node('input');
  check.type = 'checkbox';
  check.checked = correct;
  label.append(check,node('span'));
  const input = node('textarea');
  input.rows = 2;
  input.value = text;
  const remove = node('button','Remove','link');
  remove.type = 'button';
  remove.onclick = () => { row.remove(); dirty = true; relabel(); };
  row.append(label,input,remove);
  $('choices').append(row);
  relabel();
}

function relabel() {
  const rows = [...$('choices').children];
  rows.forEach((row,i)=>{
    row.querySelector('span').textContent = letter(i);
    row.querySelector('textarea').setAttribute('aria-label','Choice ' + letter(i));
    row.querySelector('button').disabled = rows.length <= 2;
  });
  $('add').disabled = rows.length >= 26;
}

$('add').onclick = () => { addChoice(); dirty = true; };
$('edit').onclick = () => {
  const {q,chKey} = active;
  $('move').value = chKey;
  $('text').value = q.text;
  $('explain').value = q.explanation || '';
  $('image').value = '';
  $('removeImage').checked = false;
  $('choices').replaceChildren();
  for (const c of q.choices) addChoice(c.text,answerKeys(q).includes(c.key));
  while ($('choices').childElementCount < 2) addChoice();
  $('editor').hidden = false;
  $('preview').hidden = $('edit').hidden = true;
  $('text').focus();
};

async function correction() {
  const text = $('text').value.trim();
  const keys = [];
  const choices = [...$('choices').children].map((row,i)=>{
    if (row.querySelector('input').checked) keys.push(letter(i));
    return {key:letter(i),text:row.querySelector('textarea').value.trim()};
  });
  if (!text || choices.some(c=>!c.text)) throw Error('Fill in the question and every choice.');
  if (!keys.length) throw Error('Select at least one correct answer.');
  const edit = {text,choices,answer:keys.join(', '),multiAnswer:keys.length > 1,
    chapterKey:$('move').value,explanation:$('explain').value.trim()};
  const file = $('image').files[0];
  if ($('removeImage').checked) edit.image = null;
  else if (file) {
    if (!['image/png','image/jpeg'].includes(file.type)) throw Error('Choose a PNG or JPEG exhibit.');
    edit.image = await new Promise((resolve,reject)=>{
      const reader = new FileReader();
      reader.onerror = () => reject(reader.error);
      reader.onload = () => resolve(reader.result);
      reader.readAsDataURL(file);
    });
    const img = new Image();
    img.src = edit.image;
    await img.decode();
  } else if (active.q.image !== active.source.image) edit.image = active.q.image;
  return edit;
}

async function save(reset = false) {
  if (saving) return;
  saving = true;
  $('layout').inert = true;
  $('message').textContent = $('error').textContent = '';
  try {
    const next = structuredClone(book);
    const source = next.chapters.flatMap(c=>c.questions).find(q=>q.id === active.q.id);
    if (reset) source.active = 0;
    else {
      if (!$('editor').hidden) {
        const edit = await correction();
        source.revisions ??= [];
        source.active = source.revisions.push(edit);
      }
      source.notes = $('notes').value.trim();
      source.reviewed = $('reviewed').checked;
      source.excluded = $('exclude').checked;
      const names = new Set([...$('membership').querySelectorAll(':checked')].map(el=>el.value));
      const name = $('newGroup').value.trim();
      if (name) names.add(name);
      source.collections = [...names];
    }
    await updateBank(id,next);
    book = next;
    refresh(source.id);
    if ($('reader').getBoundingClientRect().top < 0) $('reader').scrollIntoView();
    $('message').textContent = reset ? 'Original question restored.' : 'Saved question ' + source.number + '.';
  } catch (err) {
    $('error').textContent = err.message;
    $('error').scrollIntoView({block:'nearest'});
  } finally {
    saving = false;
    $('layout').inert = false;
  }
}

function mayLeave() {
  return !saving && (!dirty || confirm('Discard unsaved changes?'));
}
$('question').oninput = () => {
  dirty = true;
  $('message').textContent = $('error').textContent = '';
};
$('image').onchange = () => { if ($('image').files.length) $('removeImage').checked = false; };
$('removeImage').onchange = () => { if ($('removeImage').checked) $('image').value = ''; };
$('question').onsubmit = e => { e.preventDefault(); save(); };
$('reset').onclick = () => {
  if (confirm('Restore the extracted question and discard unsaved changes? Saved notes, collections and exclusion settings stay in place.')) save(true);
};
$('cancel').onclick = () => { openItem(active); };
for (const key of fields) $(key).oninput = () => {
  if (mayLeave()) list();
  else fields.forEach((k,i)=>$(k).value = previousFilters[i]);
};
$('clear').onclick = () => {
  if (!mayLeave()) return;
  fields.forEach(key=>$(key).value = key === 'filter' ? 'playable' : '');
  list();
};
window.onbeforeunload = e => {
  if (dirty || saving) { e.preventDefault(); e.returnValue = true; }
};
init().catch(err => { $('subtitle').textContent = err.message; });
