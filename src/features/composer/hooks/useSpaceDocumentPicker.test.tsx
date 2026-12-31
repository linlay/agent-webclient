/** @jest-environment jsdom */
import React, {act} from "react";
import {createRoot, type Root} from "react-dom/client";
import type {Agent} from "@/features/agents/lib/agentState";
import type {WorkPanelSpaceDocumentResult} from "@/shared/contracts/generated/agentWebclientBridge";
import {isSpaceDocumentId, queryReferences} from "@/shared/contracts/references";
import {normalizeTimelineAttachments} from "@/features/events/lib/timelineAttachments";
import {ReferenceCard} from "@/features/artifacts/components/ReferenceCard";
import {FailedSubmissions} from "../components/FailedSubmissions";
import {useComposerAttachments} from "./useComposerAttachments";
import {useSpaceDocumentPicker} from "./useSpaceDocumentPicker";
import {hasSpaceConnector, spaceDocumentIssue, supportsSpaceDocument} from "../lib/spaceDocument";

jest.mock("@/shared/i18n", () => ({
  ...jest.requireActual("@/shared/i18n"),
  useI18n: () => ({t:(key:string)=>key}),
}));

const locator = "docx:proj:81:node:42:rev:52";
const pickId = "0123456789abcdef0123456789abcdef";
const doc = {id:locator + ":pick:" + pickId,name:"周报.lake",location:"研发 / 交付",editable:true};
const ref = {type:"space_document",id:doc.id,name:doc.name};
const agent:Agent = {key:"example",name:"Example",mode:"GENERAL",connectors:["builtin.space-control"]};
const pick = jest.fn<Promise<WorkPanelSpaceDocumentResult>,[]>();
const pickMany = jest.fn();
const other = {...doc, id: "docx:proj:82:node:42:rev:52:pick:" + "b".repeat(32),
  location: "市场 / 交付", editable: false};
const incoming = (index:number) => ({...doc, name:"数据" + index + ".xlsx", editable:false,
  id:"docx:proj:81:node:" + index + ":rev:3:pick:" + index.toString(16).padStart(32,"0")});
const capabilities = jest.fn();
const dispatch = jest.fn(), warn = jest.fn();
let root:Root, host:HTMLElement;
let actions:ReturnType<typeof useComposerAttachments>;
let picker:ReturnType<typeof useSpaceDocumentPicker>;
function Fixture({current,chatId,scope}:{current:Agent; chatId:string; scope:string}) {
  actions=useComposerAttachments({dispatch, isFrontendActive:false,isVoiceMode:false,mainChatRunning:false,
    state:{chatId, pendingNewChatAgentKey:current.key,chatAgentById:new Map(),workerIndexByKey:new Map(),
      workerSelectionKey:"agent:"+current.key}});
  picker=useSpaceDocumentPicker({agent:current,agentKey:current.key,chatId,scope,enabled:true,
    references:actions.sendReferences,select:files=>actions.setContextReferences("space_document",files),warn});
  return <>{normalizeTimelineAttachments(actions.sendReferences).map((item,index)=>
    <ReferenceCard key={item.id} reference={item} variant="composer" onRemove={()=>actions.handleRemoveAttachment(actions.attachments[index].id)} />
  )}</>;
}
const render = async (current=agent, chatId="", scope=current.key+"/"+chatId) =>
  act(async()=>{root.render(<Fixture current={current} chatId={chatId} scope={scope} />);});
const choose = async () => act(async()=>{await picker!.pick();});
function renderMultiPicker() {
  window.__AGENT_WEBCLIENT_WORKPANEL_BRIDGE__!.pickSpaceDocuments = pickMany;
  return render();
}
function chooseBatch(documents: unknown) {
  pickMany.mockResolvedValueOnce({ok: true, documents});
  return choose();
}
function deferPick(request: typeof pick, result: WorkPanelSpaceDocumentResult) {
  let resolve!: (value: WorkPanelSpaceDocumentResult) => void;
  request.mockReturnValueOnce(new Promise(done => { resolve = done; }));
  const pending = picker!.pick();
  return () => act(async () => { resolve(result); await pending; });
}
beforeEach(()=>{
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT=true;
  globalThis.__AGENT_WEBCLIENT_RUNTIME_CONFIG__={DESKTOP_APP:true,BACKEND_MODE:"platform"};
  window.history.replaceState({},"","/agent/example");
  window.__AGENT_WEBCLIENT_WORKPANEL_BRIDGE__={
    pickSpaceDocument: pick, getCapabilities: capabilities, openResource: jest.fn(),
    openDocument: jest.fn(), openItem: jest.fn(), activateItem: jest.fn(), closeItem: jest.fn(),
  };
  pick.mockReset().mockResolvedValue({ok:true,document:doc});
  pickMany.mockReset().mockResolvedValue({ok:true,documents:[doc, other]});
  capabilities.mockReset().mockResolvedValue({ok:true,capabilities:["workpanel.space.pick-document"]});
  dispatch.mockClear(); warn.mockClear();
  host=document.createElement("div"); root=createRoot(host);
});
afterEach(()=>{
  act(()=>root.unmount());
  delete window.__AGENT_WEBCLIENT_WORKPANEL_BRIDGE__;
  window.history.replaceState({},"","/");
  globalThis.__AGENT_WEBCLIENT_RUNTIME_CONFIG__={};
});
it("preserves single-selection replacement, paths and removal with a legacy Desktop bridge",async()=>{
  await render();
  expect(picker?.connected).toBe(true);
  await choose();
  expect(actions.attachments[0].status).toBe("ready");
  expect(actions.hasUploadingAttachments).toBe(false);
  expect(actions.attachmentChatId).toBe("");
  expect(queryReferences(actions.sendReferences)).toEqual([ref]);
  expect(host.querySelector('[data-reference-type="space_document"]')?.getAttribute("title")).toBe(doc.location);
  expect(host.textContent).toContain(doc.name);
  expect(host.innerHTML).not.toContain(pickId);
  pick.mockResolvedValueOnce({ok:true});
  await choose();
  expect(queryReferences(actions.sendReferences)).toEqual([ref]);
  const other = {...doc,id:"docx:proj:82:node:45:rev:55:pick:"+"0".repeat(32),editable:false};
  pick.mockResolvedValueOnce({ok:true,document:other});
  await choose();
  expect(queryReferences(actions.sendReferences)).toEqual([{...ref,id:other.id}]);
  expect(host.textContent).toContain("composer.spaceDocument.readOnly");
  act(()=>host.querySelector("button")!.click());
  expect(actions.sendReferences).toEqual([]);
});
it("adds batches, keeps like-named files in different spaces and replaces only a reselected node in place",async()=>{
  await renderMultiPicker();
  act(()=>{actions.addContextReference({type:"chat",id:"chat-a",name:"chat"});});
  await choose();
  expect(pick).not.toHaveBeenCalled();
  expect(pickMany.mock.calls).toEqual([[]]);
  expect(picker?.selectedCount).toBe(2);
  expect(queryReferences(actions.sendReferences)).toEqual([{type:"chat",id:"chat-a"},ref,{...ref,id:other.id}]);
  expect(actions.sendAttachmentMeta.map(x=>x.id)).toEqual(["chat-a",doc.id,other.id]);
  const cards = () => [...host.querySelectorAll<HTMLElement>('[data-reference-type="space_document"]')];
  expect(cards().map(card=>card.title)).toEqual([doc.location,other.location]);
  expect(cards()[1].textContent).toContain("composer.spaceDocument.readOnly");
  expect(host.innerHTML).not.toContain(pickId);
  const updated = {...doc,name:"新周报",id:"docx:proj:81:node:42:rev:88:pick:"+"c".repeat(32)};
  const table = incoming(7);
  await chooseBatch([table, updated]);
  expect(queryReferences(actions.sendReferences)).toEqual([{type:"chat",id:"chat-a"},
    {...ref,id:updated.id,name:updated.name},{...ref,id:other.id},{...ref,id:table.id,name:table.name}]);
  expect(actions.attachments.every(item=>item.status==="ready")).toBe(true);
  expect(actions.attachmentChatId).toBe("");
  act(()=>cards()[1].querySelector("button")!.click());
  expect(actions.sendAttachmentMeta.map(x=>x.id)).toEqual(["chat-a",updated.id,table.id]);
  expect(picker?.selectedCount).toBe(2);
});
it("accepts host-approved read-only formats without adding a second extension filter or copying file content",async()=>{
  const documents = ["报告.docx","统计.xlsx","演示.pptx","资料.pdf","代码.sql","配置.json","数据.csv","README"]
    .map((name,i)=>({...incoming(i+1),name,content:"private",url:"https://example.test/private"}));
  await renderMultiPicker();
  await chooseBatch(documents);
  expect(queryReferences(actions.sendReferences)).toEqual(documents.map(({id,name})=>({type:"space_document",id,name})));
  expect(JSON.stringify(actions.sendReferences)).not.toContain("private");
  expect(actions.attachments.every(item=>item.status==="ready" && !item.resourceUrl && !item.previewUrl)).toBe(true);
  expect(actions.sendAttachmentMeta.every(item=>item.meta?.editable===false)).toBe(true);
});
it("keeps the current draft intact when a batch is canceled, malformed or contains duplicate nodes or picks",async()=>{
  delete window.__AGENT_WEBCLIENT_WORKPANEL_BRIDGE__!.pickSpaceDocument;
  await renderMultiPicker();
  await choose();
  expect(actions.attachments).toHaveLength(2);
  const saved = actions.sendReferences;
  for (const documents of [undefined, []]) {
    await chooseBatch(documents);
    expect(warn).not.toHaveBeenCalled();
  }
  for (const documents of [[incoming(1),{...other,name:"../bad.md"}],
    [incoming(1),{...incoming(2),id:incoming(2).id.replace(/:pick:.+/,"")}],
    [incoming(1),{...incoming(2),id:incoming(2).id.replace(/:pick:.+/,":pick:"+pickId)}],
    [incoming(1),{...incoming(1),id:incoming(1).id.replace(":rev:3:",":rev:5:")}],
    [incoming(1),{...incoming(2),editable:"true"}], [incoming(1), null]]) {
    warn.mockClear();
    await chooseBatch(documents);
    expect(warn).toHaveBeenCalledWith("composer.spaceDocument.invalid");
    expect(actions.sendReferences).toEqual(saved);
  }
});
it("accepts eight selections in total, rejects an entire overflowing batch and allows replacements at the limit",async()=>{
  await renderMultiPicker();
  const batch = Array.from({length:8},(_,i)=>incoming(i+1));
  await chooseBatch(batch);
  expect(actions.attachments).toHaveLength(8);
  expect(spaceDocumentIssue(actions.sendReferences,agent,agent.key,"",false)).toBeUndefined();
  const atLimit = actions.sendReferences;
  const replacement = {...batch[3],id:batch[3].id.replace(":rev:3:",":rev:23:").replace(/:pick:.+/,":pick:"+pickId)};
  await chooseBatch([replacement,incoming(9)]);
  expect(warn).toHaveBeenCalledWith("composer.spaceDocument.limit");
  expect(actions.sendReferences).toEqual(atLimit);
  expect(spaceDocumentIssue([...actions.sendReferences,{...ref,id:incoming(9).id}],agent,agent.key,"",false))
    .toBe("composer.spaceDocument.limit");
  await chooseBatch([replacement]);
  expect(actions.attachments).toHaveLength(8);
  expect(actions.sendAttachmentMeta[3].id).toBe(replacement.id);
});
it("drops a late batch if its chat changes and does not issue two concurrent requests",async()=>{
  await renderMultiPicker();
  const finish = deferPick(pickMany, {ok:true,documents:[doc,other]});
  await choose();
  expect(pickMany).toHaveBeenCalledTimes(1);
  await render(agent,"other-chat");
  await finish();
  expect(actions.sendReferences).toEqual([]);
});
it("merges into the latest draft after removing a file while the picker was open and preserves same-named local attachments",async()=>{
  await renderMultiPicker();
  await choose();
  const pdf = {...incoming(3),name:"对比.pdf"};
  const finish = deferPick(pickMany, {ok:true,documents:[pdf]});
  act(()=>{
    actions.handleRemoveAttachment(actions.attachments[0].id);
    actions.stageFiles([new File(["local"], doc.name)]);
  });
  await finish();
  expect(actions.attachments.find(item=>item.name===doc.name && item.status==="staged")).toBeDefined();
  expect(queryReferences(actions.sendReferences)).toEqual([{...ref,id:other.id},{...ref,id:pdf.id,name:pdf.name}]);
  expect(actions.hasUploadingAttachments).toBe(false);
});
it("explains disabled recovery in a different chat, for a conflicting ordinal or when over the limit",async()=>{
  const restore = jest.fn();
  const failed = {requestId:"failure",agentKey:agent.key,chatId:"",message:"只改 #2",version:1,
    schemaVersion:2 as const,references:[ref,{...ref,id:other.id}]};
  const status = async (chatId:string,nodes:number[]) => {
    const references = nodes.map(node=>({...ref,id:incoming(node).id}));
    await act(async()=>root.render(<FailedSubmissions agentKey={agent.key} chatId={chatId} references={references}
      drafts={[failed]} restore={restore} discard={jest.fn()} />));
    return host.querySelector("button")!;
  };
  for (const [chatId,nodes,reason] of [["existing",[],"spaceOwner"],["",[3],"spaceOrder"],
    ["",[1,2,3,4,5,6,7],"spaceLimit"]] as const) {
    const button = await status(chatId,[...nodes]);
    expect(button.disabled).toBe(true);
    expect(host.textContent).toContain("composer.failedSubmission."+reason);
    act(()=>button.click());
    expect(restore).not.toHaveBeenCalled();
  }
  const enabled = await status("",[]);
  expect(enabled.disabled).toBe(false);
  act(()=>enabled.click());
  expect(restore).toHaveBeenCalledWith("failure");
});
it("does not issue a picker request without the actual connector",async()=>{
  await render({...agent,connectors:["示例空间连接器"]});
  expect(picker?.connected).toBe(false);
  await choose();
  expect(warn).toHaveBeenCalledWith("composer.spaceDocument.connect");
  expect(pick).not.toHaveBeenCalled();
  expect(hasSpaceConnector({...agent,connectors:[],tools:["cloud_space"]})).toBe(true);
});
it("keeps the file when a replacement is unavailable or has an invalid name", async () => {
  await render();
  await choose();
  pick.mockRejectedValueOnce(new Error("stale"));
  await choose();
  expect(warn).toHaveBeenCalledWith("composer.spaceDocument.unavailable");
  pick.mockResolvedValueOnce({ok:true,document:{...doc,name:"../wrong.md"}});
  await choose();
  expect(warn).toHaveBeenCalledWith("composer.spaceDocument.invalid");
  expect(queryReferences(actions.sendReferences)).toEqual([ref]);
});
it("discards pending results after leaving the draft and never carries them to a different agent",async()=>{
  await render();
  const finish = deferPick(pick, {ok:true,document:doc});
  await render(agent,"different-chat");
  await finish();
  expect(actions.sendReferences).toEqual([]);
  await render();
  await choose();
  await render({...agent,key:"other"});
  expect(actions.sendReferences).toEqual([]);
});
it("validates the Pick identifier separately from the three numeric IDs", () => {
  const suffix = ":pick:" + pickId;
  expect(isSpaceDocumentId(locator + suffix)).toBe(true);
  expect(isSpaceDocumentId(locator + ":pick:" + "9".repeat(32))).toBe(true);
  for (const id of [locator, "other", locator + suffix.toUpperCase(), locator + suffix.slice(0,-1),
    locator + suffix + "f", locator + suffix + ":pick:" + pickId, locator + ":pick:" + pickId.toUpperCase(),
    locator + ":pick:" + "g".repeat(32), "docx:proj:1:node:2:rev:01" + suffix,
    "docx:proj:1:node:2:rev:9007199254740992" + suffix]) expect(isSpaceDocumentId(id)).toBe(false);
  expect(spaceDocumentIssue([{...ref, id:locator}],agent,agent.key,"",false)).toBe("composer.spaceDocument.invalid");
});
it("rejects a missing capability, old bridge, malformed selection, wrong routes and remote agents",async()=>{
  capabilities.mockResolvedValueOnce({ok:true,capabilities:[]});
  await render();
  expect(picker).toBeUndefined();
  delete window.__AGENT_WEBCLIENT_WORKPANEL_BRIDGE__!.pickSpaceDocument;
  await render(agent,"chat");
  expect(picker).toBeUndefined();
  expect(supportsSpaceDocument(agent,agent.key,"~abc~other")).toBe(false);
  for (const mode of ["BOT","TEAM","PROXY","CHANNEL"])
    expect(supportsSpaceDocument({...agent,mode},agent.key,"")).toBe(false);
  expect(supportsSpaceDocument({...agent,engine:"acp"},agent.key,"")).toBe(false);
  for (const path of ["/mobile/agent/example","/copilot","/btw/a"]) {
    window.history.replaceState({},"",path);
    expect(supportsSpaceDocument(agent,agent.key,"")).toBe(false);
  }
  window.history.replaceState({},"","/agent/example");
  expect(spaceDocumentIssue([ref,ref],agent,agent.key,"",false)).toBe("composer.spaceDocument.invalid");
  expect(spaceDocumentIssue([ref,{...ref,id:other.id}],agent,agent.key,"",false)).toBeUndefined();
  expect(spaceDocumentIssue([ref,{...ref,id:other.id.replace("proj:82","proj:81").replace("rev:52","rev:53")}],agent,agent.key,"",false)).toBe("composer.spaceDocument.invalid");
  expect(spaceDocumentIssue([ref,{...ref,id:ref.id.replace("node:42","node:43")}],agent,agent.key,"",false)).toBe("composer.spaceDocument.invalid");
  expect(spaceDocumentIssue([{...ref,name:"字".repeat(342)}],agent,agent.key,"",false)).toBe("composer.spaceDocument.invalid");
  expect(spaceDocumentIssue([ref],agent,agent.key,"",true)).toBe("composer.spaceDocument.unsupported");
  expect(spaceDocumentIssue([ref],agent,agent.key,"",false)).toBeUndefined();
  globalThis.__AGENT_WEBCLIENT_RUNTIME_CONFIG__={DESKTOP_APP:false};
  expect(supportsSpaceDocument(agent,agent.key,"")).toBe(false);
});
