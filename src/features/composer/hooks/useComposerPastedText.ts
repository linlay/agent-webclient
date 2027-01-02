import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import type { ClipboardEvent, RefObject } from "react";
import type { TextAreaRef } from "antd/es/input/TextArea";
import type { ComposerState } from "../lib/composerState";
import {
  expandPastedText,
  insertPastedText,
  removePastedText,
  serializePastedTextDraft,
  shouldCollapsePastedText,
  updatePastedText,
  updatePastedTextInput,
  type PastedTextDraft,
} from "../lib/pastedText";

interface PastedTextSnapshot {
  value: string;
  draft: PastedTextDraft;
}

type Snapshots = Record<string, PastedTextSnapshot>;
type DraftOwners = Pick<ComposerState, "composerDraftByChatId" | "submissionDrafts" | "failedSubmissions" | "pendingSteers">;

// Route loading can unmount the input. Keep the last layout per chat while
// browsing input history, and release it after clearing or successful delivery.
export function usePastedTextSnapshots({ composerDraftByChatId, submissionDrafts, failedSubmissions, pendingSteers }: DraftOwners) {
  const store = useState<Snapshots>({});
  const [snapshots, setSnapshots] = store;
  useEffect(() => {
    const stale = Object.entries(snapshots).filter(([chatId, { value }]) =>
      !composerDraftByChatId[chatId] &&
      !pendingSteers[chatId]?.some(item => item.message === value) &&
      !Object.values(submissionDrafts).some(item => item.chatId === chatId && item.message === value) &&
      !failedSubmissions.some(item => item.chatId === chatId && item.message === value)
    );
    if (!stale.length) return;
    setSnapshots(current => {
      const next = { ...current };
      for (const [key, snapshot] of stale) {
        if (next[key] === snapshot) delete next[key];
      }
      return next;
    });
  }, [composerDraftByChatId, submissionDrafts, failedSubmissions, pendingSteers, snapshots, setSnapshots]);
  return store;
}

export const PastedTextSnapshotsContext = createContext<ReturnType<typeof usePastedTextSnapshots> | null>(null);

interface UseComposerPastedTextInput {
  value: string;
  scopeKey: string;
  plainTextPaste?: boolean;
  onChange: (value: string) => void;
  onFilePaste: (event: ClipboardEvent<HTMLTextAreaElement>) => void;
  textareaRef: RefObject<TextAreaRef>;
}

export function useComposerPastedText({ value, scopeKey, plainTextPaste, onChange, onFilePaste, textareaRef }: UseComposerPastedTextInput) {
  const local = useState<Snapshots>({});
  const [snapshots, setSnapshots] = useContext(PastedTextSnapshotsContext) ?? local;
  const snapshot = plainTextPaste ? undefined : snapshots[scopeKey];
  const draft = snapshot?.value === value ? snapshot.draft : { input: value, pastes: [] };
  const selectionRef = useRef<{ value: string; start: number; end: number } | null>(null);

  const captureSelection = useCallback((event: { currentTarget: HTMLTextAreaElement }) => {
    const input = event.currentTarget;
    selectionRef.current = { value: input.value, start: input.selectionStart, end: input.selectionEnd };
  }, []);

  const commit = useCallback((next: PastedTextDraft) => {
    const nextValue = serializePastedTextDraft(next);
    setSnapshots(current => {
      const updated = { ...current };
      if (next.pastes.length) updated[scopeKey] = { value: nextValue, draft: next };
      else delete updated[scopeKey];
      return updated;
    });
    onChange(nextValue);
  }, [onChange, scopeKey, setSnapshots]);

  const focusInput = useCallback((position?: number) => {
    window.requestAnimationFrame(() => {
      const input = textareaRef.current?.resizableTextArea?.textArea;
      input?.focus();
      if (position !== undefined) input?.setSelectionRange(position, position);
    });
  }, [textareaRef]);

  const handlePaste = useCallback((event: ClipboardEvent<HTMLTextAreaElement>) => {
    captureSelection(event);
    onFilePaste(event);
    if (event.defaultPrevented || event.clipboardData?.files?.length) return;
    const text = event.clipboardData.getData("text/plain");
    if (!shouldCollapsePastedText(text)) return;
    event.preventDefault();
    const { selectionStart, selectionEnd } = event.currentTarget;
    const id = globalThis.crypto?.randomUUID?.() ?? `paste-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    commit(insertPastedText(draft, { id, text }, selectionStart, selectionEnd));
    focusInput(selectionStart);
  }, [captureSelection, commit, draft, focusInput, onFilePaste]);

  const handleInputChange = useCallback((input: string, caret?: number) => {
    const selection = selectionRef.current?.value === draft.input ? selectionRef.current : undefined;
    selectionRef.current = null;
    if (draft.pastes.length) commit(updatePastedTextInput(draft, input, selection, caret));
    else if (snapshot) commit({ input, pastes: [] });
    else onChange(input);
  }, [commit, draft, onChange, snapshot]);

  const removePaste = useCallback((id: string) => {
    commit(removePastedText(draft, id));
    focusInput();
  }, [commit, draft, focusInput]);

  const updatePaste = useCallback((id: string, text: string) => {
    commit(updatePastedText(draft, id, text));
  }, [commit, draft]);

  /** Optional `text` carries unsaved edits from the preview editor into the input. */
  const expandPaste = useCallback((id: string, text?: string) => {
    const paste = draft.pastes.find(item => item.id === id);
    if (!paste) return;
    const content = text ?? paste.text;
    commit(content ? expandPastedText(updatePastedText(draft, id, content), id) : removePastedText(draft, id));
    focusInput(paste.offset + content.length);
  }, [commit, draft, focusInput]);

  return { inputValue: draft.input, pastes: draft.pastes, captureSelection, handlePaste, handleInputChange, removePaste, updatePaste, expandPaste };
}
