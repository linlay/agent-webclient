/** @jest-environment jsdom */
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { ConnectorImportModal } from "./ConnectorImportModal";
import { useConnectorImport } from "../hooks/useConnectorImport";

jest.mock("@/shared/i18n", () => ({
  useI18n: () => ({
    t: (key: string, params?: Record<string, string>) =>
      params ? `${key}:${JSON.stringify(params)}` : key,
  }),
}));

jest.mock("antd", () => {
  const Input = ({ status, ...props }: any) => React.createElement("input", { ...props, "data-status": status });
  Input.TextArea = ({ autoSize: _autoSize, ...props }: any) => React.createElement("textarea", props);
  const Select = ({ value, options = [], onChange, ...props }: any) =>
    React.createElement(
      "select",
      { ...props, value, onChange: (event: any) => onChange?.(event.target.value) },
      options.map((opt: any) => React.createElement("option", { key: opt.value, value: opt.value }, opt.label)),
    );
  const Segmented = ({ value, options = [], onChange }: any) =>
    React.createElement(
      "div",
      { role: "radiogroup" },
      options.map((opt: any) =>
        React.createElement(
          "button",
          {
            key: opt.value,
            type: "button",
            "aria-pressed": value === opt.value,
            onClick: () => onChange?.(opt.value),
          },
          opt.label,
        ),
      ),
    );
  const Switch = ({ checked, onChange, ...props }: any) =>
    React.createElement("input", {
      ...props,
      type: "checkbox",
      checked: !!checked,
      onChange: (event: any) => onChange?.(event.target.checked),
    });
  const Modal = ({ open, children, okText, okButtonProps, onOk }: any) =>
    open
      ? React.createElement(
          "div",
          { role: "dialog" },
          children,
          React.createElement(
            "button",
            { type: "button", disabled: okButtonProps?.disabled, onClick: onOk },
            okText,
          ),
        )
      : null;
  return { Input, Modal, Segmented, Select, Switch };
});

let root: Root;
let container: HTMLDivElement;
let runtimeRef: ReturnType<typeof useConnectorImport>;
const onImport = jest.fn();
const onImportMCP = jest.fn();
const onImported = jest.fn();

function Harness() {
  runtimeRef = useConnectorImport({ onImport, onImportMCP, onImported });
  return React.createElement(ConnectorImportModal, { runtime: runtimeRef });
}

async function setInputValue(selector: string, value: string) {
  const field = container.querySelector<HTMLInputElement>(selector)!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(field, value);
    field.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

beforeEach(async () => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  jest.resetAllMocks();
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  await act(async () => root.render(React.createElement(Harness)));
  await act(async () => runtimeRef.show());
  await act(async () => runtimeRef.setMode("mcp"));
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
});

it("auto-fills name and valid ID from MCP URL immediately so submit is enabled", async () => {
  await setInputValue("#connector-mcp-url", "https://qiuer.net/mcp/flowCenter");

  const nameInput = container.querySelector<HTMLInputElement>("#connector-mcp-name")!;
  const idInput = container.querySelector<HTMLInputElement>("#connector-mcp-id")!;
  const submitButton = Array.from(container.querySelectorAll<HTMLButtonElement>("button")).find(
    btn => btn.textContent === "connectors.import.submit",
  )!;

  expect(nameInput.value).toBe("flowCenter");
  expect(idInput.value).toBe("flow-center");
  expect(container.querySelector("#connector-mcp-id-error")).toBeNull();
  expect(submitButton.disabled).toBe(false);
});

it("shows an inline ID error with one-click fix and enables submit once repaired", async () => {
  await setInputValue("#connector-mcp-url", "https://qiuer.net/mcp/flowCenter");
  await setInputValue("#connector-mcp-name", "flowCenter");
  await setInputValue("#connector-mcp-id", "flowCenter");

  const idInput = container.querySelector<HTMLInputElement>("#connector-mcp-id")!;
  const idRow = idInput.parentElement!;
  const idField = idRow.parentElement!;
  const nameField = container.querySelector<HTMLInputElement>("#connector-mcp-name")!.parentElement!;
  const errorBox = container.querySelector<HTMLDivElement>("#connector-mcp-id-error")!;
  const submitButton = Array.from(container.querySelectorAll<HTMLButtonElement>("button")).find(
    btn => btn.textContent === "connectors.import.submit",
  )!;

  expect(idInput.getAttribute("data-status")).toBe("error");
  expect(idInput.getAttribute("aria-invalid")).toBe("true");
  expect(idInput.getAttribute("aria-describedby")).toBe("connector-mcp-id-error");
  expect(errorBox).not.toBeNull();
  expect(idField.contains(errorBox)).toBe(true);
  expect(nameField.contains(errorBox)).toBe(false);
  expect(errorBox.textContent).toBe("connectors.import.mcp.invalidIdCase");
  expect(submitButton.disabled).toBe(true);

  const fixButton = idRow.querySelector<HTMLButtonElement>("button")!;
  expect(fixButton.textContent).toBe("connectors.import.mcp.fixId");
  expect(fixButton.getAttribute("title")).toBe('connectors.import.mcp.fixIdTitle:{"id":"flow-center"}');

  await act(async () => fixButton.click());

  expect(idInput.value).toBe("flow-center");
  expect(idInput.getAttribute("data-status")).toBeNull();
  expect(idInput.getAttribute("aria-invalid")).toBeNull();
  expect(idRow.querySelector("button")).toBeNull();
  expect(container.querySelector("#connector-mcp-id-error")).toBeNull();
  expect(submitButton.disabled).toBe(false);
});

it("shows the inline ID error without a fix button when the input has no valid ASCII fallback", async () => {
  await setInputValue("#connector-mcp-url", "https://qiuer.net/mcp/flowCenter");
  await setInputValue("#connector-mcp-name", "流程中心");
  await setInputValue("#connector-mcp-id", "流程中心");

  const idInput = container.querySelector<HTMLInputElement>("#connector-mcp-id")!;
  const errorBox = container.querySelector<HTMLDivElement>("#connector-mcp-id-error")!;
  expect(errorBox).not.toBeNull();
  expect(errorBox.textContent).toBe("connectors.import.mcp.invalidId");
  expect(idInput.parentElement?.querySelector("button")).toBeNull();
});
