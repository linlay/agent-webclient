// Exercise the full mobile shell with isolated fixtures; never send a Run.
export * from "../src/shared/data/api/routedClient";
export { getAgents, getAgent, getAgentOrder } from "../src/shared/data/api/requests/agents";
export { getChats, getChat, getChatOrder, searchGlobal } from "../src/shared/data/api/requests/chats";

const modelOptions = {
  models: [
    { key: 'demo-model', name: '示例模型', provider: 'demo', serviceTiers: ['STANDARD', 'FAST'] },
    { key: 'long-model', name: '一个名称较长的模型用于验证手机菜单不会溢出屏幕', provider: 'example-provider' },
  ],
  reasoningEfforts: ['NONE', 'LOW', 'MEDIUM', 'HIGH', 'XHIGH', 'MAX'].map(key => ({ key, label: key })),
  serviceTiers: [{ key: 'STANDARD', label: 'Standard' }, { key: 'FAST', label: 'Fast' }],
};

export async function getModelOptions() {
  return { status: 200, code: 0, msg: "", data: modelOptions };
}
