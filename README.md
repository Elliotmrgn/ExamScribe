# ExamScribe — Practice Test Generator & Quiz App

ExamScribe turns PDF practice-test books into randomized quizzes. Pick a PDF of practice
questions, and the app extracts the questions, answers, explanations, and exhibit images,
stores them as a local question bank, and lets you take **Test** quizzes (grade at the end)
or **Practice** quizzes (instant feedback with explanations).

Everything runs locally — PDF parsing happens in your browser, and your question banks and
results are stored in your browser's IndexedDB. No data leaves your machine.

## Features

- **PDF question scraping** — book-agnostic structural heuristics extract questions,
  lettered answers, explanations, chapter/exam structure, and exhibit images from practice
  test PDFs (works across different book formats).
- **Question banks** — scraped banks are cached locally; export a bank to a JSON backup and
  re-import it later on any machine.
- **Practice mode** — answer one question at a time with immediate correct/wrong feedback and
  the full explanation shown right away.
- **Test mode** — answer everything first, then get one final grade with a per-chapter
  breakdown and a review of every miss.
- **Quiz options** — adjustable length, shuffled order, and balanced selection that draws
  questions evenly from every chapter.
- **Results tracking** — every attempt is saved locally and listed on the home page.

## Getting Started

### Prerequisites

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
   PDF. The app scrapes it and saves it as a bank. You can also *Import Backup* to load a
   previously exported bank JSON.
2. **Configure the quiz** — choose Practice or Test mode, the number of questions, and whether
   to shuffle and/or balance across chapters.
3. **Start the quiz** and work through it.
4. **Review your results** — the score, per-chapter breakdown, and missed-question review
   appear at the end, and the attempt is saved under *Recent results*.

## Repository Layout

```
web/                  The web app (current)
  index.html          Home: banks, scraping, quiz settings, recent results
  quiz.html           Quiz runner (Practice & Test modes)
  js/scraper.js       PDF text extraction + question/answer/chapter matching
  js/store.js         IndexedDB persistence for banks and results
tools/serve.py        Local static server (python tools/serve.py)
Example PDFs/         Sample practice-test PDFs (git-ignored; not for distribution)
exam_scribe.py        Legacy Python GUI app (see below)
PROJECT_HANDOFF.md    Developer notes: architecture, known issues, session log
```

## Legacy: Python GUI App

The original desktop version of ExamScribe (PySimpleGUI + PyMuPDF) still lives in the
repository root (`exam_scribe.py`, `Book.py`, `Chapter.py`, `GUI_windows.py`). It requires:

```
pip install PyMuPDF PySimpleGUI
python exam_scribe.py
```

It stores scraped data as local binary files. The web app in `web/` supersedes it and is the
actively developed version.

## Contributing

We welcome contributions! Feel free to open issues, submit pull requests, or suggest new
features and improvements.

## License

This project is licensed under the MIT License — see the [LICENSE](LICENSE) file for details.

## Contact

Questions or suggestions? Contact elliotmrgn@gmail.com.

Happy studying and practicing with ExamScribe!