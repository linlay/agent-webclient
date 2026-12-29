import {queryResendSnapshot,referencesForNewChat} from "./queryResend";
it("snapshots all typed references and never reconstructs legacy selections", () => {
 const refs = [{type:"skill",id:"docs"},{type:"kbase",id:"docs"},{type:"chat",id:"source"}];
 const copy = queryResendSnapshot({references:refs}); refs[0].id="changed";
 expect(copy.references).toEqual([{type:"skill",id:"docs"},{type:"kbase",id:"docs"},{type:"chat",id:"source"}]);
 expect(queryResendSnapshot({unexpectedOption:["old"]} as never).references).toEqual([]);
});

it("keeps file pointers bound to their source Chat when resending to a new Chat", () => {
 const refs = [{type:"file",url:"@chat/report.pdf",path:"/old/path",name:"report.pdf"},{type:"chat",id:"other"},{type:"file",url:"@workspace/docs.md"}];
 const next = referencesForNewChat(refs,"source");
 expect(next).toEqual([{type:"file",url:"/api/resource?file=source%2Freport.pdf",name:"report.pdf"},{type:"chat",id:"other"},{type:"file",url:"@workspace/docs.md"}]);
 expect(refs[0].url).toBe("@chat/report.pdf");
});

it("keeps an external URL intact when resending a first Query in a new Chat", () => {
 const url = "https://example.com/api/resource?file=source%2Freport.pdf#summary";
 expect(referencesForNewChat([{type: "url", url, name: "Address", id: "url:seed"}], "source"))
  .toEqual([{type: "url", url}]);
});

it("preserves the pinned version and literal filename across Chats", () => {
 const ref = {type:"file", id:"r02", name:"报告 # %20.pdf", sha256:"a".repeat(64), sizeBytes:17,
  url:"@chat/references/b7d41932fa08/报告 # %20.pdf", path:"/chat/old"};
 const [copy] = referencesForNewChat(queryResendSnapshot({references:[ref]}).references,"src") as typeof ref[];
 expect(copy).toMatchObject({id:ref.id, sha256:ref.sha256, name:ref.name, sizeBytes:17});
 expect(copy).not.toHaveProperty("path");
 expect(new URL(copy.url,"https://example.test").searchParams.get("file"))
  .toEqual("src/references/b7d41932fa08/" + encodeURIComponent(ref.name));
});
