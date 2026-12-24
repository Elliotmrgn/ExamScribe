import { validProfile } from './adaptive.js';
import { atRevision } from './questions.js';

// IDs are scoped to a bank. Repeated printed numbers occur in real PDFs.
export function assignQuestionIds(book) {
  const used = new Set();
  for (const chapter of book.chapters) {
    for (const q of chapter.questions) {
      const base = [chapter.number, q.number].join('/');
      let id = q.id ?? base;
      for (let n = 2; used.has(id); n++) id = base + '/' + n;
      q.id = id;
      used.add(id);
    }
  }
}

function requireValid(ok) {
  if (!ok) throw new Error('Invalid or unsupported ExamScribe backup.');
}

const nonempty = value => typeof value === 'string' && value.length > 0;
const count = value => Number.isSafeInteger(value) && value >= 0;

export function validateBook(book) {
  requireValid(book?.source && typeof book.source === 'object' &&
    (book.version ?? 1) === 1 && Array.isArray(book.chapters) && book.chapters.length);
  requireValid(book.editToken == null || nonempty(book.editToken));
  const ids = new Set();
  const chapters = new Set(book.chapters.map(c => String(c.number)));
  let total = 0, answered = 0;
  for (const chapter of book.chapters) {
    requireValid(chapter?.number != null && Array.isArray(chapter.questions));
    for (const q of chapter.questions) {
      requireValid(q?.number != null && typeof q.text === 'string' &&
        Array.isArray(q.choices) && q.choices.every(c => nonempty(c?.key) && typeof c.text === 'string') &&
        (q.answer == null || typeof q.answer === 'string') &&
        (!q.image || /^data:image\/(jpeg|png);base64,/.test(q.image)));
      requireValid((q.notes == null || typeof q.notes === 'string') &&
        (q.reviewed == null || typeof q.reviewed === 'boolean') &&
        (q.excluded == null || typeof q.excluded === 'boolean') &&
        (q.collections == null || (Array.isArray(q.collections) && q.collections.every(nonempty))));
      const revisions = q.revisions ?? [];
      requireValid(Array.isArray(revisions) && count(q.active ?? 0) && (q.active ?? 0) <= revisions.length);
      for (const edit of revisions) {
        requireValid(nonempty(edit?.text) && Array.isArray(edit.choices) && edit.choices.length >= 2 &&
          edit.choices.every(c => nonempty(c?.key) && nonempty(c.text)) &&
          new Set(edit.choices.map(c => c.key)).size === edit.choices.length &&
          nonempty(edit.answer) && edit.answer.split(',').every(k => edit.choices.some(c => c.key === k.trim())) &&
          typeof edit.explanation === 'string' && typeof edit.multiAnswer === 'boolean' &&
          chapters.has(String(edit.chapterKey)) &&
          (edit.image == null || /^data:image\/(jpeg|png);base64,/.test(edit.image)) &&
          Object.keys(edit).every(k => ['text','choices','answer','multiAnswer','explanation','chapterKey','image'].includes(k)));
      }
      if (q.id != null) {
        requireValid(nonempty(q.id) && !ids.has(q.id));
        ids.add(q.id);
      }
      total++;
      if (q.answer) answered++;
    }
  }
  requireValid(total && book.stats?.questions === total &&
    book.stats.chapters === book.chapters.length && book.stats.answered === answered);
}

export function validateSnapshot(data) {
  requireValid(data?.format === 'ExamScribe' && [1, 2].includes(data.version) &&
    Array.isArray(data.banks) && Array.isArray(data.results));
  const banks = new Map(), results = new Set();
  for (const bank of data.banks) {
    requireValid(nonempty(bank?.id) && !banks.has(bank.id) && count(bank.savedAt));
    banks.set(bank.id, bank.book);
    validateBook(bank.book);
    assignQuestionIds(bank.book);
  }
  if (data.version === 1) data.study = [];
  requireValid(Array.isArray(data.study));
  const seen = new Set();
  for (const row of data.study) {
    requireValid(banks.has(row?.id) && !seen.has(row.id) &&
      Array.isArray(row.bookmarks) && row.bookmarks.every(nonempty));
    seen.add(row.id);
    requireValid(row.profiles === undefined || (Array.isArray(row.profiles) && row.profiles.every(validProfile)));
    const d = row.draft;
    if (d === null) continue;
    const questions = new Map(banks.get(row.id).chapters.flatMap(c => c.questions.map(q => [q.id,q])));
    requireValid(nonempty(d?.settings) && new URLSearchParams(d.settings).get('bank') === row.id);
    requireValid(nonempty(d?.session) && ['practice','test'].includes(d.mode) &&
      count(d.deadline) && count(d.index) && Array.isArray(d.items) && d.index < d.items.length &&
      d.items.every(i => nonempty(i?.id) && Array.isArray(i.order) && i.order.every(nonempty) &&
        Array.isArray(i.answers) && i.answers.every(nonempty) &&
        typeof i.flag === 'boolean' && typeof i.revealed === 'boolean'));
    requireValid(new Set(d.items.map(i => i.id)).size === d.items.length);
    for (const item of d.items) {
      requireValid(count(item.revision ?? 0));
      const q = atRevision(questions.get(item.id),item.revision);
      requireValid(q?.answer && q.choices.length && item.order.length === q.choices.length &&
        q.choices.every(c => item.order.includes(c.key)) &&
        item.answers.every(key => item.order.includes(key)) &&
        (d.mode === 'practice' || !item.revealed));
    }
  }
  // Old summaries have no attempts. History can outlive a deleted bank.
  for (const r of data.results) {
    requireValid(count(r?.id) && !results.has(r.id) && nonempty(r.bankId) &&
      ['practice','test'].includes(r.mode) && count(r.date) && count(r.total) &&
      count(r.correct) && r.correct <= r.total && Number.isFinite(r.pct));
    results.add(r.id);
    if (r.attempts !== undefined) {
      requireValid(Array.isArray(r.attempts) && r.attempts.length === r.total &&
        r.attempts.every(a => nonempty(a?.questionId) && count(a.revision ?? 0) && typeof a.correct === 'boolean' &&
          Array.isArray(a.selected) && a.selected.every(nonempty) &&
          Array.isArray(a.expected) && a.expected.every(nonempty) &&
          ['answered','skipped','unchecked'].includes(a.status)));
    }
  }
}
