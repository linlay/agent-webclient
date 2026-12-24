import {
  createAgent,
  getAdminAgentCreationDefaults,
  deleteAgent,
  getAgent,
  updateAgentName,
  type AgentDetailResponse,
} from "@/shared/data";

export async function loadAgentCopyDetail(
  agentKey: string,
): Promise<AgentDetailResponse> {
  const response = await getAgent(agentKey);
  return response.data;
}

export async function renameManagedAgent(
  agentKey: string,
  name: string,
): Promise<void> {
  await updateAgentName({ key: agentKey, name });
}

export async function deleteManagedAgent(agentKey: string): Promise<void> {
  await deleteAgent({ key: agentKey });
}

export async function loadBotCreationModels() {
  const { data } = await getAdminAgentCreationDefaults();
  const bot = data.types.find(item => item.key === "bot" && item.mode === "BOT" && item.available);
  if (!bot || !data.models.length) return null;
  const selected = bot.defaultModelAvailable && bot.defaultModelKey ? bot.defaultModelKey : data.models[0].key;
  return { models: data.models, selected };
}

export async function createManagedBot(name: string, modelKey: string): Promise<string> {
  const response = await createAgent({ definition: { mode: "BOT", name: name.trim(), modelConfig: { modelKey } } });
  return response.data.key;
}
