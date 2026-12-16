import { getSelectedModelLabel } from "./modelOptions";

it("distinguishes same-name options without changing unique model names", () => {
  const models = [
    { key: "a", name: "GLM 5.3", provider: "our", providerName: "我司" },
    { key: "b", name: "GLM 5.3", provider: "Private-Relay" },
    { key: "c", name: "GLM 5.3 Flash", provider: "our", providerName: "我司" },
  ];
  expect(getSelectedModelLabel(models, "a")).toBe("GLM 5.3 · 我司");
  expect(getSelectedModelLabel(models, "b")).toBe("GLM 5.3 · Private-Relay");
  expect(getSelectedModelLabel(models, "c")).toBe("GLM 5.3 Flash");
  expect(getSelectedModelLabel(models, "missing")).toBe("missing");
});
