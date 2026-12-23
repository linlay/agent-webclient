export function getPdfWorkerSrc(): string {
  return new URL(
    // Desktop's Electron runtime also needs the worker's compatibility polyfills.
    "pdfjs-dist/legacy/build/pdf.worker.min.mjs",
    import.meta.url,
  ).toString();
}
