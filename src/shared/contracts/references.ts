export function readReferenceUrl(value: unknown): string {
  if (typeof value !== "string" || !/^https?:\/\/[^/]/iu.test(value) ||
      /[\s\u0000-\u001f\u007f\\<>"\x60]/u.test(value) || new TextEncoder().encode(value).length > 4096) {
    return "";
  }
  try {
    const parsed = new URL(value);
    const authority = value.slice(value.indexOf("://") + 3).split(/[/?#]/u, 1)[0];
    return parsed.hostname && !authority.includes("@") ? value : "";
  } catch {
    return "";
  }
}

export function hasUrlReference(references: readonly unknown[]): boolean {
  return references.some(reference => Boolean(reference && typeof reference === "object" &&
    "type" in reference && reference.type === "url"));
}

export function isSpaceDocumentReference(ref: unknown): ref is {type: "space_document"; id?: unknown; name?: unknown} {
  return Boolean(ref && typeof ref === "object" && "type" in ref && ref.type === "space_document");
}

// Historical cards can still navigate by node. Sending a new query always
// requires the current Desktop pick binding.
export function isSpaceDocumentPreviewId(id: unknown): id is string {
  if (typeof id !== "string") return false;
  const parts = /^docx:proj:([1-9]\d{0,15}):node:([1-9]\d{0,15}):rev:([1-9]\d{0,15})(?::pick:[0-9a-f]{32})?$/u.exec(id);
  return Boolean(parts && parts.slice(1).every(part => Number.isSafeInteger(Number(part))));
}

export function isSpaceDocumentId(id: unknown): id is string {
  return isSpaceDocumentPreviewId(id) && id.includes(":pick:");
}

/** Identity for replacing a draft selection only. All operations use the full locator. */
export function spaceDocumentNodeKey(id: unknown): string | undefined {
  return isSpaceDocumentId(id) ? id.slice(0, id.indexOf(":rev:")) : undefined;
}

export function isSpaceDocumentName(name: unknown): name is string {
  return typeof name === "string" && !!name.trim() && !/[\\/\p{Cc}]/u.test(name) &&
    new Blob([name]).size <= 1024;
}

export type ResourceReferenceType = "skill" | "kbase" | "chat";
export function referenceIds(references: unknown, type: ResourceReferenceType): string[] {
 if (!Array.isArray(references)) return [];
 const seen = new Set<string>();
 return references.flatMap(ref => {
  if (!ref || typeof ref !== "object" || ref.type !== type || typeof ref.id !== "string") return [];
  const id = type === "skill" ? ref.id.trim().toLowerCase() : ref.id.trim();
  if (!id || seen.has(id)) return []; seen.add(id); return [id];
 });
}
export function queryReferences(references: unknown): unknown[] {
 return normalizeReferences(references, false);
}

// A chat title helps identify a removable draft chip. Only the ID goes on the wire.
export function draftReferences(references: unknown): unknown[] {
 return normalizeReferences(references, true);
}

function normalizeReferences(references: unknown, preserveChatName: boolean): unknown[] {
 if (!Array.isArray(references)) return [];
 const seen = new Set<string>();
 return references.flatMap(ref => {
  if (!ref || typeof ref !== "object" || ref.type === "site") return [];
  // Display metadata stays in the draft. Only the versioned locator and file
  // name go on the wire, never a path, a download URL or a permission grant.
  if (isSpaceDocumentReference(ref)) return [{ type: ref.type, id: ref.id, name: ref.name }];
  if (ref.type === "url") {
   const url = readReferenceUrl(ref.url);
   if (!url || seen.has(`url:${url}`)) return [];
   seen.add(`url:${url}`);
   return [{ type: "url", url }];
  }
  if (!["skill", "kbase", "chat"].includes(ref.type)) return [ref];
  if (typeof ref.id !== "string" || !ref.id.trim()) return [];
  const id = ref.type === "skill" ? ref.id.trim().toLowerCase() : ref.id.trim();
  const identity = `${ref.type}:${id}`; if (seen.has(identity)) return [];seen.add(identity);
  if (preserveChatName && ref.type === "chat" && typeof ref.name === "string") {
   return [{type: ref.type, id, name: ref.name}];
  }
  return [{type: ref.type, id}];
 });
}
