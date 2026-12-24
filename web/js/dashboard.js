import { focusNames } from './adaptive.js';
import { atRevision } from './questions.js';
import { analyze, percent } from './analytics.js';

function el(tag, text, cls) {
  const node = document.createElement(tag);
  if (text != null) node.textContent = text;
  if (cls) node.className = cls;
  return node;
}
const $ = id => document.getElementById(id);
const date = ms => new Date(ms).toLocaleDateString(undefined,{month:'short',day:'numeric',year:'numeric'});
const mode = r => r.mode === 'test' ? 'Test' : Object.hasOwn(focusNames,r.focus) ? focusNames[r.focus] : 'Practice';
const score = r => percent(r.correct,r.total);

function trend(history) {
  const chart = $('chart');
  chart.replaceChildren();
  const recent = history.slice(0,12).reverse();
  $('chartRange').textContent = recent.length ? 'Last ' + recent.length + (recent.length === 1 ? ' quiz' : ' quizzes') : '';
  if (!recent.length) {
    chart.append(el('p','Complete a quiz to see your scores over time.','empty'));
    return;
  }
  const plot = el('div',null,'plot');
  for (const value of [100,75,50,25,0]) {
    const line = el('span',value + '%','rule');
    line.style.bottom = value + '%';
    plot.append(line);
  }
  const readout = el('div',null,'readout');
  readout.setAttribute('aria-live','polite');
  const points = recent.map((r,i) => ({
    x:recent.length === 1 ? 50 : 100*i/(recent.length-1),
    y:100 - 100*r.correct/(r.total || 1),
  }));
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns,'svg');
  svg.setAttribute('viewBox','0 0 100 100');
  svg.setAttribute('preserveAspectRatio','none');
  svg.setAttribute('aria-hidden','true');
  const path = document.createElementNS(ns,'polyline');
  path.setAttribute('points',points.map(p=>[p.x,p.y].join(',')).join(' '));
  path.setAttribute('vector-effect','non-scaling-stroke');
  svg.append(path);
  plot.append(svg);
  recent.forEach((r,i) => {
    const point = el('button',null,'point');
    const label = date(r.date) + ' · ' + mode(r) + ' · ' + r.correct + '/' + r.total + ' · ' + score(r);
    point.setAttribute('aria-label',label);
    point.style.left = points[i].x + '%';
    point.style.top = points[i].y + '%';
    point.onfocus = point.onmouseenter = point.onclick = () => {
      readout.textContent = label;
      plot.querySelector('.active')?.classList.remove('active');
      point.classList.add('active');
    };
    plot.append(point);
    if (i === recent.length-1) point.onclick();
  });
  const axis = el('div',null,'axis');
  axis.append(el('span',date(recent[0].date)),el('span',recent.length > 1 ? date(recent.at(-1).date) : ''));
  chart.append(plot,axis,readout);
}

function detail(result, questions) {
  const body = el('div',null,'review');
  if (result.mode === 'test' && result.target) {
    body.append(el('p',(result.passed ? 'Passed' : 'Below target') + ' · Pass mark ' + result.target + '%'));
  }
  if (Array.isArray(result.perChapter)) {
    for (const row of result.perChapter) {
      body.append(el('p',row.title + ' · ' + row.correct + ' / ' + row.total));
    }
  }
  if (!result.attempts?.length) {
    body.append(el('p','This older result has no saved answers.'));
    return body;
  }
  const missed = el('button','Show misses only','link');
  missed.setAttribute('aria-pressed','false');
  missed.onclick = () => {
    const on = body.classList.toggle('misses');
    missed.textContent = on ? 'Show all questions' : 'Show misses only';
    missed.setAttribute('aria-pressed',on);
  };
  if (result.correct < result.total) body.append(missed);
  result.attempts.forEach((a,i) => {
    const item = questions.get(a.questionId);
    const q = item && (!a.revision || item.source.revisions?.[a.revision-1])
      ? atRevision(item.source,a.revision) : null;
    const entry = el('article',null,a.correct ? 'right' : 'wrong');
    const state = a.status === 'skipped' ? 'Skipped' : a.status === 'unchecked' ? 'Unchecked' : a.correct ? 'Correct' : 'Incorrect';
    entry.append(el('strong',(i+1) + '. ' + state),el('p',q?.text ?? 'Question ' + a.questionId + ' is unavailable.'));
    const describe = keys => keys.map(k => {
      const choice = q?.choices.find(c=>c.key === k);
      return choice ? k + '. ' + choice.text : k;
    }).join(' · ') || 'None';
    entry.append(el('p','Selected — ' + describe(a.selected)),el('p','Correct — ' + describe(a.expected)));
    if (q?.image) {
      const img = el('img');
      img.src = q.image;
      img.alt = 'Exhibit';
      img.loading = 'lazy';
      entry.append(img);
    }
    if (q?.explanation) entry.append(el('p',q.explanation,'muted'));
    body.append(entry);
  });
  return body;
}

export function renderDashboard(items, results, selectedId, bankName, resolveItems, practice) {
  const report = analyze(items,results.filter(r=>r.bankId === selectedId));
  $('bankTitle').textContent = bankName || 'Study progress';
  $('bankTitle').classList.toggle('long',bankName.length > 24);
  $('overview').hidden = !selectedId;
  $('welcome').hidden = !!selectedId;
  $('settings').hidden = !selectedId;
  $('metrics').replaceChildren();
  for (const [label,value,note] of [
    ['Overall score',percent(report.correct,report.total),report.history.length + (report.history.length === 1 ? ' quiz' : ' quizzes')],
    ['Coverage',percent(report.seen,report.size),report.seen + ' of ' + report.size + ' questions'],
    ['First try',percent(report.firstCorrect,report.seen),report.seen ? report.firstCorrect + ' of ' + report.seen + ' correct' : 'No first attempts'],
    ['Accuracy',percent(report.right,report.answers),report.answers ? report.right + ' of ' + report.answers + ' answers' : 'No answers yet'],
  ]) {
    const metric = el('div');
    metric.append(el('dt',label),el('dd',value),el('small',note));
    $('metrics').append(metric);
  }
  $('seen').textContent = report.seen + ' / ' + report.size;
  $('seenFill').style.width = percent(report.seen,report.size || 1);
  $('accuracy').textContent = report.answers ? percent(report.right,report.answers) : 'No answers yet';
  trend(report.history);
  const rows = $('mastery');
  rows.replaceChildren();
  for (const c of report.chapters) {
    const row = el('div',null,'chapterRow');
    const bar = el('div',null,'meter');
    const fill = el('div');
    fill.style.width = percent(c.correct,c.seen || 1);
    bar.append(fill);
    const action = el('button','Practice','link');
    action.setAttribute('aria-label','Practice ' + c.title);
    action.onclick = () => practice(c.key);
    row.append(el('span',c.title),el('span',c.seen + ' / ' + c.total,'muted'),bar,el('strong',percent(c.correct,c.seen)),action);
    rows.append(row);
  }

  const filter = $('historyBank');
  filter.options[0].textContent = selectedId ? 'Selected bank' : 'All banks';
  filter.hidden = !selectedId;
  const showHistory = () => {
    const list = $('resultsList');
    list.replaceChildren();
    const all = !selectedId || filter.value === 'all';
    const entries = all ? [...results].sort((a,b)=>b.date-a.date || b.id-a.id) : report.history;
    const visible = entries.filter(r => !$('historyMode').value || r.mode === $('historyMode').value);
    $('historyCount').textContent = String(visible.length);
    if (!visible.length) list.append(el('p','No completed quizzes for this selection.','muted'));
    let offset = 0;
    const more = el('button','Show more quizzes','btn');
    more.onclick = () => {
      more.remove();
      for (const r of visible.slice(offset,offset+10)) {
        const row = el('details',null,'result');
        const summary = el('summary');
        const name = el('span',mode(r) + (r.timedOut ? ' · Time expired' : ''));
        name.append(el('small',new Date(r.date).toLocaleString()));
        if (all) name.append(el('small',r.bankName || 'Question bank'));
        summary.append(name,el('span',r.correct + ' / ' + r.total,'muted'),el('strong',score(r)));
        row.append(summary);
        row.ontoggle = () => {
          if (!row.open || row.children.length > 1) return;
          const source = resolveItems(r.bankId);
          const questions = new Map(source.map(it=>[it.q.id,it]));
          if (r.attempts?.some(a=>!a.correct && questions.get(a.questionId)?.playable)) {
            const retry = el('button','Retry misses','btn');
            retry.onclick = () => { location.href = 'quiz.html?' + new URLSearchParams({bank:r.bankId,retry:r.id}); };
            row.append(retry);
          }
          row.append(detail(r,questions));
        };
        list.append(row);
      }
      offset += 10;
      if (offset < visible.length) list.append(more);
    };
    more.onclick();
  };
  filter.onchange = $('historyMode').onchange = showHistory;
  showHistory();
}
