import {
  AUTOMATION_CRON_PRESETS,
  automationFormFromDetail,
  createInitialAutomationForm,
  automationSourcePath,
  buildCreateAutomationPayloadForSubmit,
  buildDuplicateAutomationPayload,
  buildUpdateAutomationPayloadForSubmit,
  isCurrentAutomationSourceRequest,
  splitAutomationCronExpression,
  validateAutomationForm,
  type AutomationFormState,
} from "@/features/automations/lib/automationForm";

const form: AutomationFormState = {
  id: "daily-demo",
  name: "Daily demo",
  description: "Run daily",
  cron: "0 9 * * *",
  agentKey: "agent-a",
  remainingRuns: "3",
  enabled: true,
  message: "Summarize status",
  accessLevel: "auto_approve",
  chatMode: "new",
  chatId: "chat-stale",
  role: "assistant",
  referencesText: "",
    paramsText: ""
};

describe("automationForm", () => {
  it("defaults legacy tasks and preserves saved permission levels through editing", () => {
    expect(createInitialAutomationForm(null).accessLevel).toBe("ask_for_approval");
    const detail = {
      id: "daily", name: "Daily", cron: "0 9 * * *", agentKey: "agent-a", enabled: true,
      executionHistory: { available: true, state: "ready" as const },
    query: { message: "Run task" }
    };
    expect(automationFormFromDetail(detail).accessLevel).toBe("ask_for_approval");
    for (const level of ["ask_for_approval", "auto_approve", "full_access"] as const) {
      const draft = automationFormFromDetail({ ...detail, query: { ...detail.query, accessLevel: level } });
      expect(draft.accessLevel).toBe(level);
      expect(buildUpdateAutomationPayloadForSubmit(draft).query?.accessLevel).toBe(level);
    }
  });
  it("keeps YAML-only timezone overrides out of forms and every structured write", () => {
    const task = {
      id: "fixed", name: "Fixed", enabled: true, cron: "0 9 * * *", agentKey: "agent",
      zoneId: "America/New_York", query: { message: "Daily report" },
    };
    const draft = automationFormFromDetail(task);
    expect(draft).not.toHaveProperty("zoneId");
    for (const payload of [
      buildCreateAutomationPayloadForSubmit(form),
      buildUpdateAutomationPayloadForSubmit(draft),
      buildDuplicateAutomationPayload(task, "copy"),
    ]) {
      expect(payload).not.toHaveProperty("zoneId");
      expect(payload).not.toHaveProperty("environment");
    }
  });

  it("builds create and update DTOs without the legacy TeamID", () => {
    expect(buildCreateAutomationPayloadForSubmit(form)).toMatchObject({
      name: "Daily demo",
      agentKey: "agent-a",
      remainingRuns: 3,
    query: { message: "Summarize status", role: "assistant", accessLevel: "auto_approve" }
    });
    expect(buildCreateAutomationPayloadForSubmit(form)).not.toHaveProperty(
      "teamId",
    );
    expect(buildUpdateAutomationPayloadForSubmit(form)).toMatchObject({
      id: "daily-demo",
      description: "Run daily",
    query: { accessLevel: "auto_approve" }
    });
  });

  it("only sends ChatId for the existing-chat mode", () => {
    expect(buildCreateAutomationPayloadForSubmit(form).query).not.toHaveProperty(
      "chatId",
    );
    expect(
      buildCreateAutomationPayloadForSubmit({
        ...form,
    chatMode: "existing"
      }).query,
    ).toMatchObject({ chatId: "chat-stale" });
  });

  it("validates structured drafts before DTO conversion", () => {
    const t = (key: string) => key;
    expect(validateAutomationForm(form, t)).toBe("");
    expect(validateAutomationForm({ ...form, cron: "0 9" }, t)).toBe(
      "automationConsole.error.cronFormat",
    );
    expect(
      validateAutomationForm({ ...form, paramsText: "[]" }, t),
    ).toBe("automationConsole.error.paramsObject");
  });

  it("preserves duplicate ownership/query and disables the copy", () => {
    expect(
      buildDuplicateAutomationPayload(
        {
          id: "team-report",
          name: "团队日报",
          description: "生成日报",
          cron: "0 18 * * 1-5",
    agentKey: "team-a",
          enabled: true,
    query: { message: "生成今天的日报", accessLevel: "full_access" }
        },
        "团队日报 副本",
      ),
    ).toMatchObject({
      name: "团队日报 副本",
    agentKey: "team-a",
      enabled: false,
    query: { message: "生成今天的日报", accessLevel: "full_access" }
    });
  });

  it("drops legacy query visibility when editing or duplicating an existing task", () => {
    const legacy = {
      id: "daily", name: "Daily", enabled: true, cron: "0 9 * * *", agentKey: "agent",
      query: { message: "Report", hidden: true, params: { hidden: "business value" } },
    };
    const draft = automationFormFromDetail(legacy);
    for (const payload of [
      buildCreateAutomationPayloadForSubmit(draft),
      buildUpdateAutomationPayloadForSubmit(draft),
      buildDuplicateAutomationPayload(legacy, "copy"),
    ]) {
      expect(payload.query).not.toHaveProperty("hidden");
      expect(payload.query.params).toEqual({ hidden: "business value" });
    }
  });

  it("normalizes source filenames and protects late source responses", () => {
    const automation = {
      id: "sync-workspace",
      name: "Sync",
      cron: "0 9 * * *",
      enabled: true,
    sourceFile: "/repo/automations/sync-workspace.yml"
    };
    expect(automationSourcePath(automation)).toBe("sync-workspace.yml");
    expect(isCurrentAutomationSourceRequest(3, 3, "daily", "daily")).toBe(
      true,
    );
    expect(isCurrentAutomationSourceRequest(3, 4, "daily", "daily")).toBe(
      false,
    );
  });

  it("splits cron fields exactly and keeps the one-shot preset", () => {
    expect(splitAutomationCronExpression("0 9 * * 1-5")).toEqual([
      "0",
      "9",
      "*",
      "*",
      "1-5",
    ]);
    expect(splitAutomationCronExpression("0  9 * *")).toEqual([
      "0",
      "",
      "9",
      "*",
      "*",
    ]);
    expect(
      AUTOMATION_CRON_PRESETS.find(({ value }) => value === "10 22 * * *")
        ?.remainingRuns,
    ).toBe("1");
  });
});

const libraryRefs = (ids: string[]) => ids.map(id => ({type:"kbase",id}));
it("preserves references through edit/create/update/duplicate", () => {
 for(const references of [[], libraryRefs(["lib-a"]), libraryRefs(["lib-a","lib-b"])]) {
  const detail = {id:"id",name:"name",cron:"0 9 * * *",agentKey:"general",enabled:true,query:{message:"hello",references}};
  const draft = automationFormFromDetail(detail);
  expect(buildCreateAutomationPayloadForSubmit(draft).query.references).toEqual(references);
  expect(buildUpdateAutomationPayloadForSubmit(draft).query.references).toEqual(references);
  expect(buildDuplicateAutomationPayload(detail,"copy").query.references).toEqual(references);
 }
});
it("validates the eight-library limit after normalizing pointers", () => {
 const ids = ["lib-a","LIB-A","b","c","d","e","f","g"];
 const draft = {...form,referencesText:JSON.stringify(libraryRefs([...ids," lib-a ","", " "]))};
 const t = (key:string) => key;
 expect(validateAutomationForm(draft,t)).toBe("");
 expect(buildCreateAutomationPayloadForSubmit(draft).query.references).toEqual(libraryRefs(ids));
 expect(validateAutomationForm({...form,referencesText:JSON.stringify(libraryRefs([...ids,"h"]))},t)).toBe("kbase.selectionLimit");
 expect(validateAutomationForm({...form,referencesText:'[1]'},t)).toBe("kbase.idsInvalid");
});
