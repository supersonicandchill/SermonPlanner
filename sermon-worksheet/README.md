# Sermon Prep Worksheet

A fill-in app for a fillable sermon prep PDF. You open **your own copy** of the PDF; the app reads its fields and prompts in your browser. The PDF is not included in this repository and is never uploaded.

## Use it
1. Open the app and tap **Choose PDF**.
2. Type. Answers save automatically in this browser.
3. **Save as PDF** shows four styles with previews:
   1. Printer friendly
   2. Pretty printed (original pages)
   3. Visual / screen (cream)
   4. Plain text (12 pt Times New Roman)
4. Pick **Save as PDF** in the print window.

- **Clear** empties one answer. Checklist items cycle: kept, crossed out, unmarked.
- **New sermon** deletes the answers and keeps the PDF.
- **Reset** deletes the answers and the stored PDF. Both ask first.

Part of Sermon Planner. It has its own storage and does not read or change the planner's data.

## Notes
- Data lives only in this browser on this device. Clearing site data erases it, so save a PDF of anything you want to keep.
- Bundles [PDF.js](https://mozilla.github.io/pdf.js/) 3.11.174 (Apache 2.0, see `vendor/PDFJS-LICENSE.txt`). The app opens PDFs with `isEvalSupported: false`, which blocks a known script-injection flaw in that version. Keep that setting, and only open PDFs you trust.
- Respect the rights of whoever made your PDF.
