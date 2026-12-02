import { getAgents } from "@/shared/data";
import { readSidebarAgents } from "./sidebarAgentData";
jest.mock("@/shared/data", () => ({ getAgents: jest.fn() }));
const request = jest.mocked(getAgents);

it("loads one full directory, preserving nav visibility and local and remote workspace projects", async () => {
  const rows = [
    { key: "helper", visibilityScopes: ["nav"] }, { key: "hidden", visibilityScopes: ["internal"] },
    { key: "docs", mode: "KBASE", workspaceDir: "/docs", visibilityScopes: ["invoke"] },
    { key: "~2~peer", hasWorkspace: true, visibilityScopes: ["internal"] },
  ];
  request.mockResolvedValueOnce({ code: 0, msg: "", data: rows });
  const result = await readSidebarAgents({ includeChats: 5, chatsPinned: false });
  expect(request.mock.calls.map(([options]) => options)).toEqual([{ scope: "all", includeChats: 5, chatsPinned: false }]);
  expect(result.map(row => row.key)).toEqual(["helper", "docs", "~2~peer"]);
});

it("asks older servers for navigation visibility while keeping their workspace projects", async () => {
  const ordinary = { key: "helper", chats: [{ chatId: "hello" }] };
  const project = { key: "docs", workspaceDir: "/docs" };
  request.mockResolvedValueOnce({ code: 0, msg: "", data: [ordinary, { key: "hidden" }, project] });
  request.mockResolvedValueOnce({ code: 0, msg: "", data: [{ key: "helper" }] });
  expect(await readSidebarAgents({ includeChats: 5, chatsPinned: false })).toEqual([ordinary, project]);
  expect(request).toHaveBeenLastCalledWith({ scope: "nav", hasWorkspace: false });
});
