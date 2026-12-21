import { pathNameFromPath } from "@/shared/utils/pathName";

export function workspaceNameFromPath(path: string): string {
  return pathNameFromPath(path) || "project";
}
