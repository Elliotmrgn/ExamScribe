// ExamScribe web scraper core — content-driven, book-agnostic.
//
// Detects questions by STRUCTURE (a numbered item followed by consecutive
// lettered choices) and answers by STRUCTURE (a numbered item whose first
// token is a single letter A–E, usually with an explanation), instead of
// relying on exact table-of-contents titles. This is what makes it work on
// differently-organized books (chapter-based, domain-based, study guides
// with "Review Questions" sections, full practice exams, etc.).
//
import * as pdfjsLib from '../vendor/pdfjs/pdf.min.mjs';
pdfjsLib.GlobalWorkerOptions.workerSrc = new URL('../vendor/pdfjs/pdf.worker.min.mjs', import.meta.url).href;

const LINE_GAP_TOLERANCE = 2.5;      // pdf.js user units: same visual line if y closer than this
const MIN_CHOICES = 2;               // a question needs at least this many consecutive choices
const MAX_CHOICES = 8;
const ANSWERS_REGION_MIN_ENTRIES = 3; // consecutive numbered answers needed to treat a page as an answer page
const IMAGE_MAX_WIDTH = 560;         // px cap for extracted exhibit images
// Exhibit references: require an actual visual noun, not bare "following"/"below"
// (which appear in almost every question).
const IMAGE_REF_RE = /\b(exhibit|figure|diagram|illustration|screenshot|schema|topology|graph|chart)\b/i;
const IMAGE_REF_RE2 = /refer\s+to\s+the\s+following|\bfollowing\s+(exhibit|figure|image|diagram|table|graph|chart|screenshot|illustration|topology|schema)|\bas\s+shown\b|\bshown\s+(below|above|in\s+the\s+figure)/i;

// ---------- text normalization ----------

function normalizeLine(s) {
  return s
    .replace(/[\u00ad\u200b-\u200f\ufeff]/g, '')   // soft hyphens, bidi marks, BOM
    .replace(/[\u2010-\u2015]/g, '-')              // unicode dashes -> hyphen
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201c\u201d]/g, '"')
    .replace(/[\u00a0\u2007\u202f]/g, ' ')         // odd spaces -> space
    .replace(/\s+/g, ' ')
    .trim();
}

// Join lines, undoing end-of-line hyphenation ("certifi-" + "cate" -> "certificate").
function joinLines(prev, next) {
  if (!prev) return next;
  if (/-$/.test(prev)) return prev.replace(/-$/, '') + next;
  return prev + ' ' + next;
}

// ---------- page text extraction with positions ----------

// Returns lines sorted top-to-bottom plus the page height. y is in PDF user
// space (0 = page bottom).
export async function extractPageLines(page) {
  const content = await page.getTextContent();
  const rows = new Map();
  for (const item of content.items) {
    if (!item.str || !item.str.trim()) continue;
    const y = item.transform[5];
    const x = item.transform[4];
    const key = Math.round(y / LINE_GAP_TOLERANCE);
    if (!rows.has(key)) rows.set(key, []);
    rows.get(key).push({ x, y, str: item.str });
  }
  const keys = [...rows.keys()].sort((a, b) => b - a); // high y (top of page) first
  const lines = [];
  for (const key of keys) {
    const items = rows.get(key).sort((a, b) => a.x - b.x);
    const text = normalizeLine(items.map(i => i.str).join(' '));
    if (!text) continue;
    lines.push({ text, y: items[0].y });
  }
  let pageHeight = 0;
  try { pageHeight = page.getViewport({ scale: 1 }).height; } catch { /* older pdf.js */ }
  return { lines, pageHeight };
}

// ---------- structural patterns ----------

// Question start: number, delimiter, then whitespace (or end of line). The
// required space is what keeps exhibit/table lines like "192.168.1.180/26"
// from being read as question #192 — there the leading "number" is an IP
// octet glued to the rest of the address, and accepting it both invents a
// bogus question and steals the real question's choices.
const QUESTION_START_RE = /^(\d{1,3})[.)](?:\s+(.*))?$/;
const OPTION_RE = /^([A-Za-z])\s*[.)]\s*(.*)$/;
// Answer entry: number, then a short cluster of single letters A–E, then optional explanation.
const ANSWER_ENTRY_RE = /^(\d{1,3})[.)]?\s+([A-Ea-e](?:\s*(?:,|\band\b|\+|\/|&)\s*[A-Ea-e])*)\s*[.)]?\s*(.*)$/;
// Chapter tracking: running headers/section headers. Anchored to the start of
// the line (an optional printed page number may precede the header) so body
// sentences like "As you learned in Chapter 7, ..." are NOT mistaken for
// chapter headers. The keyword is captured because "part" is ambiguous —
// lab instructions like "Part 1: Download VMware Player" also match it, so
// "part" headers are only trusted in the page margins (see matchChapterHeader).
const CHAPTER_RE = /^(?:\d{1,4}\s+)?(chapter|domain|unit|part)\s+(\d{1,2}|[IVXLC]+)\b\s*[■:·\-–—]?\s*(.*)$/i;
const ANSWER_CHAPTER_RE = /^chapter\s+(\d{1,2}|[IVXLC]+)\s*:\s*(.*)$/i;
// A line that is only a question/answer number (e.g. "1." or "12)")
const NUMBER_ONLY_RE = /^\d{1,3}[.)]\s*$/;
// Section headers that should be skipped (not glued into question/answer text)
const SECTION_HEADER_RE = /^(review questions|appendix|answers to review questions|summary|key terms?( \& definitions)?|practice exam( \d)?)\b/i;

// Returns true if this line is an answer entry like "11.  D.  The CIA triad is ..."
// The punctuation requirement after the letter avoids matching question text
// that happens to start with a word ("2. I want to ..." is NOT an answer).
function matchAnswerEntry(text) {
  const m = text.match(ANSWER_ENTRY_RE);
  if (!m) return null;
  const letters = m[2].toUpperCase().split(/[^A-Z]+/).filter(Boolean);
  if (!letters.length || letters.length > 4) return null;
  // Position of the character right after the letter cluster.
  const clusterEnd = m[2].length;
  const tail = text.match(/^(\d{1,3})[.)]?\s+/)[0].length + clusterEnd;
  const nextChar = text[tail] || '';
  // A single-letter answer must be followed by punctuation or end-of-line;
  // a letter followed by a word ("2. I want to ...") is question text, not
  // an answer.
  if (letters.length === 1 && !/[.,):;]/.test(nextChar) && nextChar !== '') return null;
  return { number: parseInt(m[1], 10), letters, explanation: normalizeLine(m[3] || '') };
}

// Body text cross-references ("Chapter 10, "Performing Forensic ..."") and lab
// instructions ("Chapter 8: Create an inbound firewall rule that allows ...")
// also match the header patterns. Real chapter titles are short, start with a
// capital, and are not comma-quote cross-reference lists.
function plausibleTitle(title) {
  const t = (title || '').trim();
  if (!t) return true; // number-only header — fine
  if (t.length > 60) return false;
  if (!/^[A-Z0-9(]/.test(t)) return false;
  if (/,\s*"/.test(t)) return false;
  return true;
}

// Detect a chapter header line. y/pageHeight are optional; when known, "part"
// headers are only accepted inside the page margins (top ~150pt / bottom
// ~120pt), because lab instructions like "Part 2: Download virtual machines"
// sit in body text and would otherwise masquerade as chapter headers.
function matchChapterHeader(text, y = null, pageHeight = null) {
  if (text.length > 100) return null;
  const ansChap = text.match(ANSWER_CHAPTER_RE);
  if (ansChap) {
    const title = ansChap[2].trim();
    if (!plausibleTitle(title)) return null;
    return { number: ansChap[1], title };
  }
  const chap = text.match(CHAPTER_RE);
  if (chap) {
    const keyword = chap[1].toLowerCase();
    const title = chap[3].trim();
    if (!plausibleTitle(title)) return null;
    if (keyword === 'part' && y != null && pageHeight > 0) {
      const inMargin = y > pageHeight - 150 || y < 120;
      if (!inMargin) return null;
    }
    return { number: chap[2], title };
  }
  return null;
}

// ---------- chapter label helpers ----------

const ROMAN_MAP = { I: 1, V: 5, X: 10, L: 50, C: 100, D: 500, M: 1000 };
function romanToNum(s) {
  if (!/^[IVXLCDM]+$/.test(s)) return null;
  let total = 0, prev = 0;
  for (let i = s.length - 1; i >= 0; i--) {
    const v = ROMAN_MAP[s[i]];
    total += v < prev ? -v : v;
    prev = Math.max(prev, v);
  }
  return total;
}

// Canonical chapter key so "Chapter III" and "Chapter 3" match each other.
function chapterKey(label) {
  if (label == null) return null;
  const s = String(label).trim().toUpperCase();
  const r = romanToNum(s);
  return r != null ? String(r) : s;
}

// Tidy captured titles: strip leading "Chapter/Domain/Unit/Part N(.0):"
// fragments left by the header regex, ".0:" remnants, and trailing page
// numbers from table-of-contents lines.
function cleanTitle(t) {
  if (!t) return '';
  let s = t.trim();
  s = s.replace(/^(?:chapter|domain|unit|part)\s+\d+(?:\.\d+)*\s*[.:]?\s*/i, '');
  s = s.replace(/^[.\d]*\.0\s*[.:]?\s*/, '');
  s = s.replace(/\s+\d{1,4}$/, '');
  s = s.replace(/[\s.:;·\-–—■]+$/, ''); // trailing punctuation/decor from headers
  return s.trim();
}

// ---------- page parsing ----------

// Parse one page's lines into question candidates, answer candidates, chapter.
function parsePageLines(lines, pageHeight = 0, carry = null) {
  const questionCandidates = [];
  const answerCandidates = [];
  const headerHits = [];
  let chapter = null;
  // Running answer number, carried across pages so a letterless entry that
  // starts a page (e.g. CCNA p411 "#23.") still counts as a continuation.
  let lastAnsNum = carry ? carry.lastAnsNum : null;

  for (let i = 0; i < lines.length; i++) {
    const text = lines[i].text;

    const chap = matchChapterHeader(text, lines[i].y, pageHeight);
    if (chap) {
      chapter = chap;
      headerHits.push({ n: chap.number, t: chap.title.slice(0, 50), y: Math.round(lines[i].y), i });
    }

    // --- answer entries ---
    // Format A: "11.  D.  The CIA triad is ..." on one line.
    // Format B: number alone on one line, letter + explanation on the next:
    //           "1." / "C.  Naomi should containerize her application. ..."
    let ans = matchAnswerEntry(text);
    let ansStart = i + 1;
    if (!ans && NUMBER_ONLY_RE.test(text)) {
      const nxt = lines[i + 1] ? lines[i + 1].text : '';
      const lm = nxt.match(/^([A-Ea-e])\s*[.)]\s+(.+)$/);
      if (lm) {
        ans = {
          number: parseInt(text.match(/^(\d{1,3})/)[1], 10),
          letters: [lm[1].toUpperCase()],
          explanation: normalizeLine(lm[2]),
        };
        ansStart = i + 2; // the letter line is already consumed
      }
    }
    // Format C: "23. The Simple Network Management Protocol (SNMP) utilizes ..."
    // — an answer whose choice letter is missing from the extracted text (the
    // explanation begins right after the number). Accepted ONLY when it
    // continues the previous answer's numbering on the same page, so numbered
    // lists inside question bodies can't masquerade as answers.
    if (!ans && lastAnsNum != null) {
      const lc = text.match(/^(\d{1,3})[.)]\s+(.{40,})$/);
      if (lc && parseInt(lc[1], 10) === lastAnsNum + 1) {
        ans = { number: parseInt(lc[1], 10), letters: [], explanation: normalizeLine(lc[2]) };
      }
    }
    if (ans) {
      // glue explanation continuation lines until the next numbered item/header
      let j = ansStart;
      while (j < lines.length) {
        const t = lines[j].text;
        if (QUESTION_START_RE.test(t) || ANSWER_ENTRY_RE.test(t) || NUMBER_ONLY_RE.test(t) ||
            matchChapterHeader(t, lines[j].y, pageHeight)) break;
        if (t && !SECTION_HEADER_RE.test(t)) ans.explanation = joinLines(ans.explanation, t);
        j++;
      }
      ans.chapter = chapter ? chapter.number : null;
      answerCandidates.push(ans);
      lastAnsNum = ans.number;
      if (carry) carry.lastAnsNum = ans.number;
      i = j - 1; // skip consumed lines
      continue;
    }

    // --- question starts ---
    const q = text.match(QUESTION_START_RE);
    if (!q) continue;
    // Defense in depth: when the number and an address are separate text runs
    // ("192. 168.1.0/24"), the space requirement alone still lets it through.
    // Reject when the remainder continues as an IP-like dotted number.
    if (q[2] && /^\d{1,3}(?:[./]\d{1,3}){2,}/.test(q[2].trim())) continue;
    const num = parseInt(q[1], 10);
    const textParts = q[2] ? [q[2]] : [];
    const choices = [];
    let expected = 'A';
    let j = i + 1;

    // 1) collect question text until the first choice (A) appears
    while (j < lines.length) {
      const t = lines[j].text;
      if (QUESTION_START_RE.test(t)) break;
      const opt = t.match(OPTION_RE);
      if (opt && opt[1].toUpperCase() === expected) break;
      if (matchChapterHeader(t, lines[j].y, pageHeight)) break;
      if (t && !SECTION_HEADER_RE.test(t)) textParts.push(t);
      j++;
    }

    // 2) collect choices: letter lines plus their wrapped continuation lines
    while (j < lines.length && choices.length < MAX_CHOICES) {
      const t = lines[j].text;
      if (QUESTION_START_RE.test(t) || matchChapterHeader(t, lines[j].y, pageHeight)) break;
      const opt = t.match(OPTION_RE);
      if (opt && opt[1].toUpperCase() === expected) {
        choices.push({ key: opt[1].toUpperCase(), text: normalizeLine(opt[2]) });
        expected = String.fromCharCode(expected.charCodeAt(0) + 1);
        j++;
      } else if (t && SECTION_HEADER_RE.test(t)) {
        j++; // running section header between choices — skip, do not glue
      } else if (choices.length && t) {
        // wrapped continuation of the current choice
        choices[choices.length - 1].text = joinLines(choices[choices.length - 1].text, t);
        j++;
      } else break;
    }

    if (choices.length >= MIN_CHOICES) {
      questionCandidates.push({
        number: num,
        text: textParts.map(normalizeLine).filter(Boolean).join(' '),
        choices,
        chapter: chapter ? chapter.number : null,
      });
      i = j - 1; // skip consumed lines
    }
  }

  return { questionCandidates, answerCandidates, chapter, headerHits };
}

// A page is an answer page if it holds several numbered answer entries. At
// most ONE number DROP is allowed: answer-key pages that fall on a chapter
// boundary legitimately carry two runs (the tail of the previous chapter's
// answers, then the next chapter starting at 1 under its own subheading).
// Only true drops count as resets — a GAP (an entry missed in extraction,
// e.g. 148 then 150) or a duplicate is not a new run, and counting them
// rejected legitimate boundary pages (CCNA p407: 148, 150, 1, 2, 3 — the
// gap plus the boundary looked like two resets, dropping a whole page).
function classifyAnswerPages(perPage) {
  return perPage.map(pg => {
    const nums = pg.answerCandidates.map(a => a.number);
    if (nums.length < ANSWERS_REGION_MIN_ENTRIES) return false;
    let resets = 0;
    for (let j = 1; j < nums.length; j++) if (nums[j] < nums[j - 1]) resets++;
    return resets <= 1;
  });
}

// ---------- main scrape ----------

export async function scrapePdf(arrayBuffer, onProgress = () => {}, opts = {}) {
  const fileSize = arrayBuffer.byteLength; // The worker takes ownership of the buffer.
  const task = pdfjsLib.getDocument({ data: arrayBuffer, isEvalSupported: false });
  let reader;
  async function readScan(page) {
    reader ??= await (await import('./ocr.js')).createReader();
    return reader.read(page);
  }
  try {
    return await scrapeDocument(await task.promise, fileSize, onProgress, {...opts,readScan});
  } finally {
    try { await reader?.close(); } finally { await task.destroy(); }
  }
}

async function scrapeDocument(pdf, fileSize, onProgress, opts) {
  const n = pdf.numPages;
  const meta = { title: '', author: '' };
  try {
    const info = await pdf.getMetadata();
    meta.title = info.info?.Title || '';
    meta.author = info.info?.Author || '';
  } catch { /* metadata optional */ }

  const perPage = [];
  const scanned = new Map();
  const carry = { lastAnsNum: null };
  for (let p = 1; p <= n; p++) {
    const page = await pdf.getPage(p);
    opts.signal?.throwIfAborted();
    let { lines, pageHeight } = await extractPageLines(page);
    if (opts.ocr && (opts.ocr === 'all' || lines.map(l=>l.text).join('').length < 60)) {
      onProgress({phase:'ocr',page:p,totalPages:n});
      lines = (await opts.readScan(page)).map(line=>({...line,text:normalizeLine(line.text)}));
      opts.signal?.throwIfAborted();
      scanned.set(p,lines);
    }
    perPage.push({ pageNumber: p, ...parsePageLines(lines, pageHeight, carry) });
    if (p % 15 === 0 || p === n) onProgress({ phase: 'scan', page: p, totalPages: n });
    page.cleanup();
  }

  const isAnswerPage = classifyAnswerPages(perPage);

  // Page-level chapter context: carry the last explicit chapter header forward
  // across pages. Review-question sections often start on pages whose running
  // header carries no chapter number (e.g. "Review Questions 73"); those pages
  // must still belong to the chapter established by surrounding pages.
  // Not every line matching the header pattern is a real chapter marker —
  // table-of-contents entries, "what this book covers" lists, body
  // cross-references and lab instructions also match. A running header,
  // however, RECURS: the same chapter number and title appear at the top of
  // many pages, while one-off matches occur on one or two pages at most.
  // So first census every top-of-page hit (line index <= 4) across the whole
  // book, then only trust headers whose number+title recur on >= 3 pages.
  // Printed page numbers glued to the title ("... 215") are stripped before
  // comparing, so odd/even header variants of the same chapter count together
  // (Sybex practice-test books number odd-page headers; "Practice Exam 1"
  // legitimately ends in a digit and must not be mistaken for a TOC entry).
  const headerCensus = new Map(); // "n|normalized-title" -> Set of page numbers
  for (const pg of perPage) {
    for (const h of pg.headerHits) {
      if (h.i > 4) continue; // running headers sit at the very top of a page
      const titleKey = h.t.replace(/\s+\d{1,4}\s*$/, '').trim().toLowerCase();
      const ck = `${h.n}|${titleKey}`;
      let pages = headerCensus.get(ck);
      if (!pages) { pages = new Set(); headerCensus.set(ck, pages); }
      pages.add(pg.pageNumber);
    }
  }
  let runningChapter = null;
  for (const pg of perPage) {
    let trusted = null;
    if (pg.headerHits && pg.headerHits.length < 3) {
      for (const h of pg.headerHits) {
        if (h.i > 4) continue;
        const titleKey = h.t.replace(/\s+\d{1,4}\s*$/, '').trim().toLowerCase();
        const pages = headerCensus.get(`${h.n}|${titleKey}`);
        if (pages && pages.size >= 3) { trusted = h; break; }
      }
    }
    if (trusted) {
      pg.effectiveChapter = chapterKey(trusted.n);
      runningChapter = pg.effectiveChapter;
    } else {
      pg.effectiveChapter = runningChapter;
    }
  }

  const questions = [];
  for (const pg of perPage) {
    for (const q of pg.questionCandidates) {
      questions.push({
        ...q,
        page: pg.pageNumber,
        // Prefer the trusted running-header chapter: the page-local last match
        // can be a body cross-reference ("see Chapter 2 ...") that trails the
        // real header. Fall back to the page-local match when no header chain.
        chapter: pg.effectiveChapter != null ? pg.effectiveChapter
          : (q.chapter != null ? chapterKey(q.chapter) : null),
      });
    }
  }
  const answers = [];
  perPage.forEach((pg, i) => {
    if (!isAnswerPage[i]) return;
    for (const a of pg.answerCandidates) {
      answers.push({
        ...a,
        page: pg.pageNumber,
        // Page-local only: appendix/answer-key subheadings sit mid-page and are
        // never "trusted" running headers, and the body's running chapter would
        // be stale here. labelSequence carries the last explicit chapter
        // across continuation pages.
        chapter: a.chapter != null ? chapterKey(a.chapter) : null,
      });
    }
  });

  // Chapter titles: vote on candidates from explicit headers. Running headers
  // repeat on every page of a chapter, so the most frequent title wins;
  // one-off lines (table-of-contents entries, body cross-references, chapter
  // openers merged with description text) collect a single vote. Ties break
  // toward the longer (more complete) title. Titles need real letters —
  // fragments like ")" are discarded.
  const titleVotes = new Map(); // chapter key -> Map(title -> count)
  for (const pg of perPage) {
    if (pg.chapter && pg.chapter.number != null && pg.chapter.title) {
      const num = chapterKey(pg.chapter.number);
      const t = cleanTitle(pg.chapter.title);
      if (!t || (t.match(/[A-Za-z]/g) || []).length < 3) continue;
      if (!titleVotes.has(num)) titleVotes.set(num, new Map());
      const m = titleVotes.get(num);
      m.set(t, (m.get(t) || 0) + 1);
    }
  }
  const chapterTitles = new Map();
  for (const [num, m] of titleVotes) {
    let best = '', bestCount = 0;
    for (const [t, c] of m) {
      if (c > bestCount || (c === bestCount && t.length > best.length)) { best = t; bestCount = c; }
    }
    chapterTitles.set(num, best);
  }

  // ----- chapter labels in reading order -----
  // Explicit headers give labels; pages without one inherit the last label.
  // If the book has no detectable headers at all, numbering resets define
  // chapter breaks (ch1, ch2, ...).
  function labelSequence(items, keepRunning = false) {
    const labels = [];
    let last = null, fb = 1, lastNum = -1;
    for (const it of items) {
      if (it.chapter != null) {
        // keepRunning (answers): answer-key pages can carry an "official"
        // running header at the very top that names the chapter STARTING
        // mid-page, while the entries at the top of the page are the previous
        // chapter's overflow. If this entry's number continues the previous
        // run — exactly +1, or a short upward jump when an entry between them
        // was missed in extraction (148 → 150) — it belongs to the chapter
        // already in progress; ignore the header. A reset or a large jump is
        // a real chapter boundary. (A new chapter always restarts at 1-3, so
        // a small upward window can never swallow a genuine boundary.)
        const continues = keepRunning && last != null &&
          it.number > lastNum && it.number <= lastNum + 3;
        if (!continues) {
          last = chapterKey(it.chapter);
        }
      }
      let key = last;
      if (key == null) {
        if (it.number <= lastNum) fb++;
        key = `ch${fb}`;
      }
      labels.push(key);
      lastNum = it.number;
    }
    return labels;
  }
  const qLabels = labelSequence(questions);
  const aLabels = labelSequence(answers, true);

  // ----- ordered question groups (consecutive runs of the same label) -----
  const qGroups = [];
  questions.forEach((q, i) => {
    const key = qLabels[i];
    if (!qGroups.length || qGroups[qGroups.length - 1].key !== key) {
      qGroups.push({ key, entries: [] });
    }
    qGroups[qGroups.length - 1].entries.push({
      number: q.number,
      text: q.text,
      choices: q.choices,
      page: q.page,
      answer: null,
      multiAnswer: false,
      explanation: '',
      image: null,                       // data URL, filled by the image pass
      imageReferenced: IMAGE_REF_RE.test(q.text) || IMAGE_REF_RE2.test(q.text),
    });
  });

  // A chapter whose running header is never detected (e.g. a short chapter
  // with no headers at all) inherits its predecessor's label, so its review
  // questions merge into the previous group — until the numbering restarts.
  // A mid-group number reset therefore marks the next chapter: step the
  // numeric label up (12 -> 13) so the group stays separate and can still
  // match its own answer block in the key.
  {
    let fbSplit = 100;
    const splitGroups = [];
    for (const g of qGroups) {
      let cur = null, lastNum = -1;
      for (let ei = 0; ei < g.entries.length; ei++) {
        const e = g.entries[ei];
        // Only a genuine chapter restart splits the group. A duplicated number
        // (extraction artifact: the same #6 twice) or a small dip is NOT a
        // boundary — splitting on it created a bogus group that stole the key
        // the real next chapter needed. A restart means the numbering goes
        // back to the top (1, or 2 if the first item was missed) after a run.
        let isRestart = e.number <= lastNum &&
          ((e.number === 1 && lastNum >= 2) || lastNum - e.number >= 3);
        // A mis-extracted number mid-run (e.g. #29 read as "4") also looks like
        // a restart, but the very next entry resumes the ORIGINAL sequence
        // above the pre-drop level. A real restart starts a new run that stays
        // low (#1, #2, #3…), so only split when the next entry does not jump
        // back above the pre-reset numbering.
        if (isRestart) {
          const nxt = g.entries[ei + 1];
          if (nxt && nxt.number > lastNum) isRestart = false;
        }
        if (isRestart) {
          if (cur) splitGroups.push(cur);
          let key = /^\d+$/.test(g.key) ? String(Number(g.key) + 1) : `ch${++fbSplit}`;
          // keep stepping while the stepped key also collides with an existing one
          while (splitGroups.some(s => s.key === key) || qGroups.some(s => s.key === key)) key = /^\d+$/.test(key) ? String(Number(key) + 1) : `${key}x`;
          cur = { key, entries: [] };
        }
        if (!cur) cur = { key: g.key, entries: [] };
        cur.entries.push(e);
        lastNum = e.number;
      }
      if (cur) splitGroups.push(cur);
    }
    qGroups.length = 0;
    for (const g of splitGroups) qGroups.push(g);
  }

  // ----- ordered answer blocks (split on label change or number reset) -----
  const aBlocks = [];
  answers.forEach((a, i) => {
    const key = aLabels[i];
    const prev = aBlocks[aBlocks.length - 1];
    if (!prev || prev.key !== key || a.number <= prev.lastNum) {
      aBlocks.push({ key, entries: [], lastNum: -1 });
    }
    const b = aBlocks[aBlocks.length - 1];
    b.entries.push(a);
    b.lastNum = a.number;
  });

  // ----- answer lookup -----
  // Pass 1: same chapter label + number.
  // Pass 2: positional alignment — question group i ↔ answer block i (only when
  //         the counts match, e.g. headers detected on one side but not the
  //         other, or labels differ in form).
  // Pass 3: a single answer region in the whole book — plain number matching.
  // There is deliberately NO global number fallback: it silently pairs a
  // chapter-2 question with chapter 1's answer 1.
  const byLabel = new Map(); // label -> Map(number -> answer)
  for (const b of aBlocks) {
    if (!byLabel.has(b.key)) byLabel.set(b.key, new Map());
    const m = byLabel.get(b.key);
    for (const a of b.entries) if (!m.has(a.number)) m.set(a.number, a);
  }

  const alignByIndex = qGroups.length > 0 && qGroups.length === aBlocks.length;
  const strategy = { label: 0, aligned: 0, single: 0, unmatched: 0 };

  qGroups.forEach((g, gi) => {
    let pool = byLabel.get(g.key) || null;
    let via = 'label';
    if (!pool || !g.entries.some(e => pool.has(e.number))) {
      pool = null;
      if (alignByIndex && aBlocks[gi]) {
        pool = new Map();
        for (const a of aBlocks[gi].entries) if (!pool.has(a.number)) pool.set(a.number, a);
        via = 'aligned';
      } else if (aBlocks.length === 1) {
        pool = new Map();
        for (const a of aBlocks[0].entries) if (!pool.has(a.number)) pool.set(a.number, a);
        via = 'single';
      }
    }
    for (const e of g.entries) {
      const a = pool ? pool.get(e.number) : null;
      if (a) {
        if (a.letters.length) {
          e.answer = a.letters.join(', ');
          e.multiAnswer = a.letters.length > 1;
        } else {
          // Letterless extraction: keep the explanation, leave the answer
          // unknown so the quiz UI can show it without grading that item.
          e.answer = null;
        }
        e.explanation = a.explanation;
        strategy[via]++;
      } else {
        strategy.unmatched++;
      }
    }
  });

  // ----- assemble chapters (merge groups sharing a label) -----
  const chapterMap = new Map();
  for (const g of qGroups) {
    if (!chapterMap.has(g.key)) {
      chapterMap.set(g.key, {
        number: g.key,
        title: chapterTitles.get(g.key) || `Chapter ${g.key}`,
        questions: [],
      });
    }
    chapterMap.get(g.key).questions.push(...g.entries);
  }

  const chapters = [...chapterMap.values()].map(c => ({
    ...c,
    questions: c.questions.sort((a, b) => a.number - b.number),
  }));

  const book = {
    version: 1,
    source: {
      title: meta.title,
      fileName: '',
      fileSize,
      pages: n,
      ocrPages: scanned.size,
      scrapedAt: new Date().toISOString(),
    },
    stats: {
      chapters: chapters.length,
      questions: chapters.reduce((s, c) => s + c.questions.length, 0),
      answered: chapters.reduce((s, c) => s + c.questions.filter(q => q.answer).length, 0),
      noLetter: chapters.reduce((s, c) => s + c.questions.filter(q => !q.answer && q.explanation).length, 0),
      unmatched: strategy.unmatched,
      multiAnswer: chapters.reduce((s, c) => s + c.questions.filter(q => q.multiAnswer).length, 0),
      imageReferenced: chapters.reduce((s, c) => s + c.questions.filter(q => q.imageReferenced).length, 0),
    },
    chapters,
  };

  if (opts.debug) {
    book._debug = {
      strategy,
      chapterTitles: Object.fromEntries(chapterTitles),
      answerBlocks: aBlocks.map(b => ({
        key: b.key, count: b.entries.length,
        first: b.entries[0].number, last: b.entries[b.entries.length - 1].number,
        pFrom: b.entries[0].page, pTo: b.entries[b.entries.length - 1].page,
        sample: b.entries.slice(0, 3).map(a => ({
          n: a.number, L: a.letters.join('+'), page: a.page,
          expl: a.explanation.slice(0, 70),
        })),
      })),
      questionGroups: qGroups.map(g => ({
        key: g.key, count: g.entries.length,
        first: g.entries[0].number, last: g.entries[g.entries.length - 1].number,
        pFrom: g.entries[0].page, pTo: g.entries[g.entries.length - 1].page,
        sample: g.entries[0].text.slice(0, 60),
      })),
      headerHits: perPage
        .flatMap(pg => pg.headerHits.map(h => ({ p: pg.pageNumber, n: h.n, t: h.t, y: h.y, i: h.i })))
        .slice(0, 400),
      answerPages: perPage
        .map((pg, i) => ({ page: pg.pageNumber, isAns: isAnswerPage[i], n: pg.answerCandidates.length, chap: pg.chapter ? pg.chapter.number : null, eff: pg.effectiveChapter }))
        .filter(x => x.isAns || x.n > 0),
    };
  }

  // Image pass: render the exhibit band for image-referencing questions.
  await extractQuestionImages(pdf, book.chapters, onProgress, scanned, opts.signal);

  return book;
}

// ---------- image extraction ----------

async function extractQuestionImages(pdf, chapters, onProgress, scanned, signal) {
  const targets = [];
  for (const chapter of chapters) {
    for (const q of chapter.questions) {
      if (q.imageReferenced) targets.push({ page: q.page, question: q });
    }
  }
  const byPage = new Map();
  for (const t of targets) {
    if (!byPage.has(t.page)) byPage.set(t.page, []);
    byPage.get(t.page).push(t);
  }
  let done = 0;
  for (const [pageNum, items] of byPage) {
    signal?.throwIfAborted();
    try {
      const page = await pdf.getPage(pageNum);
      const lines = scanned.get(pageNum) ?? (await extractPageLines(page)).lines;
      const viewBottom = page.view[1];
      for (const { question } of items) {
        const band = findImageBand(question, lines);
        if (band) {
          const dataUrl = await renderBand(page, band, viewBottom);
          if (dataUrl) question.image = dataUrl;
        }
      }
      page.cleanup();
    } catch { /* render failure — leave image null */ }
    done++;
    onProgress({ phase: 'images', pages: done, totalPages: byPage.size });
  }
}

// The exhibit sits between the question's number line (upper) and its first
// choice line (lower). Returns {yHigh, yLow} in PDF user space, or null.
function findImageBand(question, lines) {
  const startRe = new RegExp(`^${question.number}[.)]\\s`);
  let startIdx = -1;
  for (let i = 0; i < lines.length; i++) {
    if (startRe.test(lines[i].text)) { startIdx = i; break; }
  }
  if (startIdx === -1) return null;
  let choiceIdx = -1;
  for (let i = startIdx + 1; i < Math.min(startIdx + 80, lines.length); i++) {
    if (QUESTION_START_RE.test(lines[i].text)) break;
    const opt = lines[i].text.match(OPTION_RE);
    if (opt && opt[1].toUpperCase() === 'A') { choiceIdx = i; break; }
  }
  if (choiceIdx === -1) return null;
  // Coordinates mark text baselines. Exclude descenders and the first option.
  const yHigh = lines[startIdx].y - 3;
  const yLow = lines[choiceIdx].y + 10;
  if (yHigh - yLow < 10) return null; // no room for an image
  return { yHigh, yLow };
}

async function renderBand(page, band, viewBottom) {
  const h = band.yHigh - band.yLow;
  if (h < 10) return null;
  const baseVp = page.getViewport({ scale: 1 });
  const scale = Math.min(2, IMAGE_MAX_WIDTH / baseVp.width);
  const vp = page.getViewport({ scale });
  // clip in viewport coords (y from top): convert user-space band
  const topY = vp.height - (band.yHigh - viewBottom) * scale;
  const bottomY = vp.height - (band.yLow - viewBottom) * scale;
  // Translate the band to the canvas origin. Canvas bounds perform the crop.
  const transform = [1, 0, 0, 1, 0, -topY];
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.ceil(vp.width));
  canvas.height = Math.max(1, Math.ceil(bottomY - topY));
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  await page.render({ canvasContext: ctx, viewport: vp, transform, background: '#ffffff' }).promise;
  try {
    return canvas.toDataURL('image/jpeg', 0.82);
  } catch {
    return null;
  }
}