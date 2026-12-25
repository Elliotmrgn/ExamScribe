# Offline English OCR

Bundled npm artifacts, verified against registry SHA-512 integrity values before extraction.

- tesseract.js 5.1.1, browser bundle and worker. See LICENSE.md and the two bundle notices.
- tesseract.js-core 5.1.1, non-SIMD LSTM WebAssembly build. See LICENSE.
- @tesseract.js-data/eng 1.0.0, 4.0.0_best_int/eng.traineddata.gz. English
  Tesseract trained data from https://github.com/naptha/tessdata and the
  Tesseract project, Apache 2.0 (see LICENSE). The npm wrapper declares MIT.

No language download, CDN or external OCR service is used.
