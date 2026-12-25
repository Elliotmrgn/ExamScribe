# ExamScribe — Project Handoff

> **Purpose of this file:** context for other agents (or a future session) to pick up this
> project without re-deriving everything. **Update it whenever significant state changes,
> especially when token context is nearly full** (append to "Session log" + revise the rest).

See [DESIGN.md](DESIGN.md) for the Cozy Bookstore redesign, current Windows build and final verification on `design/cozy-bookstore`.

## Project overview

ExamScribe: a local, static web app that lets the user pick a PDF of practice-exam questions,
scrapes questions + answers + explanations (+ exhibit images) in the browser, then runs:

- **Test mode** — randomized quiz, graded at the end, tracks results.
- **Practice mode** — instant feedback per question with explanations.

No backend or Node.js runtime required for the app. Serve the static files over HTTP with tools/serve.py or the portable Windows launcher. IndexedDB (`web/js/store.js`) stores banks and completed results.
One unfinished quiz per bank autosaves in IndexedDB. PDF.js 4.10.38 and its worker load
locally from `web/vendor/pdfjs/` (npm pdfjs-dist, Apache 2.0). No CDN required.

## Scope decision (current)

The user narrowed scope to **practice-test books only** (not study guides). The local, git-ignored Example PDFs folder
contains three Sybex practice-test books:

1. `David Seidl - CompTIA Security+ Practice Tests_ Exam SY0-701 (2024, Sybex).pdf` (~5.9 MB)
2. `Jon Buhagiar - CCNA® Certification Practice Tests (2020, Sybex).pdf` (~8.3 MB)
3. `Mike Chapple, David Seidl - CompTIA CySA+ Practice Tests_ Exam CS0-003 (2023, Sybex).pdf` (~16.6 MB)

## Roadmap

1. **Foundation and reliability (implemented 2026-12-23)** — fix known issues, verify PDF import,
   modularize JavaScript, add persistent question IDs and attempt history, migrate IndexedDB,
   support full backups and bundle PDF.js locally.
2. **Quiz experience (implemented 2026-12-23)** — chapter selection, timed exams, flags, bookmarks, answer shuffling,
   resume, retry misses, keyboard shortcuts and exhibit zoom.
3. **Dashboard and statistics (implemented 2026-12-23)** — home redesign, trends, chapter mastery, coverage and history.
4. **Bank management (implemented 2026-12-23)** — question browser, editor, import review and corrections, notes and collections.
5. **Adaptive learning (implemented 2026-12-23)** — smart practice, spaced repetition, weak areas, exam profiles and recommendations.
6. **Distribution and advanced features (implemented)** — offline installation, desktop packaging, OCR and optional AI.

## Architecture / files

| File | Role |
|---|---|
| `web/index.html`, `web/js/index.js` | Home page: bank list (select/delete/export), PDF scrape with progress, mode/count/shuffle/balance settings, Start → quiz.html, selected-bank dashboard. |
| `web/quiz.html`, `web/js/quiz.js` | Quiz runner: Test + Practice modes, dot navigator, per-chapter results, miss review, saves results. **Complete.** |
| `web/manage.html`, `web/manage.css`, `web/js/manage.js` | Per-bank search and review, editor, notes and named collections. |
| `web/js/questions.js` | Source and revision lookup, collection names, extraction warnings. |
| `web/js/adaptive.js` | Review schedule, study priorities, weak areas, recommendation and weighted selection. |
| `web/js/profiles.js` | Per-bank exam profile editor, chapter weights and selection preview. |
| `web/js/analytics.js` | Pure score, unique coverage, first answer, all answers and latest-answer chapter metrics. |
| `web/js/dashboard.js` | Interactive score series, chapter practice actions, filterable history with per-question review. |
| `web/paper.css`, `web/dashboard.css` | Shared paper palette and responsive dashboard styles. |
| `web/js/scraper.js` (~780 lines) | pdf.js-based scraper, ES module. All structural heuristics live here. |
| `web/js/banks.js` | Question IDs, validation for single-bank and full backups. |
| `web/js/grading.js` | Grading rules and per-question attempts. |
| `web/js/store.js` | IndexedDB persistence: banks keyed by fingerprint `${name}::${size}::${sha256hash32}`, results store with bankId index. |
| `web/test-book.html` | Dev harness: scrapes ONE book (`?book=sy|cc|cy`), `&export=1` POSTs full book JSON to `/results-lines`, `&import=1` saves it into IndexedDB (fake File: real name, size 0) so index/quiz can be tested without a file dialog. |
| `tools/serve.py` | Static server + POST endpoints (`/results`, `/results-lines`) used by the test-book export. GET on those paths is 404 **by design**. |
| `tools/book-sy.json` | Local, git-ignored SY0-701 book JSON export (~1 MB). Kept deliberately as a re-importable backup (*Import bank*), not a harness artifact. |
| `Example PDFs/*.pdf` | Sample books. |

## How to test (workflow)

Optional regression suite: start the server below, then run `node tests/browser.cjs`
with Edge and Playwright Core (tested with 1.56.1) installed. Set `PLAYWRIGHT_CORE` to the
absolute package directory if not resolvable by Node. Set `$env:TEST_PDFS='1'` in PowerShell
to include Browse imports of all three local PDFs and harness/single-bank checks. Uses fresh
browser contexts. Override the default URL with `EXAMSCRIBE_URL` ending in `/web/`.

1. Ensure server is up from the repo root: `python tools/serve.py` (serves
   `http://127.0.0.1:8123`). Check with `Invoke-WebRequest http://127.0.0.1:8123/web/index.html`.
2. **The visual-browser stage does NOT serve workspace files — always use the 127.0.0.1 URL.**
3. For UI testing: `web/test-book.html?book=sy&import=1` scrapes one book into IndexedDB
   (~60–90 s), then open `web/index.html`, click the bank row, Start Quiz. `&export=1` also
   POSTs the full book JSON to `tools/results-lines.txt`.
4. In exported JSON, `book.chapters[i].questions` contains the full question array.
   `book.stats.chapters` is the raw chapter total. The UI counts only chapters with playable questions.

## Scraper design (key heuristics — all structural, book-agnostic)

- **Text extraction:** pdf.js text items grouped into lines with y coords (PDF user space,
  0 = bottom) + page height. Appendix pages can differ in height (e.g. 666 vs 792).
- **Chapter detection:** `CHAPTER_RE` / `ANSWER_CHAPTER_RE`, `plausibleTitle`, margin rules,
  plus a **recurrence census**: top-of-page header hits (`item.i <= 4`) counted per
  `"number|titleKey"`; trusted only when seen on ≥ 3 pages. Mid-page subheadings
  ("Chapter 6: Automation and…") also update the running chapter within a page.
- **Question chapters:** prefer page's `effectiveChapter`; **answers carry the chapter tracked
  at their position on the page** (`a.chapter`), so a mid-page chapter subheading re-labels
  subsequent answers on the same page.
- **`labelSequence(items, keepRunning)`**: with `keepRunning` (answers), an entry whose number
  *continues the running number* keeps the running label even if the page header names a new
  chapter. Continuation = `number > lastNum && number <= lastNum + 3` (the small upward window
  absorbs gaps from missed extractions, e.g. CCNA 148 → 150 on a page whose top header already
  says "Chapter 6"). A reset or a large jump is a real boundary. (A new chapter always restarts
  at 1–3, so the window can never swallow a genuine boundary.)
- **Answer-page classification:** a page is an answer page if it holds ≥
  `ANSWERERS_REGION_MIN_ENTRIES` numbered entries allowing **at most one number DROP**
  (`nums[j] < nums[j-1]`). Gaps (missed extractions) and duplicates are NOT resets — counting
  them rejected legitimate boundary pages (CCNA p407: 148, 150, 1, 2, 3).
- **Letterless answer entries (Format C):** some printed answers have no choice letter in the
  extracted text ("23. The Simple Network Management Protocol…" — explanation only). Captured
  ONLY when the number continues `lastAnsNum + 1` (a cross-page carry object `carry` threads the
  running number through `parsePageLines`), with ≥40 chars of text. These questions get
  `answer = null` + explanation kept; stats count them in `noLetter`. Keep these in storage and
  backups and review filters. Both quiz modes and playable bank totals exclude them until corrected.
- **Answer matching passes:** (1) same chapter label + number via `byLabel` Map; (2) positional
  alignment **only when** `qGroups.length === aBlocks.length`; (3) single answer region → plain
  number. **Deliberately NO global number fallback** (would pair ch2 Qs with ch1 answers).
- **Group splitting on number reset:** splits only on *genuine* restarts:
  - duplicate numbers / small dips are not boundaries;
  - restart = number back to 1 (or ≥3 drop);
  - **misread guard:** if the next entry jumps back *above* the pre-drop level, the dip was a
    mis-extracted number (e.g. SY0-701 #29 read as "4"), not a boundary → no split.
- **Exhibit/IP defense:** `QUESTION_START_RE` requires whitespace after the delimiter and rejects
  IP-like remainders, so `192.168.1.180/26` exhibit lines are never parsed as question #192.
- **Images:** questions referencing exhibits get the page exhibit image attached (data URL pass).

## Last verified results (2026-12-23, Edge Browse imports — all three books current)

- **Security+ SY0-701:** 5 chapters (domains), 993 Qs, **993 answered, 0 unmatched**, 7 imgRefs. ✔
- **CCNA:** 8 chapters (D1–D6 + Practice Exam 1/2), 1182 Qs: **1172 answered + 9 noLetter +
  1 unmatched** (99.2% gradable). Per-chapter: D1 197/198, D2 196/196, D3 241/242, D4 99/99,
  D5 143/148, D6 98/100, PE1 99/99, PE2 99/100. 110 imgRefs, 1 multiAnswer.
  Remaining misses are individual extraction gaps in the answer key (mostly letterless or
  mangled entries) — diminishing returns; do not chase further unless trivial.
- **CySA+ CS0-003 Practice Tests:** 6 chapters (Security Operations 235, Vulnerability
  Management 327, Incident Response 146, Reporting 89, Practice Test 1 80, Practice Test 2 82),
  **959/959 answered, 0 unmatched**, 24 imgRefs. ✔

The scraper heuristic phase is **done**, and the app wiring (index → quiz → results) is
**done and browser-verified** (2026-12-23). Remaining items are in "Known issues" below.

## Data model and backups

- IndexedDB v2 adds IDs in place on upgrade from v1. IDs are unique within a bank,
  based on chapter/printed number plus an occurrence suffix for duplicates. Keep existing
  IDs when editing. Renumbering or reordering duplicate entries on re-scrape can change matches.
- New completed results include `attempts[]` with questionId, chapter, selected and expected keys,
  status (answered/skipped/unchecked) and correctness. Bank ID, date and mode are on the parent.
  Ignore skipped and unchecked entries for future coverage metrics. Legacy summaries have no
  attempt details. Deleting a bank retains its history.
- IndexedDB v3 adds `study` keyed by bank ID. Each row contains bookmarks and one nullable
  draft. Saving a result clears its draft atomically. Bank deletion removes study state.
  Full backup v2 includes all three stores. V1 backups restore with empty study state.
  Single-bank exports include source and edits, without results, bookmarks or drafts.

## Phase 3 analytics

- Home remembers the bank ID under `localStorage['examscribe.currentBank']` and falls
  back to the newest playable bank. No database migration. All metrics derive from
  completed results in the selected bank. Keep analytics independent of the setup filters.
- Overall score = sum(correct) / sum(total). Trend plots the last 12 completed quizzes
  chronologically. Both include older summaries. Accuracy, first-try accuracy, coverage
  and chapter mastery only use submitted attempts matching current playable question IDs.
  Repeated answers affect accuracy. Mastery uses each question's latest submitted answer.
- History filters by selected/all banks and mode, ten results per page. Saved choice keys
  refer to the original order. Review joins question text by ID and saved revision. Deleted banks retain
  their result summaries and answer keys.
- User preference: light paper-like workspace with selected-bank progress and quiz setup
  side by side on desktop. On mobile, top navigation jumps to setup or history.

## Phase 4 bank management

- Open Manage from a bank row or Review to see extraction issues. `manage.html?bank=…&review=1`
  opens the review filter. The Missing answer key filter isolates unkeyed questions from
  advisory checks for missing exhibits, repeated numbers and other extraction issues.
- The original question fields remain unchanged. Optional `revisions[]` are append-only.
  `active` selects a 1-based correction. Revision 0 or absent means original. Do not compact
  revisions without migrating references. Draft items and attempts pin a revision. Scores stay
  as graded. Dashboard coverage groups by stable ID and uses the current chapter assignment.
- `notes`, `collections[]`, `excluded` and advisory `reviewed` live on the source record.
  Collections are bank-local and derived from memberships. Only playable members appear
  in quiz setup. Setup intersects collection, chapter and bookmark filters.
- No DB upgrade. `updateBank` validates the book, checks an edit token in a read/write
  transaction and preserves the original import timestamp. Same-ID imports keep an edited
  bank. Single-bank exports include notes and all revisions. Full backups also retain results
  and drafts. Older app builds do not interpret these optional revision fields.
- The browser reads the entire bank and writes a complete copy on save. Large replacement
  images or many revisions increase local storage and backup size. Review flags are
  heuristics, not proof that the answer key is correct.

## Phase 5 adaptive learning

- The existing Practice mode defaults to regular selection. `focus=smart|due|weak|unseen`
  ranks or filters eligible items after chapter, collection and bookmark filters. Ranked sets
  replace round-robin balancing. Shuffling randomizes ties. The dashboard suggestion prepares
  a bank-wide set or selects the weakest chapter, leaving Start quiz to the learner.
- `studyPlan` derives state from bank-specific completed results in date and ID order.
  Only submitted answers on active revisions count. Skips, unchecked, summaries and excluded
  questions are ignored. Unlike historical coverage, a new revision starts unseen. Weak means
  below 80% latest correctness across attempted current versions. There is no minimum sample
  beyond one answer. Schedule times use local device time and quiz completion timestamps.
- A miss resets the streak for a 10-minute retry. Correct answers advance through 1, 3, 7,
  14 and 30 days. Early correct repeats keep the due date. Smart order is due misses, due
  successes, unseen, recent misses, recent successes. Ties prioritize lower chapter scores and
  earlier review dates. No background notifications or external services.
- IndexedDB remains v3. Optional `study.profiles` stores per-bank named settings including
  relative weights, length, minutes, target and shuffle options. Profile edits and quiz saves
  preserve each other in transactions. Included in full v2 backups only. Profile loading clears
  collection and bookmark filters. Weighted preview and selection use the same allocator.
  Draft settings preserve actual test parameters even if the saved profile changes.
- Run `node tests/adaptive.mjs` and `node tests/analytics.mjs` for deterministic checks.
  The browser suite also covers smart selection, disabled empty sets, profile backup, delete,
  weighting, pass mark and resume.

## Quiz design (web/js/quiz.js)

- Start parameters include bank, mode, count, shuffle, balance, repeated chapter keys, bookmarks,
  mix and minutes. Retry uses a result ID and includes skipped or incorrect attempts in Practice.
  After starting, the URL uses bank and session IDs. Resume restores the exact question and
  choice order, index, flags, answers, revealed states and absolute deadline. An expired test
  submits on resume if the page was closed. One active tab per quiz is recommended.
- Answer shuffling defaults off. Store original keys for grading and attempts. Convert to displayed
  letters for feedback and include a mapping for source explanations. The order-dependency check
  is heuristic. Check unusual references when testing new books.
- Use answer letters, Shift+F to flag, Shift+B to bookmark, Z to zoom and Enter to check or advance.
  Left and right navigate. In the question list they browse, Home and End move to either end
  and Enter opens the focused question.
- **Selection:** balanced = round-robin over shuffled per-chapter pools; unbalanced = shuffle +
  slice. Both modes use `quizItems(book)` before selection and never append bonus cards.
- **Practice:** single click reveals immediately (correct/wrong highlight + explanation + score
  chip); multi-answer items need a Check button.
- **Test:** answer freely, navigate via dots, grade at end. Unanswered or flagged → in-page confirm modal
  (native `confirm()` broke browser automation and looks out of place — do not reintroduce).
- **Results:** big pct (test pass mark configurable, default 70% before rounding), per-chapter breakdown bars, missed-question review with
  explanations, `saveStudy` → IndexedDB → shown in the home page quiz history.
- multiAnswer grading = set equality; `answer === null` items excluded from test grading.

## Known issues / open tasks

1. The test browser previously lost IndexedDB on restart. Use full backup before clearing
   browser data or changing profile/origin. Re-seed test profiles with the harness if needed.
2. Use `quizItems` and `quizSummary` in `grading.js` for playable questions and counts.
   Keep raw chapters, IDs and extraction stats intact for backups and future corrections.
3. Exhibit extraction is heuristic. The first three CCNA diagrams were spot-checked.
   Existing saved images require re-scraping to pick up crop corrections.
4. CCNA retains 9 noLetter and 1 unmatched. Use Manage → Missing answer key for manual corrections.

## Dead ends / do not repeat

- Visual-browser stage can't load workspace files (404) — always test via `http://127.0.0.1:8123`.
- Do NOT resurrect a global number fallback for answers.
- `tocLike` header rule is dead (recurrence census replaced it).
- Do NOT reintroduce digit-suffix title rejection (it broke "Practice Exam 1").
- `[undefined]` chapter values in `qList` dumps are display artifacts, not bugs.
- `Get-Item`/`.Count` pitfalls: use the full chapters array for question inspection.
- `tools/serve.py` POST-only endpoints return 404 on GET — that is expected, not a failure.
- **Repo moved 2026-12-23:** the project now lives at `C:\Users\ellio\Desktop\Repos\ExamScribe`
  (Desktop was removed from OneDrive sync). The old
  `C:\Users\ellio\OneDrive\Desktop\Repos\ExamScribe` path is an empty shell — never serve or
  edit from it. A stale server started at the old path will 404 everything on port 8123; if the
  app 404s, check `Get-NetTCPConnection -LocalPort 8123` and make sure the listener was started
  from the new path.
- OneDrive still touches files mid-session on other machines; if `edit` says "file changed since
  read", re-read the region and retry immediately (edits are not lost).

## Session log (append-only; newest last)

- 2026-12-23: Fixed CySA study-guide appendix handling (one-reset answer-page rule, running-label
  keep for overflow pages, restart-only splitting) → 260/260 answered. Verified via harness.
- 2026-12-23: User swapped CySA Study Guide → CySA Practice Tests; scope narrowed to
  practice-test books. Updated `web/test-scraper.html` book list. Added misread-lookahead guard
  to question-group splitting (SY0-701 #28→#4→#30 case). Created this file.
- 2026-12-23: SY0-701 verified 993/993 after lookahead fix. CySA Practice Tests verified
  959/959 first try. CCNA was 538 answered / 38 chapters → root-caused exhibit IP lines parsed
  as question #192 stealing choices → fixed (space-required `QUESTION_START_RE` + IP-remainder
  rejection) → 8 chapters.
- 2026-12-23: CCNA Domain 6 gap root-caused via raw dump p405–411: (a) p407 rejected as answer
  page because a *gap* (148→150, missed #149) counted as a reset → classification now counts
  only true drops; (b) #150 mislabeled chapter 6 because the page-top header named the new
  chapter and #149's absence broke strict +1 continuation → `labelSequence` continuation window
  (`lastNum+1 .. lastNum+3`). (c) Letterless answer entries (Format C) captured via cross-page
  `carry` continuation → 9 recovered in CCNA. Final: SY 993/993, CySA 959/959,
  CCNA 1172+9/1182. **Scraper phase complete.** Next: index.html wiring, quiz UI, IndexedDB.
- 2026-12-23: **App wiring complete & browser-verified.** Built `web/quiz.html` (Test + Practice,
  dot navigator, balanced/unbalanced selection, per-chapter results, miss review, noLetter cards,
  multiAnswer set-equality grading, exhibit images, result saving). Wired index.html Start button
  + "Recent results" list. Added `web/test-book.html` (single-book scrape → export/import hooks).
  Verified end-to-end on SY0-701: practice mode (instant feedback, explanations, score chip,
  results saved), test mode (answer selection, in-page confirm modal for unanswered, end grading,
  per-chapter breakdown 4×5 balanced, miss review, result saved). Replaced native `confirm()`
  with an in-page modal (native dialogs broke browser automation). Note: visual-browser IndexedDB
  was wiped once on browser restart — re-seeded via test-book.html; real browsers persist fine.
- 2026-12-23: **noLetter grading bug found & fixed.** CCNA's 9 explanation-only questions still
  carry choices A–D, so the old `choices.length` grading gate treated them as gradable and
  `correctKeys(null)` yielded `{"null"}` (always-wrong, "Correct: null" in review). Fix: added
  `isGradable(it)` (requires `q.answer`) + an `explainOnly` item flag; routed score/breakdown/
  misses/finish/results-denominator through it; render + dots use the flag for the ★ explanation
  card. Verified on a 29-item CCNA practice pool: "0 correct out of 20 graded", breakdown sums to
  20, all misses show real letters, home page saved "Practice · 0% (0/20)". Test mode unaffected
  (it never adds explanation-only items).
- 2026-12-23: **Repo cleanup.** Removed from the working tree + git: legacy Python GUI
  (`exam_scribe.py`, `Book.py`, `Chapter.py`, `GUI_windows.py` — recoverable from commit
  `bf0e6b3`), dead harness pages (`web/test-scraper.html`, `web/test-lines.html`), local dev
  artifacts (`tools/probe_*.py`, `tools/*_out.txt`, `tools/results.json`,
  `tools/results-lines.txt`, `__pycache__/`). Kept: `tools/serve.py`, `tools/book-sy.json`
  (deliberate bank backup), `web/test-book.html` (still the UI-testing seeder). README rewritten
  for the web app; `.gitignore` covers `Example PDFs/`, bytecode, and `tools/*` except serve.py.
  Pushed to GitHub (`main`).
- 2026-12-23: Reviewed the web workflow at commit `66e9709`. Confirmed the local Security+
  backup contains 993 questions. Clarified storage, CDN dependencies and ignored fixtures.
  Corrected the CCNA percentage from the recorded counts. No browser tests rerun.

- 2026-12-23: **Phase 1 implemented.** Added six-phase roadmap, split UI and grading modules,
  bundled PDF.js, released workers after scraping, corrected exhibit rendering, fixed harness link
  and percent-sign bank URLs. Added v2 migration, per-question history and transactional full
  backup/restore. Edge regression tests covered migration, Test/Practice, skipped and ungraded
  items, malformed backup rejection, restore, harness link, single-bank round trip and Browse
  imports. Sample counts unchanged. Phase 2 next.

- 2026-12-23: Removed explanation-only cards and star navigation. CCNA shows 1,172 playable
  questions out of 1,182 stored. Existing banks use the filter immediately. Edge tests passed
  for both modes, 20-question practice runs on all samples and retention of excluded data in backups.

- 2026-12-23: Phase 1 committed as c29f4b7. Phase 2 started. Plan one resumable quiz per
  bank, persistent bookmarks, quiz-local flags and absolute test deadlines.

- 2026-12-23: Phase 2 implemented. Added chapter and bookmark filters, timed tests, flags,
  choice shuffling, autosave/resume, retry misses, shortcuts and exhibit zoom. Fixed the length
  slider losing its requested value after clearing chapter selection. Edge suite passed with
  v1 migration, full backup of an active shuffled quiz restored in a fresh profile, reload,
  timed expiry (simulated clock), retry and all three sample PDF imports. Phase 3 next.

- Phase 3 started. The analytics module uses submitted answers for unique coverage and the
  latest submitted answer per playable question for chapter mastery. Saved scores include
  skipped questions. Historical summaries contribute to scores only. Run
  `node tests/analytics.mjs` for the metric checks.
- 2026-12-23: Phase 3 complete. Added selected-bank score trends, chapter mastery and practice
  shortcuts, unique coverage, first-try and overall answer accuracy, full history filters and
  per-question review. Applied the light paper theme to home and quiz views. Product and
  visual conventions are in PRODUCT.md and DESIGN.md. Node metric tests and isolated Edge
  regression suite passed, including bank switching, reload, filters, review, both quiz modes,
  restore and all three PDF imports. Reviewed desktop and mobile captures with synthetic data.
  Use CAPTURE_UI=1 with the browser tests to save optional screenshots under tools/.

- Phase 3 committed as 49ece21. Phase 4 started. Use a separate review filter for
  extraction gaps. Preserve raw question fields and identify edits by revision for
  historical review and draft resumption.

- 2026-12-23: Phase 4 complete. Added a searchable question browser, import review links,
  reversible corrections, notes, exclusions, custom collections and quiz filtering. Matched
  the paper design and inspected desktop and mobile captures. Edge regression suite passed
  including moved chapters, replacement exhibit, corrected key, collection quiz, reverting
  edits, restoring an in-progress quiz and historical review. All three PDFs imported.
  CCNA verified with 1,172 playable and 10 missing keys. Phase 5 next.

- Phase 5 started. Derive review dates from completed, submitted answers on the current
  revision. Keep regular Practice and Test available. Store custom exam profiles by bank.

- 2026-12-23: Phase 5 implemented. Added study recommendations, adaptive practice choices,
  spaced review and weighted exam profiles. Inspected desktop and mobile layouts in Edge.
  Both Node suites and browser regressions passed, including all sample PDFs, resumed
  3:1 weighted test, pass mark, profile deletion and full restore. Phase 6 next.

- Phase 5 committed as 65c3f88. Phase 6 started. Target the existing loopback origin
  for the installable app and portable Windows build. Keep OCR local and AI opt-in.

### Phase 6 implemented (2026-12-23)

- App tools follows the existing paper workspace. web/js/install.js registers web/sw.js
  across home, Manage and quiz. The manifest and versioned cache support offline reopening.
  Query strings share cached static assets. Close all tabs for waiting updates. No schema change.
- After every web edit regenerate web/assets.js with python desktop/build.py --assets-only,
  then run python desktop/build.py --check. On Windows python desktop/build.py also rebuilds
  ignored bins/ExamScribe.exe. desktop/Launcher.cs serves embedded assets only on loopback.
  It reuses a matching server on port 8123 or reports a conflict. Browser profile and origin
  determine data access. Back up before switching. See README for launch instructions.
- web/js/ocr.js uses bundled English Tesseract.js (licenses in web/vendor/ocr).
  scraper.js supports sparse pages (<60 characters) or all pages, with page-boundary
  cancellation and book.source.ocrPages tracking. Embedded text stays the default.
- web/js/tutor.js stores only the model preference in examscribe.ollamaModel.
  Discovery and Practice explanations are opt-in via the local Ollama API. No grading changes.
- Verified adaptive and analytics tests, asset check, desktop server-only build on a spare
  port (existing 8123 server left running), Edge installability, offline navigation,
  synthetic two-page English scan cancellation and retry with three keys, and mocked Ollama
  via tests/distribution.cjs. Browser regression included all three native-text PDF fixtures.
- Follow up with interactive install and tray testing, a real local model and representative
  scanned books. Check OCR keys manually. Windows binary remains unsigned.

### 2026-12-24 | Cozy Bookstore phases 1 through 7

- Updated the shelf, setup, manager, quiz, results and history. Local covers work for custom books.
  Keep the original Mango photos out of Git. Follow the illustration notes in DESIGN.md.
- Rebuilt the unsigned portable executable and verified its assets and offline study flow in Edge.
  See Phase 7 in DESIGN.md for the checks and remaining test gaps. Main has not been merged.

### 2026-12-24 | Backend Phase 0

Chrome fixture sizing and mock sync tests passed. See BACKEND.md for measurements, commands and outstanding PostgreSQL, auth, policy and restore checks. No production integration yet.
Supabase connector verified examscribe-dev configuration. Temporary PostgreSQL sizing and row isolation checks passed. No migrations applied. See BACKEND.md for outstanding client and recovery tests.
Later in Phase 0, applied 20261224171840_phase0_sync_probe to examscribe-dev. tests/phase0-live.sql passed and rolled back. See BACKEND.md. No real testers enrolled.
Phase 0 email login and synthetic write verified. One approved tester has one result. Check count in a fresh browser session without saving again.
Phase 0 private browser read confirmed by user. Database recheck found one matching result. Next test live offline replay and retry handling.
Phase 0 offline/recovery tests passed in Chrome and development SQL. Authenticated HTTP replay and Storage remain pending. Restart the Python probe and follow Current gate in BACKEND.md. No Phase 1 migration or app changes.
Phase 0 retry confirmed. Development migration 20261224190334 and tests/phase1-foundation.sql passed. Phase 1 started. See BACKEND.md for remaining scope and Auth advisor warning.
Phase 1 migration 20261224190703 installed on examscribe-dev. Both Phase 1 SQL suites passed. See BACKEND.md for API contract and open work. No app integration yet.

### Phase 1 development foundation complete

Applied 20261224191300_study_enrollment_media_and_sync to examscribe-dev. Enrolled the single confirmed tester without copying probe data. All four Phase 1 SQL suites passed, including rollback, owner isolation, archive protection and 1,172-question pagination. See BACKEND.md for cursor rules and study-images paths. No production deployment or changes under web/. Phase 2 is browser authentication and session handling. Google OAuth, password recovery, real study-images transfers and end-to-end device sync still need verification.


### Backend Phase 2 development checkpoint

Simulated account flows, guest isolation and browser regressions passed in Chrome.
See BACKEND.md for live callback checks before Phase 3. Guest IndexedDB keeps its original
name and selection key. Enrolled users get separate storage per project and user.
Phase 3 will address durable local operations and explicit guest migration.

The development Google provider is enabled. The port 8123 redirect is allowlisted. Chrome passed the simulated cancel and retry flow. Live sign-in and recovery need separate checks.

Phase 2 Google callback passed with one enrolled Google identity. Email recovery remains a pre-release live check. Proceed to Phase 3 local persistence.

## Backend Phase 3

Storage upgrade and explicit guest copy passed in Chrome. Next connect library records to the development backend. Live recovery still needs a disposable email account.

## Backend Phase 4 development checkpoint

Phase 4 database migration applied and rollback checks passed. Chrome passed simulated two-browser sync and Phase 2, Phase 3, browser and distribution regressions. Live authenticated library check passed. The question and PNG matched and the probe was archived. No progress uploads or production deployment.

## Library check feedback

The test button shows Checking, Check passed or Retry library check. The Chrome test passed after the label change.

## Backend Phase 5

Completed history, profiles and bookmarks participate in Sync now. Phase 6 adds draft handoff and protects against stale sessions. No changes to login configuration.

## Backend Phase 6

Phase 6 manual resume passed Chrome simulation and hosted draft version checks. Browser and offline distribution tests passed. Do not promise background sync or automatic conflict resolution.

## Backend Phase 7

The live test now displays Check passed. Phase 7 UI tests and offline distribution passed. Next package static web assets separately from development probes.

## Backend Phase 8 packaging

Static web package built and tested locally. Public deployment still requires a hosting destination and explicit publication scope. The dev project is not a production designation. Remaining release checks include email recovery, physical-device handoff, storage lifecycle, backups and conflict resolution. See BACKEND.md.
