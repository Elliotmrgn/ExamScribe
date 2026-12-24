import assert from 'node:assert/strict';
import { analyze, percent } from '../web/js/analytics.js';

const items = ['a','b','c'].map((id,i) => ({q:{id}, chKey:i===2?2:1}));
const answer = (questionId,correct,status='answered') => ({questionId,correct,status});
const rows = [
  {id:1,date:1,total:2,correct:0,attempts:[answer('a',false),answer('b',false,'skipped')]},
  {id:2,date:2,total:2,correct:2,attempts:[answer('a',true),answer('b',true)]},
  {id:3,date:3,total:2,correct:0,attempts:[answer('a',false,'unchecked'),answer('gone',false)]},
  {id:4,date:0,total:4,correct:3},
];
const report = analyze(items,rows);
assert.equal(report.seen,2);
assert.equal(report.firstCorrect,1);
assert.equal(report.chapters[0].correct,2);
assert.equal(report.chapters[1].seen,0);
assert.equal(report.history[0].id,3);
assert.equal(percent(report.correct,report.total),'50%');
assert.equal(percent(report.right,report.answers),'67%');
assert.equal(percent(0,0),'—');
assert.equal(analyze(items,[]).seen,0);
console.log('Coverage, first answers, repeated answers, omissions and legacy scores passed');
