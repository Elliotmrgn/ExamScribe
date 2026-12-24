import assert from 'node:assert/strict';
import { studyPlan,focusPool,recommendation,weightedPool } from '../web/js/adaptive.js';

const items = Array.from({length:12},(_,i)=>({q:{id:String(i)},chKey:i%2,chTitle:'Unit '+i%2}));
const day = 86400000, minute = 60000;
function result(date,correct,status='answered',id='0') {
  return {date,attempts:[{questionId:id,correct,status}]};
}
const r = [result(0,false),result(1,true,'skipped'),result(2,true,'unchecked'),{date:3}];
let plan = studyPlan(items,r);
assert.equal(focusPool(items,plan,'due',9*minute).length,0);
assert.equal(focusPool(items,plan,'due',10*minute).length,1);
assert.equal(recommendation(items,plan,10*minute).focus,'due');
assert.equal(focusPool(items,plan,'weak').length,6);
assert.equal(focusPool(items,plan,'unseen').length,11);
assert.equal(focusPool(items,plan,'smart',10*minute)[0].q.id,'0');
let date = 10*minute;
for (const interval of [1,3,7,14,30,30]) {
  r.push(result(date,true),result(date+100,true));
  date += interval*day;
  plan = studyPlan(items,[...r].reverse());
  assert.equal(plan.states.get('0').due,date);
}
r.push(result(date,false));
assert.equal(studyPlan(items,r).states.get('0').due,date+10*minute);
assert.equal(studyPlan([{...items[0],revision:1}],r).states.size,0);
const weights = new Map([['0',3],['1',1]]);
assert.equal(weightedPool(items,8,weights).filter(i=>i.chKey===0).length,6);
assert.equal(new Set(weightedPool(items,30,weights)).size,12);
assert.equal(weightedPool(items,10,weights).length,10);
assert.deepEqual(weightedPool(items,3,weights).map(i=>i.chKey),
  weightedPool([...items].reverse(),3,weights).map(i=>i.chKey));
assert.equal(weightedPool(items.slice(0,1),20,weights).length,1);
console.log('Spacing, priority, weak areas, revision resets and weighted allocation passed');
