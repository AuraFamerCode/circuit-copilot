# Local datasheet reader assets

Numi bundles the following open-source components for offline datasheet reading:

- Tesseract.js 6.0.1 and Tesseract.js Core 6.1.2 — Apache-2.0.
- English `tessdata_fast` OCR data — Apache-2.0.
- Mozilla PDF.js 4.10.38 — Apache-2.0.

Their license and notice files are kept beside these assets. The English fast model is about 1.9 MB compressed. PDF text is extracted directly; the OCR engine and model load only when a scan or image needs recognition. OCR runs in one browser worker and is limited to eight chosen pages per PDF. Uploaded documents and extracted text are processed in the browser and are not saved or sent to a server.
