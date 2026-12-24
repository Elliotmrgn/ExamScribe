export const focusNames = {
  smart: 'Smart practice', due: 'Due for review', weak: 'Weak chapters', unseen: 'Unseen questions',
};

const day = 86400000;
const intervals = [10 * 60000, day, 3 * day, 7 * day, 14 * day, 30 * day];

// Rebuild from completed answers. Only the active revision informs future study.
export function studyPlan(items, results) {
  const questions = new Map(items.map(it => [it.q.id,it]));
  const states = new Map();
  const chapters = new Map();
  for (const result of [...results].sort((a,b)=>a.date-b.date || a.id-b.id)) {
    for (const a of result.attempts ?? []) {
      const it = questions.get(a.questionId);
      if (!it || a.status !== 'answered' || (a.revision ?? 0) !== (it.revision ?? 0)) continue;
      const previous = states.get(a.questionId);
      // Repeating a correct answer before it is due cannot advance the interval.
      if (previous?.streak && a.correct && result.date < previous.due) continue;
      const streak = a.correct ? Math.min((previous?.streak ?? 0)+1,intervals.length-1) : 0;
      states.set(a.questionId,{streak,due:result.date + intervals[streak]});
    }
  }
  for (const [id,state] of states) {
    const it = questions.get(id);
    if (!chapters.has(it.chKey)) chapters.set(it.chKey,{key:it.chKey,title:it.chTitle,seen:0,right:0});
    const chapter = chapters.get(it.chKey);
    chapter.seen++;
    if (state.streak) chapter.right++;
  }
  for (const chapter of chapters.values()) chapter.score = chapter.right/chapter.seen;
  return {states,chapters};
}

export function focusPool(items,plan,focus,now = Date.now()) {
  if (!Object.hasOwn(focusNames,focus)) return items;
  const ranked = [];
  for (const it of items) {
    const state = plan.states.get(it.q.id);
    const due = state && state.due <= now;
    const score = plan.chapters.get(it.chKey)?.score ?? 1;
    if (focus === 'due' && !due) continue;
    if (focus === 'unseen' && state) continue;
    if (focus === 'weak' && score >= 0.8) continue;
    // Prioritize overdue misses, then due successes, new material and recent work.
    const tier = due ? (state.streak ? 1 : 0) : !state ? 2 : !state.streak ? 3 : 4;
    ranked.push({it,tier,score,time:state?.due ?? 0});
  }
  ranked.sort((a,b)=>a.tier-b.tier || a.score-b.score || a.time-b.time);
  return ranked.map(row=>row.it);
}

export function recommendation(items,plan,now = Date.now()) {
  const due = focusPool(items,plan,'due',now).length;
  const unseen = items.length-plan.states.size;
  const weak = [...plan.chapters.values()].filter(c=>c.score<0.8).sort((a,b)=>a.score-b.score);
  const next = [...plan.states.values()].reduce((n,s)=>Math.min(n,s.due),Infinity);
  const summary = [due + ' due',unseen + ' unseen',weak.length + ' weak ' + (weak.length===1?'chapter':'chapters')];
  if (!due && Number.isFinite(next)) summary.push('Next review ' + new Date(next).toLocaleString(undefined,{
    month:'short',day:'numeric',hour:'numeric',minute:'2-digit',
  }));
  const context = summary.join(' · ');
  if (due) return {focus:'due',context,title:'Catch up on scheduled reviews'};
  if (weak.length) return {focus:'weak',context,title:'Work on ' + weak[0].title,chapter:weak[0]};
  if (unseen) return {focus:'unseen',context,title:plan.states.size ? 'Continue with unseen questions' : 'Start with a first practice set'};
  return {focus:'smart',context,title:'All caught up. Try a mixed practice set.'};
}

// At each slot, choose the chapter furthest below its weighted share. Exhausted
// chapters leave the pool so their remaining slots flow to those with capacity.
export function weightedPool(items,count,weights) {
  const groups = new Map();
  // Resolve ties in the same order in preview and in shuffled tests.
  for (const [key,weight] of weights) {
    if (weight > 0) groups.set(key,{weight,list:[],used:0,credit:0});
  }
  for (const it of items) {
    const key = String(it.chKey);
    groups.get(key)?.list.push(it);
  }
  for (const [key,group] of groups) if (!group.list.length) groups.delete(key);
  const pool = [];
  while (pool.length<count && groups.size) {
    let total = 0, best;
    for (const group of groups.values()) {
      total += group.weight;
      group.credit += group.weight;
      if (!best || group.credit > best.credit) best = group;
    }
    best.credit -= total;
    pool.push(best.list[best.used++]);
    if (best.used === best.list.length) groups.delete(String(best.list[0].chKey));
  }
  return pool;
}

export function validProfile(p) {
  const inRange = (n,min,max)=>Number.isInteger(n) && n>=min && n<=max;
  return typeof p?.name === 'string' && p.name.trim().length>0 && p.name.length<=60 &&
    inRange(p.count,1,1000000) && inRange(p.minutes,0,1440) && inRange(p.target,1,100) &&
    ['shuffle','balance','mix','weighted'].every(k=>typeof p[k]==='boolean') &&
    Array.isArray(p.chapters) && p.chapters.length>0 && p.chapters.every(pair=>
      Array.isArray(pair) && typeof pair[0]==='string' && inRange(pair[1],1,100));
}
