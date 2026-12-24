import { atRevision } from './questions.js';
import { percent } from './analytics.js';

function el(tag, text, cls) {
  const node = document.createElement(tag);
  if (text != null) node.textContent = text;
  if (cls) node.className = cls;
  return node;
}

export function chapterTable(rows) {
  const table = el('table',null,'breakdown');
  table.createCaption().textContent = 'Chapter scores';
  const head = table.createTHead().insertRow();
  for (const title of ['Chapter','Correct','Score']) head.append(el('th',title));
  const body = table.createTBody();
  for (const row of rows) {
    if (!row) continue;
    const tr = body.insertRow();
    const title = el('th',row.title);
    title.scope = 'row';
    const cell = el('td');
    const bar = el('span',null,'mini-bar');
    const fill = el('span');
    const score = percent(row.correct,row.total);
    fill.style.width = row.total ? score : '0%';
    bar.append(fill);
    cell.append(bar,score);
    tr.append(title,el('td',row.correct + ' / ' + row.total),cell);
  }
  return table;
}

// Attempts store source keys. Only the live session also knows the shuffled order.
export function answerReview(result, questions, orders) {
  const body = el('div',null,'review');
  if (!result.attempts?.length) {
    body.append(el('p','This older result has no saved answers.'));
    return body;
  }
  const misses = result.attempts.filter(a=>!a.correct).length;
  const tools = el('div',null,'reviewTools');
  tools.append(el('h3','Answer review'));
  const toggle = el('button',null,'link');
  function filter(onlyMisses) {
    body.classList.toggle('misses',onlyMisses);
    toggle.textContent = onlyMisses ? 'Show all questions' : 'Show misses only';
    toggle.setAttribute('aria-pressed',onlyMisses);
  }
  if (misses) {
    filter(!!orders);
    toggle.onclick = () => filter(!body.classList.contains('misses'));
    tools.append(toggle);
  }
  body.append(tools);
  if (!orders) body.append(el('p','Answer letters follow the original book order.','reviewNote'));
  result.attempts.forEach((a,i) => {
    const item = questions.get(a.questionId);
    const q = item && (!a.revision || item.source.revisions?.[a.revision-1])
      ? atRevision(item.source,a.revision) : null;
    const entry = el('article',null,a.correct ? 'right' : 'wrong');
    const state = a.status === 'skipped' ? 'Skipped' : a.status === 'unchecked' ? 'Unchecked' : a.correct ? 'Correct' : 'Incorrect';
    const chapter = result.perChapter?.find?.(row=>row && String(row.key) === String(a.chapter));
    entry.append(el('strong','Question ' + (i+1) + ' · ' + state));
    if (chapter?.title) entry.append(el('span',chapter.title,'reviewChapter'));
    entry.append(el('p',q?.text ?? 'Question ' + a.questionId + ' is unavailable.','reviewPrompt'));
    if (q?.image) {
      const img = el('img');
      img.src = q.image;
      img.alt = 'Exhibit';
      img.loading = 'lazy';
      entry.append(img);
    }
    const order = orders?.get(a.questionId);
    const describe = keys => keys.map(k => {
      const choice = q?.choices.find(c=>c.key === k);
      const label = order ? q?.choices[order.indexOf(k)]?.key : k;
      return choice ? (label ?? k) + '. ' + choice.text : k;
    }).join(' · ') || 'None';
    const answers = el('dl');
    answers.append(el('dt','Your answer'),el('dd',describe(a.selected)));
    if (!a.correct) answers.append(el('dt','Correct answer'),el('dd',describe(a.expected),'answerKey'));
    entry.append(answers);
    if (order && q && order.some((key,j)=>key !== q.choices[j]?.key)) {
      entry.append(el('p','Book labels: ' + order.map((key,j)=>q.choices[j].key + ' = ' + key).join(' · '),'reviewNote'));
    }
    if (q?.explanation) {
      const note = el('div',null,'reviewExplanation');
      note.append(el('b','Explanation'),el('p',q.explanation));
      entry.append(note);
    }
    body.append(entry);
  });
  return body;
}
