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
  const ids = new Set();
  let total = 0, answered = 0;
  for (const chapter of book.chapters) {
    requireValid(chapter?.number != null && Array.isArray(chapter.questions));
    for (const q of chapter.questions) {
      requireValid(q?.number != null && typeof q.text === 'string' &&
        Array.isArray(q.choices) && q.choices.every(c => nonempty(c?.key) && typeof c.text === 'string') &&
        (q.answer == null || typeof q.answer === 'string') &&
        (!q.image || /^data:image\/(jpeg|png);base64,/.test(q.image)));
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
  requireValid(data?.format === 'ExamScribe' && data.version === 1 &&
    Array.isArray(data.banks) && Array.isArray(data.results));
  const banks = new Set(), results = new Set();
  for (const bank of data.banks) {
    requireValid(nonempty(bank?.id) && !banks.has(bank.id) && count(bank.savedAt));
    banks.add(bank.id);
    validateBook(bank.book);
    assignQuestionIds(bank.book);
  }
  // Old summaries have no attempts. History can outlive a deleted bank.
  for (const r of data.results) {
    requireValid(count(r?.id) && !results.has(r.id) && nonempty(r.bankId) &&
      ['practice','test'].includes(r.mode) && count(r.date) && count(r.total) &&
      count(r.correct) && r.correct <= r.total && Number.isFinite(r.pct));
    results.add(r.id);
    if (r.attempts !== undefined) {
      requireValid(Array.isArray(r.attempts) && r.attempts.length === r.total &&
        r.attempts.every(a => nonempty(a?.questionId) && typeof a.correct === 'boolean' &&
          Array.isArray(a.selected) && a.selected.every(nonempty) &&
          Array.isArray(a.expected) && a.expected.every(nonempty) &&
          ['answered','skipped','unchecked'].includes(a.status)));
    }
  }
}
