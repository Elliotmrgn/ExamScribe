---
name: ExamScribe
description: Cozy Bookstore study workspace
colors:
  bg: "#faf5eb"
  panel: "#fffcf5"
  raised: "#f2ebdc"
  border: "#d5cbb8"
  text: "#292d28"
  muted: "#59594e"
  accent: "#203b26"
  signal: "#386344"
  bad: "#a44236"
  good: "#17684b"
  rust: "#b74724"
  ochre: "#d99b32"
  sage: "#a6b59a"
  selected: "#f9e9cf"
  warn: "#8f570a"
typography:
  heading:
    fontFamily: "Lora, Georgia, Times New Roman, serif"
    fontSize: "2.15rem"
    lineHeight: 1.22
    fontWeight: 600
  section:
    fontFamily: "Lora, Georgia, Times New Roman, serif"
    fontSize: "1.53rem"
    lineHeight: 1.35
    fontWeight: 600
  body:
    fontFamily: "Source Sans 3, Segoe UI, system-ui, sans-serif"
    fontSize: "15px"
    lineHeight: 1.5
    fontWeight: 400
  question:
    fontFamily: "Source Sans 3, Segoe UI, system-ui, sans-serif"
    fontSize: "19px"
    lineHeight: 1.55
    fontWeight: 400
rounded:
  control: "7px"
  pane: "12px"
  quiz: "14px"
spacing:
  gap: "10px"
  inset: "22px"
components:
  start:
    backgroundColor: "{colors.accent}"
    textColor: "#ffffff"
    padding: "9px 18px"
    rounded: "{rounded.control}"
  secondary:
    backgroundColor: "{colors.raised}"
    textColor: "{colors.text}"
    padding: "8px 12px"
    rounded: "{rounded.control}"
  minutes:
    backgroundColor: "{colors.raised}"
    rounded: "{rounded.control}"
    width: "84px"
  chip:
    backgroundColor: "{colors.raised}"
    textColor: "{colors.muted}"
    padding: "4px 10px"
  meter:
    backgroundColor: "{colors.border}"
    height: "7px"
---
# ExamScribe | The Cozy Bookstore

## Handoff | 2026-12-24

Phases 1 through 7 are in place on `design/cozy-bookstore`. Main was the starting point at `655c7dd`. The original workspace had read-only Git metadata. It can still show these edits on local main. Compare with the remote design branch before continuing or committing locally.

**Goal** A student cramming for an exam should be able to resume a session or find PDF import within ten seconds. Use the first, light bookstore mockup. Keep the reading area quiet and reserve illustrations for breaks between tasks.

### Delivered

- Shared palette, type stacks, paper grain, selection, focus and annotation styles in `web/paper.css`. Dashboard, manager, quiz and install theme use these foundations. Quiz and grading logic remain unchanged.
- Variable fonts from google/fonts under ofl/lora, ofl/sourcesans3 and ofl/caveat. Each local family includes OFL.txt. The build now hashes TTF files as binary and the Windows launcher serves font/ttf. Regenerate with `python desktop/build.py --assets-only` after web edits.
- The home hero uses a transparent illustration. Mango has a broad white blaze, pink nose, white paws and pale buff tabby patches with a ringed tail. Keep this likeness for future poses. Exclude reference photos and identification tags from the repository.

![Mango sleeping on vintage books beside a mug and pothos](web/art/mango.png)

### Phase 1 verification at the time

- `python desktop/build.py --check` and `git diff --check` passed. Headless Edge loaded all three font faces and decoded the PNG locally. Static page shells showed no horizontal overflow at 504 and 1250 CSS pixels.
- Node and Playwright were unavailable. Still test populated banks, keyboard focus, 375px screens, offline reload and the rebuilt Windows executable. Existing binaries have not been refreshed. Check the roughly 3 MB PNG cost before adding more poses.
### Approved illustration direction | Cozy Ink

Use Mango in `web/art/mango.png` as the model for all future poses and spot art. Use rounded pine outlines, white space, pale apricot markings, sage, terracotta and small golden accents. Use light print dots in shadow areas only. Avoid dense fur rendering. Keep active quiz pages quiet. The results page now uses reading and celebration poses.

The shelf uses original inline SVGs in `web/js/covers.js`. The saved bank ID picks one of six paper colors. Title keywords can select network, key or cloud art. Other titles deterministically select a sprout, mug, landscape, moon or open book. This works entirely locally and does not require a catalog, ISBN or inference. Designs can repeat. Keep titles as text nodes, with up to three lines on the cover and the full name beneath. A renamed title or a new bank ID may change the design.

Edge smoke checks at 1150 and 510 pixels covered five synthetic books, reversed order, shelf expansion, shared title prefixes, Japanese and long titles. No horizontal page overflow. The screenshot below predates Cozy Ink.

### Phase 2 | Home screen and navigation

![Edge desktop preview with synthetic study data](docs/cozy-bookstore.png)

- The header opens the existing PDF picker. More import options leads to OCR, JSON and backup controls. With no saved books, My books also leads to import.
- The selected bank drives the hero, coverage, answer accuracy and quiz scores. A draft exposes Resume or Grade expired test. Start a new quiz jumps to the existing setup form. Mango is decorative and stays below the actions on phones.
- The shelf shows three books initially. View all expands in place. The ribbon and pressed state identify selection. The full name appears below. Selection moves focus to the study actions.
- Desktop uses a two-column shelf and progress spread. At 760px and below the layout stacks, with setup before the detailed metrics. Keep title wrapping and the separate mobile navigation row.
- Files to start with are `web/index.html`, `web/dashboard.css`, `web/js/index.js` and `web/js/dashboard.js`. Refresh `web/assets.js` after edits.

### Phase 2 checks and remaining work

- Reviewed Edge renders at 1280px and in a 390px frame using an isolated temporary profile and synthetic data. Fixed a stranded tools icon and a hard-to-find fourth book. Tested the empty state, picker trigger with a stub, draft visibility, expansion, bank selection, a long filename, missing accuracy, setup navigation, 12 score points and history filtering.
- Full Playwright regression, actual PDF import, resuming through grading, offline reload and a fresh portable build still need verification. The screenshot uses sample scores. It is outside the packaged web assets.
### Phase 3 | Library and import

- Search matches filenames without regard to case and treats underscores as spaces. Searching includes hidden books. Collapsing shows the selected book and two others. Add a book jumps to PDF, OCR, JSON and full backup controls.
- Customize cover opens a native dialog with a live preview, six named paper colors and eight illustrations. Cancel discards the preview. Use automatic cover followed by Save cover removes the override.
- The optional book.cover stores color and motif values. Only built-in choices render. IndexedDB updates preserve the question revision, shelf order, draft and bookmarks. Single-book exports and full backups include overrides. Cover changes are excluded from the JSON bank identifier. Local overrides take priority on duplicate imports.
- The second Mango pose in web/art/reading.png marks the drop area. Keep the header shortcut for direct file selection. Recognition controls and competing import buttons disable while parsing.
- Edge checks in temporary profiles at 990px and 510px covered filtering, expanding and collapsing with a later selection, customization across reload, draft retention, stale editor writes, single-bank import and full backup restoration. A separate Security+ sample PDF import produced 993 available questions across five chapters.
- Remaining checks include the full Playwright suite (new cases in tests/browser.cjs), scanned-page OCR, phone hardware and rebuilding the portable executable. Quiz setup moved out of the import sidebar in Phase 4.

### Phase 4 | Quiz setup

- The Start a new quiz link targets a full-width setup section above Study details. Change book returns to the shelf. Keep the selected filename visible and wrap it on phones.
- Practice shows selection strategies. Test shows timing, pass mark, profiles and optional chapter weights. Both modes keep chapter selection, bookmark and collection filters, and the length slider. Order and shuffling and profile editing are native disclosures. The profile selector remains visible in Test.
- Shortcuts for 10, 20 and 50 appear below the current pool limit. All selects the current maximum. The live summary uses the effective length and test settings. An empty pool disables Start quiz. Checked chapter totals reflect available items after collection and bookmark filters. Unchecked chapters retain their full counts.
- At 760px and below the columns stack. On small screens at least 600px tall the summary and start action stay at the bottom of the viewport while scrolling the setup section.
- Headless Edge checks with synthetic data covered Practice and Test launches, length presets, empty chapter and bookmark filters, shuffling, weighted distribution, saving and loading a timed profile, and 390px layout. Run the complete browser suite when Node and Playwright are available. Physical phone testing and portable rebuild remain outstanding.
- Files changed include web/index.html, web/dashboard.css, web/js/index.js, web/js/profiles.js and tests/browser.cjs. Refresh web/assets.js after web changes. Phase 5 focuses on the active quiz and feedback experience.

### Phase 5 | Active Practice and Test

- The question page uses Source Sans 3 for prompts and answers, a Lora heading and a small source reference. Reserve Mango illustrations for breaks between tasks. Save and exit, mode and the timer or practice score stay in the header.
- Practice locks checked choices and adds explicit verdicts beside the answers. Notes and explanations sit below the choices. Multi-answer practice waits for Check answers. Test choices stay editable with no correctness cues until submission.
- The progress bar counts checked Practice questions or Test questions with a selection. The heading shows position separately. The question grid moves below the prompt at 900px. It stays visible while scrolling on taller desktop screens.
- Native answer and navigator buttons support keyboard focus. Letter shortcuts follow displayed answer order. Shift+F flags even when F is a choice. Shift+B bookmarks, arrows navigate, Z opens the exhibit and Enter activates a focused control or checks/advances. The test confirmation dialog defaults to Keep working.
- Edge smoke tests used synthetic CCNA questions at 1100px and a 390px frame. Checked feedback, score concealment, changing Test answers, flags, bookmarks, navigation, multiple answers, canceling and accepting an incomplete test and saving the grade. Full Playwright, physical devices, Ollama, timed expiry and the Windows rebuild remain unverified in this phase.
- Main files are web/quiz.html, web/quiz.css and web/js/quiz.js. The shared quiz base remains in quiz.html. Results styling is in review.css.

### Phase 6 | Results, history and review

- After submission, show the score, correct count, pass mark when applicable, save status and chapter scores. Use the waving Mango in web/art/celebrate.png on a perfect run or a passed test. Otherwise show the reading pose. Practice has no pass mark. Keep Retry misses hidden until a non-perfect result saves.
- web/js/review.js and web/review.css are shared by the quiz and dashboard. The immediate review starts with misses when available. The history view starts with all questions. Both distinguish skipped, unchecked and incorrect answers, include full prompts and explanations, and show exhibits when present.
- While the session is available, translate original choice keys to the displayed letters and include a mapping for book explanations. History uses original keys and the recorded question revision. Older summaries do not gain invented attempts. A missing question keeps its saved answer keys.
- Edge checks with temporary profiles covered 80% and perfect scores, chapter percentages, missed and skipped items, switching review filters, shuffled labels in both views, a four-question retry, missing questions, revisions, legacy summaries and the 390px layout. Added Playwright assertions to tests/browser.cjs. The full suite has not run here.

### Phase 7 | Final polish and Windows build

- Use one Tab stop for the question list. Left and right browse, Home and End reach the boundaries, and Enter jumps. The current question keeps its place until activation. The list reuses its buttons and updates the previous and current questions. Answered test questions have an underline. Practice retains symbols for correct and incorrect answers.
- Shelf actions are grouped by book title. Counts use singular and plural forms. The manager shares the open-book mark, wraps long names and marks the selected row with a bar and heavier text.
- Rebuild with `python desktop/build.py` and verify with `python desktop/build.py --check`. The unsigned local output is `bins/ExamScribe.exe`. The executable stays out of Git. Exit an older tray instance before opening the new build. Keep the same browser profile and normal launcher address to retain access to local study data.

#### Final checks

- The build check and whitespace check passed. All 51 web files served by the executable on a temporary port matched the workspace. In an isolated Edge profile, a loopback proxy stopped serving assets after the executable exited. The app reloaded from its service worker with its fonts and Mango, then ran OCR, Practice, save, resume and question management offline.
- A synthetic two-page scan triggered the OCR suggestion, canceled cleanly and imported on retry with answer keys A, B and C. A mock local tutor returned a long unbroken explanation. No horizontal page overflow appeared at 320, 375, 390, 760, 768, 900 or 1280 CSS pixels across the empty and populated shelf, cover editor, weighted setup, Practice and manager.
- Three local text PDFs produced 1,172, 959 and 993 playable questions. A synthetic 1,200-question session exercised keyboard browsing, jumping to the last question and answering with the original buttons intact. Practice and Test results, mobile results, and timed expiry with a simulated clock passed. Adaptive and analytics assertions ran in Edge with a browser assertion shim.
- Node and Playwright were unavailable here. Run the full suites in the project handoff on a machine with those dependencies. New assertions in `tests/browser.cjs` cover keyboard navigation. Physical devices, screen readers, interactive installation and tray behavior, real Ollama inference and representative scanned books still need hands-on checks. Time a first-time student's path to import or resume against the ten-second goal before claiming it.

## Color and type

Forest green anchors titles and primary actions. Rust marks focus and editorial accents. Ochre underlines and sage details are decorative. Preserve words or symbols for grading states. Keep paper grain outside solid reading panels.

Use Lora for headings and Source Sans 3 for questions, answers and controls. Reserve Caveat for short optional notes using `.annotation`. Use `.pencil-line` sparingly. Keep tabular figures and allow long titles to wrap.

## Existing layout and behavior to preserve

The dashboard occupies 92% of the viewport up to 1200px. Keep setup above the detailed analytics and import pane. At 950px, metrics wrap to two columns. At 760px, stack the two setup columns. At 550px, reduce quiz padding. The home navigation uses two rows at 760px and below.

## Elevation & Depth

Fine rules and slightly lighter paper separate areas. A small shadow identifies the selected quiz mode. The confirmation dialog floats above a dimmed quiz.

## Shapes

Use gently rounded controls and wider corners on the setup pane and quiz. Reserve fully rounded outlines for compact labels and switches.

## Components

- **Start quiz** sits beside the live session summary. Its green darkens on hover. Disabled buttons dim.
- **Secondary buttons and inputs** share a pale fill and a fine rule. Keyboard focus uses a rust outline with a gap.
- **Question labels** group chapter, page and question numbers above the prompt.
- **Mastery bars** accompany numeric percentages. Keep the text visible when space is limited.

- **Question manager** keeps filters and search results beside the reading pane on desktop.
  On small screens the results list sits above the selected question. The active result
  uses the same warm tint as the selected bank. Review warnings use amber text on pale paper.

- **Study recommendation** sits between the progress totals and the score chart. Keep
  due, unseen and weak chapter counts together with one action to prepare the next set.
- **Exam profiles** use the existing setup pane. Place planned and available question counts
  beside each chapter weight, with profile save and delete controls below the settings.

## Do's and Don'ts

### Do:

- **Do** keep progress for the selected bank beside the bookshelf on wide screens.
- **Do** show question coverage alongside chapter mastery.

### Don't:

- **Don't** use color alone to distinguish correct and incorrect answers.
- **Don't** display missing accuracy as a zero score.


## Account page

Keep sign-in optional in the dashboard header. Use the existing paper, serif headings
and reading Mango illustration. Explain approval separately from email confirmation.
Show where data is stored so an empty account library does not imply lost guest data.

## Backend Phase 4 development checkpoint

Keep manual cloud sync beside guest copy in App tools. Confirm the destination and archive behavior before transfer. Report counts and failures in a live status region. Keep guest study independent of the network.

## Backend Phase 7

Use a short sync status above the dashboard and a link to App tools. The local test names each button state, including missing sign-in, progress, retry and completion. The account email is visible before upload.

## Dashboard rendering

Use the baked 160px paper tile for grain. Reserve layout space for both dashboard illustrations and use the 216px reading thumbnail in the import area. Keep the large original for other views.
