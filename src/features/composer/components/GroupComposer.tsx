import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { Popover } from "antd";
import type { TextAreaRef } from "antd/es/input/TextArea";
import { createRequestId } from "@/shared/data/api/http";
import { groupChats, type GroupHistory } from "@/shared/data/api/requests/groupChats";
import { useAppMessage } from "@/shared/ui/useAppMessage";
import { useI18n } from "@/shared/i18n";
import { UiButton } from "@/shared/ui/UiButton";
import { MaterialIcon } from "@/shared/ui/MaterialIcon";
import { SkinVisual } from "@/shared/ui/SkinVisual";
import { isMobilePath } from "@/shared/utils/mobileRoutes";
import type { GroupComposerProps, GroupDraft } from "@/features/chats/components/GroupChatContext";
import { ComposerInput } from "./ComposerInput";
import {
  COMPOSER_AREA_CLASS, COMPOSER_LAYOUT_CLASS, COMPOSER_PILL_CLASS, COMPOSER_STACK_CLASS, SEND_BUTTON_CLASS,
} from "./composerClasses";
import styles from "./GroupComposer.module.css";

type Member = GroupHistory["members"][number];
interface Picker { start: number; end: number; filter: string; index: number; left: number; top: number }

// Match line wraps in the textarea, including text after the caret in a long word.
function caretAnchor(input: HTMLTextAreaElement, position: number) {
  const style = getComputedStyle(input);
  const mirror = document.createElement("div");
  Object.assign(mirror.style, {
    position: "fixed", visibility: "hidden", whiteSpace: "pre-wrap", overflowWrap: "break-word",
    width: input.clientWidth + "px", boxSizing: "border-box", padding: style.padding,
    font: style.font, lineHeight: style.lineHeight, letterSpacing: style.letterSpacing,
  });
  mirror.textContent = input.value.slice(0, position);
  const marker = document.createElement("span");
  marker.textContent = input.value.slice(position) || "\u200b";
  mirror.append(marker);
  document.body.append(mirror);
  const left = marker.offsetLeft - input.scrollLeft;
  const top = marker.offsetTop - input.scrollTop;
  mirror.remove();
  const width = Math.min(300, innerWidth * 0.72) + 24;
  return { left: Math.max(0, Math.min(left, input.clientWidth - width)), top: Math.max(0, top) };
}

export function GroupComposer({ roomId, user, members, drafts, canMention, onSent }: GroupComposerProps) {
  const { t } = useI18n();
  const toast = useAppMessage();
  const input = useRef<TextAreaRef>(null);
  const mobile = isMobilePath(location.pathname);
  useEffect(() => {
    if (!mobile) input.current?.focus({ preventScroll: true });
  }, [mobile]);
  const [draft, setDraft] = useState<GroupDraft>(() => drafts.get(roomId) ?? { text: "", recipients: [] });
  const [sending, setSending] = useState(false);
  const [picker, setPicker] = useState<Picker>();
  const composing = useRef(false);
  const pasting = useRef(false);
  const menuId = useId();
  const selected = draft.recipients.flatMap(id => members.filter(m => m.id === id));
  const agent = selected.find(m => m.agentKey);
  const eligible = members.filter(m => m.id !== user && !draft.recipients.includes(m.id)
    && (!m.agentKey || (canMention && !agent))
    && (!picker?.filter || [m.name, m.agentKey].some(name => name?.toLowerCase().includes(picker.filter))));
  const people = eligible.filter(m => !m.agentKey);
  const bots = eligible.filter(m => m.agentKey);
  const choices = [...people, ...bots];
  const active = picker ? choices[picker.index] ?? choices[0] : undefined;
  const mention = agent?.agentKey && canMention ? { memberId: agent.id, key: agent.agentKey, name: agent.name } : undefined;
  // The current protocol only gives a selected agent a structured identity.
  const message = [...selected.filter(m => !m.agentKey).map(m => "@" + m.name), draft.text.trim()].join(" ").trim();
  const retry = draft.retry?.message === message && draft.retry?.agentId === mention?.memberId ? draft.retry : undefined;
  const stale = selected.length !== draft.recipients.length || Boolean(agent && !canMention);
  const sendDisabled = sending || stale || !draft.text.trim();
  const field = () => input.current?.resizableTextArea?.textArea;
  function change(next: GroupDraft) {
    if (next.text || next.recipients.length) drafts.set(roomId, next);
    else drafts.delete(roomId);
    setDraft(next);
  }
  function focus(position?: number) {
    requestAnimationFrame(() => {
      const node = field();
      node?.focus();
      if (position !== undefined) node?.setSelectionRange(position, position);
    });
  }
  function edit(text: string) {
    change({ ...draft, text });
    const node = field();
    const end = node?.selectionStart ?? text.length;
    const match = /@([^\s@]*)$/u.exec(text.slice(0, end));
    const pasted = pasting.current;
    pasting.current = false;
    if (!node || !match || pasted || (match.index && /[a-z0-9._%+-]/i.test(text[match.index - 1]))) {
      setPicker(undefined);
      return;
    }
    setPicker({ start: match.index, end, filter: match[1].toLowerCase(), index: 0, ...caretAnchor(node, end) });
  }
  function choose(member: Member) {
    if (!picker || sending) return;
    const { start, end } = picker;
    change({ ...draft, text: draft.text.slice(0, start) + draft.text.slice(end), recipients: [...draft.recipients, member.id] });
    setPicker(undefined);
    focus(start);
  }
  function remove(id: string) {
    change({ ...draft, recipients: draft.recipients.filter(item => item !== id) });
    setPicker(undefined);
    focus();
  }
  async function send() {
    if (sendDisabled) return;
    if (new TextEncoder().encode(message).length > 16384) {
      toast.error(t("groupChats.limit"));
      return;
    }
    const requestId = retry?.requestId ?? createRequestId("group");
    const pending = { ...draft, retry: { requestId, message, agentId: mention?.memberId } };
    drafts.set(roomId, pending);
    setPicker(undefined);
    setSending(true);
    try {
      await groupChats.send(roomId, requestId, message, mention);
      if (drafts.get(roomId) === pending) change({ text: "", recipients: [] });
      onSent();
    } catch (error) {
      if (mention && (error as { status?: number }).status === 409) toast.warning(t("groupChats.agentUnavailable"));
      setDraft(pending);
    } finally {
      setSending(false);
      focus();
    }
  }
  function keyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.nativeEvent.isComposing || composing.current || event.keyCode === 229) return;
    const { key, currentTarget: node } = event;
    const enter = key === "Enter" && !event.shiftKey && (!mobile || event.metaKey || event.ctrlKey);
    if (picker) {
      if (key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        setPicker(undefined);
        return;
      }
      if (active && (key === "ArrowUp" || key === "ArrowDown")) {
        event.preventDefault();
        const index = (choices.indexOf(active) + (key === "ArrowUp" ? -1 : 1) + choices.length) % choices.length;
        setPicker({ ...picker, index });
        document.getElementById(menuId + index)?.scrollIntoView?.({ block: "nearest" });
        return;
      }
      if (active && (enter || key === "Tab")) {
        event.preventDefault();
        choose(active);
        return;
      }
      if (["ArrowLeft", "ArrowRight", "Home", "End"].includes(key)) setPicker(undefined);
    }
    if (key === "Backspace" && !node.selectionStart && !node.selectionEnd && draft.recipients.length) {
      event.preventDefault();
      remove(draft.recipients[draft.recipients.length - 1]);
    } else if (enter) {
      event.preventDefault();
      if (!event.repeat) void send();
    }
  }
  const suggestions = (
    <div id={menuId} className={styles.menu} role="listbox" aria-label={t("groupChats.mention")}>
      {[people, bots].map((list, section) => !list.length ? null : (
        <div key={section}>
          <div className={styles.label}>{t(section ? "groupChats.agent" : "groupChats.people")}</div>
          {list.map(member => (
            <button type="button" key={member.id} id={menuId + choices.indexOf(member)}
              role="option" aria-selected={member === active}
              onPointerDown={e => e.preventDefault()} onClick={() => choose(member)}>
              <MaterialIcon name={member.agentKey ? "smart_toy" : "person"} />
              <span className={styles.optionName}>@{member.name}</span>{member.agentKey && <small>{member.agentKey}</small>}
            </button>
          ))}
        </div>
      ))}
      {!choices.length && <small>{t("groupChats.noMatch")}</small>}
      {bots.length > 0 && <small>{t("groupChats.agentsInfo")}</small>}
    </div>
  );
  const sendLabel = t(retry ? "groupChats.retry" : "groupChats.send");
  return (
    <div className={COMPOSER_AREA_CLASS}>
      <div className={COMPOSER_LAYOUT_CLASS}>
        <div className={COMPOSER_STACK_CLASS}>
          <div className={COMPOSER_PILL_CLASS}>
            {retry && <small role="alert">{t("groupChats.sendFailure")}</small>}
            {draft.recipients.length > 0 && (
              <div className={styles.chips}>
                {draft.recipients.map(id => {
                  const member = selected.find(m => m.id === id);
                  const name = member?.name ?? t("groupChats.removedMember");
                  return <button type="button" key={id} disabled={sending} onClick={() => remove(id)}
                    aria-label={t("groupChats.unselect") + " @" + name} data-agent={Boolean(member?.agentKey)}>
                    <MaterialIcon name={member?.agentKey ? "smart_toy" : "person"} />
                    <span>@{name}</span><MaterialIcon name="close" />
                  </button>;
                })}
              </div>
            )}
            <div className={styles.editor}
              onPointerDown={event => {
                // React also bubbles pointer events from the portal containing the choices.
                if (event.currentTarget.contains(event.target as Node)) setPicker(undefined);
              }}
              onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setPicker(undefined); }}>
              {picker && <Popover open trigger={[]} autoAdjustOverflow={false} placement="topLeft" arrow={false} content={suggestions}>
                <span className={styles.anchor} style={{ top: picker.top, left: picker.left }} />
              </Popover>}
              <ComposerInput isVoiceMode={false} isFrontendActive={false} isTimelineEmpty={false}
                disabled={sending} inputValue={draft.text} draftScopeKey={roomId} placeholder={t("groupChats.input")}
                currentWorkerName="" voiceStatus="idle" voiceError="" partialUserText="" partialAssistantText=""
                textareaRef={input} onInputChange={edit} onKeyDown={keyDown} plainTextPaste
                onPaste={() => {
                  pasting.current = true;
                  setPicker(undefined);
                  requestAnimationFrame(() => { pasting.current = false; });
                }}
                onCompositionStart={() => { composing.current = true; }} onCompositionEnd={() => { composing.current = false; }} />
            </div>
            <div className={styles.actions}>
              <UiButton type="button" variant="ghost" size="sm" iconOnly disabled={sending}
                aria-label={t("groupChats.mention")} title={t("groupChats.mention")}
                onMouseDown={e => e.preventDefault()} onClick={() => {
                  const node = field();
                  if (!node) return;
                  node.focus();
                  const start = node.selectionStart;
                  setPicker({ start, end: start, filter: "", index: 0, ...caretAnchor(node, start) });
                }}>@</UiButton>
              <UiButton variant="primary" size="sm" iconOnly aria-label={sendLabel} title={sendLabel}
                className={SEND_BUTTON_CLASS} disabled={sendDisabled} onClick={send}>
                <SkinVisual slot="chat.send"><MaterialIcon name="arrow_upward" /></SkinVisual>
              </UiButton>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
