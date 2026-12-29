import { linkRequest, parseRemoteIdentity } from "@/shared/data/api/linkIdentity";
import { buildResourceUrl, chatAliasToResourceKey } from "@/shared/data/api/resources/urls";
import { CHAT_FILE_ALIAS, hasFileAlias } from "@/shared/utils/fileAddress";
import type { TimelineNode } from "./timelineState";
export interface QueryResendSnapshot { references: unknown[] }
export function queryResendSnapshot(node: Pick<TimelineNode, "references">): QueryResendSnapshot {
 return {references: JSON.parse(JSON.stringify(node.references || []))};
}

// Relative @chat files belong to the source Chat, even when resend allocates a new one.
export function referencesForNewChat(references: unknown[], sourceChatId: string, agentKey = ""): unknown[] {
 const owner = parseRemoteIdentity(sourceChatId);
 let checked = false;
 const assertDevice = () => {
  if (checked) return;
  checked = true;
  const {targetDeviceId} = linkRequest({chatId: sourceChatId, agentKey});
  if (targetDeviceId && (!owner || !agentKey)) throw new Error("Invalid attachment source");
 };
 return references.map(reference => {
  if (!reference || typeof reference !== "object") return reference;
  const ref = reference as Record<string,unknown>;
  if (ref.type === "url") return {type: "url", url: ref.url};
  if (["skill","kbase","chat","selection"].includes(String(ref.type)) || typeof ref.url !== "string") return ref;
  const raw = ref.url.trim();
  if (!raw || /^[a-z][a-z\d+.-]*:/i.test(raw)) return ref;
  assertDevice();
  if (raw.startsWith("/") || (!hasFileAlias(raw, CHAT_FILE_ALIAS) && raw.startsWith("@"))) return ref;
  const key = chatAliasToResourceKey(raw, { allowBare: true });
  if (!sourceChatId || !key) throw new Error("Invalid attachment source");
  const {path: _path, ...rest} = ref;
  return {...rest,url:buildResourceUrl(`${owner?.id ?? sourceChatId}/${key}`)};
 });
}
