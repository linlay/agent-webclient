import { readProductBrand } from "./runtimeConfig";

afterEach(() => {
  globalThis.__AGENT_WEBCLIENT_RUNTIME_CONFIG__ = undefined;
});

it.each([undefined, null, "", "   ", 42, {}])("keeps the original brand without a valid name (%p)", value => {
  globalThis.__AGENT_WEBCLIENT_RUNTIME_CONFIG__ = { PRODUCT_NAME: value, BRAND_ID: "example" };
  expect(readProductBrand()).toEqual({ name: "AGENT", subtitle: "Webclient", title: "AGENT Webclient" });
});

it("uses the full configured display name independently of export settings", () => {
  globalThis.__AGENT_WEBCLIENT_RUNTIME_CONFIG__ = { PRODUCT_NAME: "  Example Team  " };
  expect(readProductBrand()).toEqual({ name: "Example Team", subtitle: "", title: "Example Team" });
});
