import { createContext, useContext } from "react";
import type { VisionThumbnailLookup } from "../lib/visionRecognizeDisplay";

const VisionThumbnailContext = createContext<VisionThumbnailLookup | null>(null);

export const VisionThumbnailProvider = VisionThumbnailContext.Provider;

export function useVisionThumbnails(): VisionThumbnailLookup | null {
  return useContext(VisionThumbnailContext);
}
