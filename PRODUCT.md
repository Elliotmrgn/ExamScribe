# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Certification candidates studying from practice-test PDFs on their own device.

## Product Purpose

ExamScribe turns a practice-test book into a reusable question bank. Returning learners
need to see their progress for the selected bank and configure a quiz alongside it.
They can review individual mistakes and practice a chapter or retry missed questions.

## Operating Context

The app runs locally in a browser. Banks, unfinished quizzes and results are stored
in IndexedDB. Support desktop and mobile layouts, keyboard navigation and local backups.

## Capabilities and Constraints

The scraper targets practice tests. Questions with no usable answer remain in the source
bank for later correction and never count toward quiz coverage. Legacy scores may lack
question details. Do not fabricate missing history or require external services.

## Brand Commitments

The user requested a light, paper-like study workspace.


## Optional accounts in development

Guest study remains available offline. Approved users can edit a display name.
Signing out preserves the account library and returns to the guest library.
Use manual sync for books, results, profiles and bookmarks. Keep a JSON backup before switching browsers.
