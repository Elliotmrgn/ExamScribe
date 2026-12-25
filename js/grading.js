import { bankItems } from './questions.js';

export function correctKeys(it) {
  return new Set(String(it.q.answer).split(',').map(s => s.trim()).filter(Boolean));
}

export function isCorrect(it, chosen) {
  const ck = correctKeys(it);
  if (chosen.size !== ck.size) return false;
  for (const k of ck) if (!chosen.has(k)) return false;
  return true;
}

// gradable = has an answer letter AND choices; explanation-only cards are excluded from grading
export function isGradable(it) { return !!it.q.answer && it.q.choices && it.q.choices.length > 0; }

// Keep the complete source book for export. Only playable items reach the UI.
export function quizItems(book) {
  return bankItems(book).filter(it => !it.source.excluded && isGradable(it));
}

export function quizSummary(book) {
  const items = quizItems(book);
  return { questions: items.length, chapters: new Set(items.map(it => it.chKey)).size };
}

// Preserve the same denominator and reveal rules used by the results screen.
export function buildAttempts(items, answers, revealed) {
  const attempts = [];
  items.forEach((item, i) => {
    if (!isGradable(item)) return;
    const chosen = answers[i];
    attempts.push({
      questionId: item.q.id,
      revision: item.revision ?? 0,
      chapter: item.chKey,
      selected: [...chosen],
      expected: [...correctKeys(item)],
      status: !chosen.size ? 'skipped' : revealed[i] ? 'answered' : 'unchecked',
      correct: revealed[i] && isCorrect(item, chosen),
    });
  });
  return attempts;
}
