// Source fields never change. Revision 0 is the PDF extraction. Published revisions
// are append-only because earlier results and unfinished quizzes refer to them.
export function atRevision(source, revision = 0) {
  const edit = revision ? source.revisions?.[revision - 1] : null;
  if (revision && !edit) throw new Error('Missing question revision.');
  return edit ? { ...source, ...edit } : source;
}

export function problems(q) {
  const issues = [];
  const keys = q.choices.map(c => c.key);
  const expected = (q.answer || '').split(',').map(k => k.trim()).filter(Boolean);
  if (!q.text.trim()) issues.push('Missing prompt');
  if (!expected.length) issues.push('Missing answer key');
  else if (expected.some(k => !keys.includes(k))) issues.push('Answer missing from choices');
  if (keys.length < 2 || q.choices.some(c => !c.text.trim())) issues.push('Incomplete choices');
  if (new Set(keys).size !== keys.length) issues.push('Duplicate choice labels');
  return issues;
}

export function bankItems(book, versions) {
  const chapters = new Map(book.chapters.map(c => [String(c.number),c]));
  const items = [];
  for (const chapter of book.chapters) {
    const counts = new Map();
    for (const q of chapter.questions) counts.set(q.number,(counts.get(q.number) || 0)+1);
    for (const source of chapter.questions) {
      const revision = versions ? versions.get(source.id) ?? 0 : source.active ?? 0;
      const q = atRevision(source,revision);
      const location = chapters.get(String(q.chapterKey)) ?? chapter;
      const issues = problems(q);
      const advisories = [];
      if (q.imageReferenced && !q.image) advisories.push('Check missing exhibit');
      if (counts.get(source.number) > 1) advisories.push('Repeated question number');
      if (!source.reviewed) issues.push(...advisories);
      items.push({ q, source, revision, issues, advisories, chKey:location.number, chTitle:location.title });
    }
  }
  return items;
}

export function collectionNames(items) {
  return [...new Set(items.flatMap(it => it.source.collections ?? []))].sort((a,b)=>a.localeCompare(b));
}
