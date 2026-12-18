import { createContext } from "react";
import { browserDownload } from "@/shared/utils/browserDownload";

type SaveResult = { status: "started" | "saved" | "canceled" };
type SaveDiagram = (blob: Blob, options: { filename: string }) => SaveResult | Promise<SaveResult>;

// The app supplies its save bridge even for read-only previews. Standalone
// exports and the embedded chat element only have the browser download API.
export const DiagramSaveContext = createContext<SaveDiagram>(browserDownload);
