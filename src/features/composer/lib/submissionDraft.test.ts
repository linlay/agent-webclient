/** @jest-environment jsdom */
import { appReducer } from "@/app/state/reducer";
import { createInitialState } from "@/app/state/state";
const draft = { requestId: "r", chatId: "", agentKey: "a", message: "original", references: [{ type: "file", url: "resource://a" }, {type:"skill",id:"pdf"}], uploadChatId: "upload-chat", schemaVersion: 2 as const };
function begin() { return appReducer(createInitialState(), { type: "BEGIN_COMPOSER_SUBMISSION", draft }); }
it("restores body, references and skill selection when input was untouched", () => {
  const state = appReducer(begin(), { type: "SETTLE_COMPOSER_SUBMISSION", requestId: "r", accepted: false });
  expect(state.composerDraft).toBe("original");
  expect(state.composerUploadChatId).toBe("upload-chat");
  expect(state.composerReferences).toEqual(draft.references);
  expect(state.restoredSteerReferencesByChatId[""]).toEqual(draft.references);
});
it.each(["RESET_CONVERSATION", "TOUCH_COMPOSER"] as const)("keeps failed content separate after %s", type => {
  let state = appReducer(begin(), { type });
  state = appReducer(state, { type: "SETTLE_COMPOSER_SUBMISSION", requestId: "r", accepted: false });
  expect(state.composerDraft).toBe(""); expect(state.failedSubmissions).toHaveLength(1);
});
it("manual recovery preserves newer input and accepted requests cannot restore", () => {
  let state = appReducer(begin(), { type: "SET_COMPOSER_DRAFT", draft: "new input" });
  state = appReducer(state, { type: "SETTLE_COMPOSER_SUBMISSION", requestId: "r", accepted: false });
  state = appReducer(state, { type: "RESTORE_FAILED_SUBMISSION", requestId: "r" });
  expect(state.composerDraft).toBe("new input\n\noriginal");
  const accepted = appReducer(begin(), { type: "SETTLE_COMPOSER_SUBMISSION", requestId: "r", accepted: true });
  expect(appReducer(accepted, { type: "SETTLE_COMPOSER_SUBMISSION", requestId: "r", accepted: false }).composerDraft).toBe("");
});

it("keeps both Space locators and their owner metadata for manual recovery, without mixing them into wire refs", () => {
  const references = [1,2].map(project=>({
    type:"space_document", id:`docx:proj:${project}:node:42:rev:5:pick:${String(project).repeat(32)}`,
    name:"周报.md", meta:{agentKey:draft.agentKey,chatId:"",location:"空间 "+project,editable:project===1},
  }));
  let state = appReducer({...createInitialState(),pendingNewChatAgentKey:draft.agentKey}, {type:"BEGIN_COMPOSER_SUBMISSION",draft:{...draft,references}});
  state=appReducer(state,{type:"TOUCH_COMPOSER"});
  state=appReducer(state,{type:"SETTLE_COMPOSER_SUBMISSION",requestId:"r",accepted:false});
  state=appReducer(state,{type:"RESTORE_FAILED_SUBMISSION",requestId:"r"});
  expect(state.restoredSteerReferencesByChatId[""]).toEqual(references);
});
describe("Space draft recovery", () => {
  const space = (n: number) => ({ type:"space_document",
    id:`docx:proj:1:node:${n}:rev:1:pick:${String(n).padStart(32,"0")}`, name:`周报${n}.md`,
    meta:{ agentKey:"a", chatId:"", editable:true },
  });
  const failed = {...draft,version:1,message:"只改 #2",references:[space(1),space(2)]};
  const recover = {type:"RESTORE_FAILED_SUBMISSION" as const,requestId:"r"};
  function input(nodes:number[]) {
    return {...createInitialState(),pendingNewChatAgentKey:"a",failedSubmissions:[failed],
      composerDraft:"当前内容",composerReferences:nodes.map(space)};
  }
  it.each([[3],[2,1],[1,3],[3,4,5,6,7,8,9]].map(nodes=>({nodes})))("keeps both drafts intact for an incompatible or oversized selection $nodes", ({nodes})=>{
    const initial = input(nodes);
    const blocked = appReducer(initial,recover);
    expect(blocked).toBe(initial);
    expect(blocked.failedSubmissions).toEqual([failed]);
    const cleared = {...blocked,composerReferences:[],composerDraft:""};
    const recovered = appReducer(cleared,recover);
    expect(recovered.failedSubmissions).toEqual([]);
    expect(recovered.composerDraft).toBe("只改 #2");
    expect(recovered.composerReferences).toEqual(failed.references);
  });
  it.each([{chatId:"history",pendingNewChatAgentKey:"a"},{chatId:"",pendingNewChatAgentKey:"b"}])("requires the exact agent and chat, including a blank new-chat ID ($chatId / $pendingNewChatAgentKey)", scope=>{
    const initial = {...input([]),...scope};
    expect(appReducer(initial,recover)).toBe(initial);
    const pending = {...initial,failedSubmissions:[],submissionDrafts:{r:{...failed,version:initial.composerEditVersion}}};
    const settled = appReducer(pending,{type:"SETTLE_COMPOSER_SUBMISSION",requestId:"r",accepted:false});
    expect(settled.composerDraft).toBe("当前内容");
    expect(settled.failedSubmissions).toHaveLength(1);
  });
  it("retains every newer selection when the original files occupy the same positions",()=>{
    const initial = input([1,2,3]);
    initial.composerReferences[0].id = initial.composerReferences[0].id.replace("rev:1","rev:2").replace(/:pick:.+/,":pick:"+"a".repeat(32));
    const next = appReducer(initial,recover);
    expect(next.failedSubmissions).toEqual([]);
    expect(next.composerDraft).toBe("当前内容\n\n只改 #2");
    expect(next.composerReferences).toEqual(initial.composerReferences);
  });
});
it("discards legacy submission drafts instead of translating their selections", () => {
 const state = createInitialState();
 state.submissionDrafts.r = {...draft, skills:[{id:"pdf",label:"PDF"}], schemaVersion:undefined} as never;
 const next = appReducer(state, {type:"SETTLE_COMPOSER_SUBMISSION",requestId:"r",accepted:false});
 expect(next.composerReferences).toEqual([]); expect(next.composerDraft).toBe(""); expect(next.submissionDrafts).toEqual({});
});
