/** @jest-environment jsdom */
import React, { act, useRef } from "react";
import { createRoot, type Root } from "react-dom/client";
import type { TextAreaRef } from "antd/es/input/TextArea";
import { ComposerInput } from "./ComposerInput";

jest.mock("antd", () => ({
  Input: {
    TextArea: React.forwardRef((props: Record<string, any>, ref: any) => (
      <textarea
        ref={ref}
        id={props.id}
        placeholder={props.placeholder}
        value={props.value}
        onChange={props.onChange}
      />
    )),
  },
  Tooltip: ({ children }: any) => <>{children}</>,
  Modal: ({ open, children }: any) => (open ? <div>{children}</div> : null),
}));
jest.mock("@/shared/i18n", () => ({
  useI18n: () => ({ t: (key: string) => key }),
  t: (key: string) => key,
}));

function pointer(type: string, init: { clientX?: number; clientY?: number } = {}) {
  const event = new MouseEvent(type, {
    bubbles: true,
    cancelable: true,
    button: 0,
    clientX: init.clientX ?? 0,
    clientY: init.clientY ?? 0,
  });
  Object.defineProperty(event, "pointerType", { value: "mouse" });
  return event;
}

describe("ComposerInput hold to speak", () => {
  let root: Root;
  let container: HTMLDivElement;
  const onHoldSpeakStart = jest.fn();
  const onHoldSpeakEnd = jest.fn();

  function render(holdToSpeak: boolean, disabled = false) {
    function Harness() {
      const textareaRef = useRef<TextAreaRef>(null);
      return (
        <ComposerInput
          isVoiceMode={false}
          isFrontendActive={false}
          isTimelineEmpty={false}
          inputValue=""
          currentWorkerName=""
          voiceStatus="idle"
          voiceError=""
          partialUserText=""
          partialAssistantText=""
          onInputChange={() => {}}
          onKeyDown={() => {}}
          onPaste={() => {}}
          onCompositionStart={() => {}}
          onCompositionEnd={() => {}}
          textareaRef={textareaRef}
          disabled={disabled}
          holdToSpeak={holdToSpeak}
          onHoldSpeakStart={onHoldSpeakStart}
          onHoldSpeakEnd={onHoldSpeakEnd}
        />
      );
    }
    act(() => root.render(<Harness />));
  }

  function wrapper() {
    return container.querySelector(".composer-input-wrapper")!;
  }

  beforeEach(() => {
    jest.useFakeTimers();
    onHoldSpeakStart.mockClear();
    onHoldSpeakEnd.mockClear();
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    container = document.createElement("div");
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    jest.useRealTimers();
  });

  it("starts on a long press and ends when the button is released", () => {
    render(true);
    const textarea = () => container.querySelector("textarea")!;
    expect(textarea().placeholder).toBe("composer.input.placeholder.holdToSpeak");
    act(() => {
      wrapper().dispatchEvent(pointer("pointerdown"));
      jest.advanceTimersByTime(400);
    });
    expect(onHoldSpeakStart).toHaveBeenCalledTimes(1);
    expect(wrapper().getAttribute("data-hold-speaking")).toBe("true");
    expect(textarea().placeholder).toBe("composer.speech.holding");
    act(() => window.dispatchEvent(pointer("pointerup")));
    expect(onHoldSpeakEnd).toHaveBeenCalledTimes(1);
    expect(wrapper().getAttribute("data-hold-speaking")).toBeNull();
    expect(textarea().placeholder).toBe("composer.input.placeholder.holdToSpeak");
  });

  it("ignores a short click", () => {
    render(true);
    act(() => {
      wrapper().dispatchEvent(pointer("pointerdown"));
      jest.advanceTimersByTime(100);
      window.dispatchEvent(pointer("pointerup"));
      jest.advanceTimersByTime(400);
    });
    expect(onHoldSpeakStart).not.toHaveBeenCalled();
    expect(onHoldSpeakEnd).not.toHaveBeenCalled();
  });

  it("cancels when the pointer drags before the hold threshold", () => {
    render(true);
    act(() => {
      wrapper().dispatchEvent(pointer("pointerdown"));
      window.dispatchEvent(pointer("pointermove", { clientX: 40, clientY: 0 }));
      jest.advanceTimersByTime(400);
    });
    expect(onHoldSpeakStart).not.toHaveBeenCalled();
  });

  it("stops holding when the window loses focus", () => {
    render(true);
    act(() => {
      wrapper().dispatchEvent(pointer("pointerdown"));
      jest.advanceTimersByTime(400);
    });
    expect(onHoldSpeakStart).toHaveBeenCalledTimes(1);
    act(() => window.dispatchEvent(new Event("blur")));
    expect(onHoldSpeakEnd).toHaveBeenCalledTimes(1);
  });

  it("does nothing when hold to speak is disabled", () => {
    render(false);
    expect(container.querySelector("textarea")!.placeholder).toBe(
      "composer.input.placeholder.default",
    );
    act(() => {
      wrapper().dispatchEvent(pointer("pointerdown"));
      jest.advanceTimersByTime(400);
      window.dispatchEvent(pointer("pointerup"));
    });
    expect(onHoldSpeakStart).not.toHaveBeenCalled();
    expect(onHoldSpeakEnd).not.toHaveBeenCalled();
  });

  it("keeps the voice hint while temporarily disabled but ignores long press", () => {
    render(true, true);
    expect(container.querySelector("textarea")!.placeholder).toBe(
      "composer.input.placeholder.holdToSpeak",
    );
    act(() => {
      wrapper().dispatchEvent(pointer("pointerdown"));
      jest.advanceTimersByTime(400);
      window.dispatchEvent(pointer("pointerup"));
    });
    expect(onHoldSpeakStart).not.toHaveBeenCalled();
    expect(onHoldSpeakEnd).not.toHaveBeenCalled();
  });
});
