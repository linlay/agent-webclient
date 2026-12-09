import { getMaterialIconSymbolId, type MaterialIconName } from "@/shared/icons/material/registry";

export function getMaterialIconHref(name: MaterialIconName): string {
  return `#${getMaterialIconSymbolId(name)}`;
}
