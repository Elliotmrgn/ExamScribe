---
name: ExamScribe
description: Light paper study workspace
colors:
  bg: "#faf8f2"
  panel: "#fffef9"
  raised: "#f2f0e8"
  border: "#d4d4c9"
  text: "#202f31"
  muted: "#56635f"
  accent: "#23578b"
  signal: "#137265"
  bad: "#a03730"
  good: "#17684b"
  warn: "#8f570a"
typography:
  heading:
    fontFamily: "Georgia, Times New Roman, serif"
    fontSize: "2.15rem"
    lineHeight: 1.22
    fontWeight: 400
  section:
    fontFamily: "Georgia, Times New Roman, serif"
    fontSize: "1.53rem"
    lineHeight: 1.35
    fontWeight: 400
  body:
    fontFamily: "Segoe UI, system-ui, sans-serif"
    fontSize: "15px"
    lineHeight: 1.5
    fontWeight: 400
  question:
    fontFamily: "Georgia, Times New Roman, serif"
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
# Design System: ExamScribe

## Overview

**Creative North Star: "The study workbook"**

Warm paper and dark type give the study workspace a quiet reading surface. Serif headings mark the sections of the book. Blue ink marks controls and green traces performance.

The dashboard keeps progress and quiz setup together. The quiz gives the prompt more room, with the same paper and ink colors.

**Key Characteristics:**

- Warm paper with fine rules
- Serif headings and prompts
- Tabular figures for comparing scores

## Colors

Use the shared palette in `web/paper.css`. Blue identifies primary actions and keyboard focus. Chart green traces scores and fills mastery bars. Pair correct, incorrect and warning colors with words or numbers.

## Typography

Use Georgia for bank titles, section headings and questions. Segoe UI carries the dashboard, labels and answers. Keep figures aligned with tabular numerals and allow long titles to wrap.

## Layout

The dashboard occupies 92% of the viewport up to 1200px. Leave a 5% gap between progress and the setup pane. At 950px, metrics wrap to two columns. At 760px, stack progress, setup and history. At 550px, reduce quiz padding. The navigation wraps at 380px.

## Elevation & Depth

Fine rules and slightly lighter paper separate areas. A small shadow identifies the selected quiz mode. The confirmation dialog floats above a dimmed quiz.

## Shapes

Use gently rounded controls and wider corners on the setup pane and quiz. Reserve fully rounded outlines for compact labels and switches.

## Components

- **Start quiz** sits beside the setup heading. Its blue darkens on hover. Disabled buttons dim.
- **Secondary buttons and inputs** share a pale fill and a fine rule. Keyboard focus uses a blue outline with a gap.
- **Question labels** group chapter, page and question numbers above the prompt.
- **Mastery bars** accompany numeric percentages. Keep the text visible when space is limited.

- **Question manager** keeps filters and search results beside the reading pane on desktop.
  On small screens the results list sits above the selected question. The active result
  uses the same blue tint as the selected bank. Review warnings use amber text on pale paper.

- **Study recommendation** sits between the progress totals and the score chart. Keep
  due, unseen and weak chapter counts together with one action to prepare the next set.
- **Exam profiles** use the existing setup pane. Place planned and available question counts
  beside each chapter weight, with profile save and delete controls below the settings.

## Do's and Don'ts

### Do:

- **Do** keep progress for the selected bank beside quiz setup on wide screens.
- **Do** show question coverage alongside chapter mastery.

### Don't:

- **Don't** use color alone to distinguish correct and incorrect answers.
- **Don't** display missing accuracy as a zero score.
