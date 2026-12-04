# Sermon Prep Worksheet

A fill-in app for a fillable sermon prep PDF. You open **your own copy** of the PDF; the app reads its fields and prompts in your browser. The PDF is not included in this repository and is never uploaded.

## Use it
1. Open the app and tap **Choose PDF**. Later, **Add PDF** adds more.
2. Type in fillable PDFs; answers save automatically. PDFs without fields can be read and downloaded, not typed on.
3. **Saved** switches between everything you have kept. **New blank copy** starts another of the same PDF without touching the first.
4. **Save as PDF** shows four styles with previews: printer friendly, pretty printed, visual/screen (cream), and plain text (12 pt Times New Roman).

- **Rename**, **Download original** and **Delete** act on the item showing. **Delete** and **Reset all** ask first.
- Checkboxes on pages that say to cross items out cycle: kept, crossed out, unmarked.
- Not supported: signatures, XFA forms, password-protected PDFs.

Part of Sermon Planner. It has its own storage and does not read or change the planner's data.

## Notes
- Data lives only in this browser on this device. Clearing site data erases it, so save a PDF of anything you want to keep.
- Bundles [PDF.js](https://mozilla.github.io/pdf.js/) 3.11.174 (Apache 2.0, see `vendor/PDFJS-LICENSE.txt`). The app opens PDFs with `isEvalSupported: false`, which blocks a known script-injection flaw in that version. Keep that setting, and only open PDFs you trust.
- Respect the rights of whoever made your PDF.
