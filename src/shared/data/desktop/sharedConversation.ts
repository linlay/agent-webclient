import { SHARED_CONVERSATION_GLOBAL, type SharedConversationBridge } from "@/shared/contracts/generated/agentWebclientBridge";

export async function readSharedConversationContext() {
  const bridge = (window as Window & { [SHARED_CONVERSATION_GLOBAL]?: SharedConversationBridge })[SHARED_CONVERSATION_GLOBAL];
  if (!bridge) throw new Error("Shared conversation bridge unavailable");
  return bridge.readSharedConversationContext();
}
