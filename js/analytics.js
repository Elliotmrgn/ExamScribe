// Scores include omissions. Coverage and mastery require a submitted answer.
export function analyze(items, results) {
  const chapters = new Map(), questions = new Map();
  for (const it of items) {
    if (!chapters.has(it.chKey)) chapters.set(it.chKey, {
      key:it.chKey, title:it.chTitle, total:0, seen:0, correct:0,
    });
    const chapter = chapters.get(it.chKey);
    chapter.total++;
    questions.set(it.q.id, { ...it, chapter });
  }
  const history = [...results].sort((a,b) => b.date - a.date || b.id - a.id);
  const seen = new Set();
  let total = 0, correct = 0, firstCorrect = 0, answers = 0, right = 0;
  for (const result of history) {
    total += result.total;
    correct += result.correct;
    for (const attempt of result.attempts ?? []) {
      const question = questions.get(attempt.questionId);
      if (!question || attempt.status !== 'answered') continue;
      answers++;
      if (attempt.correct) right++;
      if (!seen.has(attempt.questionId)) {
        seen.add(attempt.questionId);
        question.chapter.seen++;
        if (attempt.correct) question.chapter.correct++;
      }
      // Newest first, so the last assignment is the first recorded answer.
      question.firstCorrect = attempt.correct;
    }
  }
  for (const id of seen) if (questions.get(id).firstCorrect) firstCorrect++;
  return {
    history, questions, chapters:[...chapters.values()], total, correct, answers, right,
    seen:seen.size, firstCorrect, size:items.length,
  };
}

export function percent(n,d) {
  return d ? Math.round(100 * n / d) + '%' : '—';
}
