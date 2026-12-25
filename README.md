# ExamScribe — Practice Test Generator & Quiz App

ExamScribe turns PDF practice-test books into randomized quizzes. Pick a PDF of practice
questions, and the app extracts the questions, answers, explanations, and exhibit images,
stores them as a local question bank, and lets you take **Test** quizzes (grade at the end)
or **Practice** quizzes (instant feedback with explanations).

PDF parsing happens in your browser, and your question banks and
results are stored in your browser's IndexedDB. Optional explanations send the current question and answer context to a local Ollama service only when requested.

## Optional development accounts

Run `py -3 tools/serve.py` from the repository root and open http://127.0.0.1:8123/web/.
See BACKEND.md for public Supabase settings. Guest study works without them.
An approved account opens a separate local library. Sign out to return to guest data.
Use App tools > Sync now on both devices to transfer books, corrections and exhibits.
This manual development feature also syncs results, bookmarks and exam profiles. To resume on another device, return to the dashboard, sync on the first device, then sync on the second and choose Resume. Timers keep running while offline.
Export a full JSON backup before switching browsers or restoring an older backup.

## Features

- **PDF question scraping** — book-agnostic structural heuristics extract questions,
  lettered answers, explanations, chapter/exam structure, and exhibit images from practice
  test PDFs (works across different book formats).
- **Question banks** — scraped banks are cached locally; export a bank to a JSON backup and
  re-import it later on any machine. Questions without an answer key stay in backups
  and are excluded from quiz selection and bank totals.
- **Practice mode** — answer one question at a time with immediate correct/wrong feedback and
  the full explanation shown right away.
- **Test mode** — answer everything first, then get one final grade with a per-chapter
  breakdown and a review of every miss.
- **Quiz options** — adjustable length, shuffled order, and balanced selection that draws
  questions evenly from every chapter.
- **Results tracking** — every attempt is saved locally and listed on the home page.

## Getting Started

### Windows portable app

Open `bins/ExamScribe.exe` from a local build. The unsigned launcher uses Windows .NET Framework,
opens Edge or your default browser and serves the bundled app on 127.0.0.1:8123.
Use the tray menu to reopen or exit the server. A matching running server can be reused.
Keep the same browser profile and address to retain access to your banks. Export a full
backup before changing browsers, profiles or ports, or clearing site data.

### Offline study

Open **App tools** in a regular browser window and wait for **Ready for offline study**.
Use the install button when available or the browser's install menu. You can then reopen
the same address offline. To apply an update, close all ExamScribe windows and reopen
with the updated server running.

### Scans and optional explanations

- PDF import uses embedded text by default. Choose OCR for sparse pages in mixed books
  or every page for scans. English recognition runs locally and can be canceled between
  pages. Verify the imported questions and answer keys in Manage.
- For extra help, run Ollama with a local model on 127.0.0.1:11434 and allow the app's
  origin. In App tools, find and select a model. After answering in Practice, request
  an explanation. The prompt includes the question, choices, selection, key and source
  explanation. Generated text is temporary and never affects grading. Choose Off to disable.

### Running from source

#### Prerequisites

- Any modern browser (Chrome, Edge, Firefox)
- Python 3.x (only to run the local static file server)

### Run it locally

1. Clone the repository:
   ```
   git clone https://github.com/Elliotmrgn/ExamScribe.git
   cd ExamScribe
   ```
2. Start the local server from the repository root:
   ```
   python tools/serve.py
   ```
3. Open **http://127.0.0.1:8123/web/index.html** in your browser.

> Note: the URL ends in `index.html` (not `index.htm`), and the server must be started from
> this repository's root folder.

### Use it

1. **Add a question bank** — click *Browse for PDF…* (or drag one in) and pick a practice-test
   PDF. The app scrapes it and saves it as a bank. You can also *Import bank* to load a
   previously exported bank JSON.
2. **Configure the quiz** — choose Practice or Test mode, the number of questions, and whether
   to shuffle and/or balance across chapters.
3. **Start the quiz** and work through it.
4. **Review your results** — the score, per-chapter breakdown, and missed-question review
   appear at the end, and the attempt is saved under *Quiz history*.

### Study progress

The dashboard remembers the selected bank on this browser. It shows the last 12 quiz
scores and four measures for the selected bank.

- **Overall score** divides all correct answers by all graded questions across completed
  quizzes. Skips and unchecked answers count toward the denominator.
- **Coverage** counts each playable question once after you submit an answer.
- **First try** shows how often your first submitted answer was correct.
- **Accuracy** counts every submitted answer, including repeats.

**Chapter mastery** uses the latest submitted answer for each question you have tried.
Check coverage alongside mastery to see how much of a chapter the score represents.
Choose **Practice** on a chapter row to configure a quiz for that chapter.

Filter **Quiz history** by bank scope or mode. Open a result to review answers, show
only mistakes or retry misses. Review uses original choice letters, including for shuffled
quizzes. Legacy summaries still contribute to overall score and trends. They have no
individual answers for coverage, accuracy or mastery.

### Study controls

- Select a bank to pick chapters, practice bookmarks or resume your unfinished quiz.
  **Save & exit** waits for progress to save. Starting another quiz in that bank prompts
  before replacing the previous one. Flags last for one quiz. Bookmarks persist across quizzes.
- In Test mode, set a time limit in minutes or leave it at 0. Time continues while away.
  Tests submit at expiry while open, or on resuming an expired test.
- **Shuffle answer choices** is optional. Common order-dependent options keep their original
  positions. Feedback shows the original letter mapping for shuffled questions.
- **Retry misses** starts a practice quiz covering incorrect and skipped questions from
  a result with answer history. Select an exhibit to enlarge it.
- Use A–E to answer, arrows to navigate, F to flag, Shift+B to bookmark and Z for exhibits.
  Enter checks or advances when a button does not have focus.

### Adaptive practice

Choose **Set up practice** on the dashboard to prepare a recommended set. Check the
selection and length before starting. You can also choose a focus in **Quiz setup**.

- **Smart practice** prioritizes due misses, other due reviews and unseen material, then
  fills remaining slots from recent attempts. Weaker chapters come first within a group.
- **Due for review** includes only questions whose scheduled time has arrived.
- **Weak chapters** includes chapters below 80% based on the latest submitted answer to
  each current question version. Chapters without answers have no rating.
- **Unseen questions** includes playable questions with no submitted answer for this version.

A missed question returns after 10 minutes. Correct answers progress through intervals of
1, 3, 7, 14 and 30 days, then repeat every 30 days. Correct repeats before the due time
leave the current review date unchanged. Both quiz modes count on completion. Skips,
unchecked answers and older summaries without answer records do not change the schedule.
Editing a question starts its new version fresh. Historical scores remain unchanged.

### Exam profiles

In **Test**, choose a pass mark, duration, length, chapters and shuffle options.
Enable **Set chapter weights** to distribute questions by relative weight. For example,
weights 3 and 1 normally give a four-question test three questions from the first chapter
and one from the second. Counts preview the split. If a chapter runs out of questions,
remaining slots go to other selected chapters.

Name the profile and choose **Save profile**. Profiles belong to the current bank.
Loading one clears bookmarks-only and collection filters. The default pass mark is 70%.
Qualification uses the exact fraction correct before rounding. These settings are personal
practice targets and do not reproduce official exam scoring.

### Manage questions

Choose **Manage** on a bank to browse playable questions, search text, choices,
explanations and notes, or jump to a printed number like `#42`. Narrow the list by
chapter, collection, bookmark, last answer or unseen status.

- **Review issues** opens extraction warnings. **Missing answer key** includes
  explanation-only items, which remain out of quizzes until you supply a correct answer.
  Warnings are heuristic. Check the source PDF before changing an answer.
- **Edit question** lets you revise the prompt, choices, correct answers, explanation,
  chapter and PNG or JPEG exhibit. Check multiple choices for a multi-answer question.
  **Restore original** reverts the question while keeping notes and collection memberships.
- **My notes** appear after you check an answer in Practice mode. To create a collection,
  enter a name and save. Check that collection on additional questions, then select it
  in **Quiz setup**. Collections belong to one bank and disappear when empty.
- **Exclude from new quizzes** hides an item from future selections. Find it again
  with the **Excluded** filter.

Corrections apply to new quizzes. Saved quizzes and past results use the question version
they started with. Re-importing the same bank ID preserves local edits. Both bank exports
and full backups contain notes, corrections and previous versions, so share them carefully.

### Backups and history

Use **Export** for one question bank. Under **Full backup and restore**, choose
**Back up everything** to save all banks, exam profiles, bookmarks, unfinished quizzes, results and answer history to JSON.
**Restore full backup** replaces all stored study data in the current browser after confirmation.
Keep a backup before changing browsers, clearing site data or restoring an older file.

Existing banks upgrade automatically. Older summaries remain available. New completed
quizzes record each graded question and the answers selected. Each bank saves one unfinished quiz automatically. PDF.js and its worker are included locally, so imports work without internet access.

## Repository Layout

```
web/                  The web app (current)
  index.html          Home: banks, scraping, quiz settings, progress and history
  manage.html         Question browser, review and editing
  manage.css          Responsive question browser styles
  js/manage.js        Search, correction workflow, notes and collections
  js/questions.js     Question revisions, issue checks and chapter assignment
  quiz.html           Quiz runner (Practice & Test modes)
  js/scraper.js       PDF text extraction + question/answer/chapter matching
  dashboard.css       Responsive dashboard layout
  paper.css           Shared study workspace colors and fonts
  js/adaptive.js      Review scheduling, focus selection and weighted test allocation
  js/profiles.js      Bank-specific exam settings and distribution preview
  js/analytics.js     Progress and mastery calculations
  js/dashboard.js     Interactive chart, chapter practice and history review
  js/index.js         Home page actions and backup controls
  js/quiz.js          Quiz selection, navigation and results
  js/grading.js       Answer checks and attempt records
  js/banks.js         Question IDs and backup validation
  vendor/pdfjs/       PDF.js 4.10.38 and worker (Apache 2.0, see bundled LICENSE)
  js/store.js         IndexedDB persistence for banks and results
tools/serve.py        Local static server (python tools/serve.py)
Example PDFs/         Sample practice-test PDFs (git-ignored; not for distribution)
PROJECT_HANDOFF.md    Developer notes: architecture, known issues, session log
```

## Legacy

The original Python GUI desktop version (PySimpleGUI + PyMuPDF) was removed from the working
tree on 2026-12-23. It remains available in the git history (commits up to `bf0e6b3`) if you
ever need to recover it.

## Contributing

We welcome contributions! Feel free to open issues, submit pull requests, or suggest new
features and improvements.

## License

This project is licensed under the MIT License — see the [LICENSE](LICENSE) file for details.

## Contact

Questions or suggestions? Contact elliotmrgn@gmail.com.

Happy studying and practicing with ExamScribe!
## Building and checking distribution

After editing web files, run `python desktop/build.py --assets-only` to refresh
`web/assets.js` and `python desktop/build.py --check` to verify it. On Windows,
`python desktop/build.py` refreshes assets and compiles the portable executable with
the .NET Framework C# compiler. Generated binaries stay outside Git.

With Edge, playwright-core and the server available, run `node tests/distribution.cjs`.
Set PLAYWRIGHT_CORE to the package path if installed outside the project and
EXAMSCRIBE_URL to the server's /web/ URL when using a custom port.

## Backend Phase 3

Signed-in testers can use App tools > Copy guest library on the browser that holds their guest books. This requires an empty account library and leaves guest data untouched.

## Backend Phase 8 packaging

Run `py -3 desktop/build_web.py --dev` to create bins/ExamScribe-web-dev.zip using the local public development settings. Run `py -3 tests/phase8.py` with playwright-core and Chrome installed to verify the extracted site. See BACKEND.md before publishing.
