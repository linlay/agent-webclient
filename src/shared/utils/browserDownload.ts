import { t } from "@/shared/i18n";

/** Standalone HTML exports can download a Blob without the application or a host bridge. */
export function browserDownload(blob: Blob, { filename }: { filename: string }): { status: "started" } {
  if (typeof document === "undefined" || typeof URL?.createObjectURL !== "function") {
    throw new Error(t("api.fileDownloadUnsupported"));
  }
  const anchor = document.createElement("a");
  const url = URL.createObjectURL(blob);
  try {
    anchor.href = url;
    anchor.download = filename;
    anchor.rel = "noopener";
    document.body.appendChild(anchor);
    anchor.click();
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 0);
    document.body.removeChild(anchor);
  }
  return { status: "started" };
}
