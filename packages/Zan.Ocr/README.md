# Zan.Ocr

Cross-platform optical character recognition (OCR) library for Zan.

## Features
- **Structured Results**: `OcrResult`, `OcrTextBlock`, `OcrRect` with confidence filtering and average confidence scoring.
- **Cross-Platform Engine**: `PlatformOcrEngine` with macOS `Vision.framework` probe and shell-free `tesseract` TSV invocation (`ParseTesseractTsv`) across macOS, Linux, and Windows.
- **High-Level Client**: `OcrClient` with `RecognizeFile`, `ExtractText`, and `ListLanguages`.
- **Testing**: `Zan.Ocr.Testing.MockOcrEngine` for deterministic offline testing.
