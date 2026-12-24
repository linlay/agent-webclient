import { useCallback, useEffect, useMemo, useState } from "react";
import { isGatewayBackendMode } from "@/shared/config/backendMode";
import { getGatewaySession } from "@/shared/data/auth/gatewaySession";
import { groupChats, type GroupHistory, type GroupPost, type GroupRoom } from "@/shared/data/api/requests/groupChats";
import { useI18n } from "@/shared/i18n";
import { useAppMessage } from "@/shared/ui/useAppMessage";
import { useGroupWorkspace, type GroupComposerProps } from "../components/GroupChatContext";
import { refreshGroups, useGroupRefresh } from "../components/GroupChats";

interface GroupTimeline {
  posts: GroupPost[];
  members: GroupHistory["members"];
  older: boolean;
  loadingOlder: boolean;
  loaded: boolean;
  failed: boolean;
  firstIndex: number;
}

export interface ActiveGroup extends GroupTimeline {
  key: string;
  room: GroupRoom;
  user: string;
  canMention: boolean;
  composer?: GroupComposerProps;
  close: () => void;
  onExit: () => void;
  earlier: () => Promise<void>;
  onBottomChange: (atBottom: boolean) => void;
  followOutput: (atBottom: boolean) => "auto" | false;
}

// Public membership, history, pagination and read state stay scoped to a room.
export function useGroupChat(): ActiveGroup | undefined {
  const workspace = useGroupWorkspace();
  const room = workspace?.current;
  const id = room?.chatId ?? "";
  const user = workspace?.user || "";
  const close = workspace?.close;
  const drafts = workspace?.drafts;
  const { t } = useI18n();
  const toast = useAppMessage();
  // Give each visit a distinct cursor, even after A -> B -> A. Late responses
  // cannot advance another room's cursor, restore old members or mark it read.
  const source = useMemo(() => ({
    key: JSON.stringify([user, id]), cursor: 0, read: 0, reading: false, atBottom: false, follow: false,
  }), [id, user]);
  const initial = () => ({
    source, posts: [] as GroupPost[], members: [] as GroupHistory["members"], loaded: false,
    failed: false, older: false, loadingOlder: false,
    // Virtuoso needs a positive base to preserve positions when prepending.
    firstIndex: 1_000_000_000,
  });
  const [timeline, setTimeline] = useState(initial);
  if (timeline.source !== source) setTimeline(initial);
  const update = useCallback((change: (prev: GroupTimeline) => Partial<GroupTimeline>) => {
    setTimeline(prev => prev.source === source ? { ...prev, ...change(prev) } : prev);
  }, [source]);
  const onExit = useCallback(() => {
    drafts?.delete(id);
    close?.(id);
    refreshGroups();
  }, [close, drafts, id]);

  useEffect(() => {
    if (!id || !user) return;
    const onFailure = (event: Event) => {
      if ((event as CustomEvent).detail?.groupId === id) toast.warning(t("groupChats.replyFailure"));
    };
    window.addEventListener("agent:group-reply-failed", onFailure);
    return () => window.removeEventListener("agent:group-reply-failed", onFailure);
  }, [id, user, toast, t]);

  const markRead = useCallback(async () => {
    if (!source.atBottom || document.hidden || !document.hasFocus() || source.reading) return;
    const end = source.cursor;
    if (end <= source.read) return;
    source.reading = true;
    try {
      await groupChats.read(id, end);
      source.read = end;
    } catch {
      // Retry on focus, refresh or scroll.
    } finally {
      source.reading = false;
    }
  }, [id, source]);
  const load = useCallback(async (active: () => boolean) => {
    try {
      for (;;) {
        const after = source.cursor;
        const { data } = await groupChats.history(id, after ? { after } : undefined);
        if (!active()) return;
        const last = data.messages.at(-1);
        if (last) source.cursor = last.id;
        update(prev => ({
          members: data.members,
          posts: last ? [...prev.posts, ...data.messages] : prev.posts,
          older: after ? prev.older : data.more, loaded: true, failed: false,
        }));
        if (!after || !data.more || !last) break;
      }
      void markRead();
    } catch (err) {
      if (!active()) return;
      if ((err as { status?: number }).status === 404) {
        toast.warning(t("groupChats.removed"));
        onExit();
      } else update(() => ({ failed: true }));
    }
  }, [id, markRead, onExit, source, t, toast, update]);
  useGroupRefresh(load, Boolean(id && user));

  async function earlier() {
    if (timeline.loadingOlder || !timeline.posts.length) return;
    update(() => ({ loadingOlder: true }));
    try {
      const { data } = await groupChats.history(id, { before: timeline.posts[0].id });
      update(prev => ({
        posts: [...data.messages, ...prev.posts], older: data.more,
        firstIndex: prev.firstIndex - data.messages.length,
      }));
    } catch {
      toast.error(t("groupChats.failure"));
    } finally {
      update(() => ({ loadingOlder: false }));
    }
  }

  if (!room || !close || !drafts) return undefined;
  const members = timeline.members.map(m => m.agentKey ? m : { ...m, name: groupMemberName(m.id, m.name, t("groupChats.member")) });
  const canMention = !isGatewayBackendMode() || getGatewaySession()?.features?.groupMentions === true;
  return {
    ...timeline, members, key: source.key, room, user, canMention, close, onExit, earlier,
    onBottomChange(atBottom) {
      source.atBottom = atBottom;
      if (atBottom) void markRead();
    },
    followOutput(atBottom) {
      const follow = source.follow || atBottom;
      source.follow = false;
      return follow ? "auto" : false;
    },
    composer: user ? { roomId: id, user, members, canMention, drafts, onSent: () => {
      source.follow = true;
      refreshGroups();
    } } : undefined,
  };
}

export function groupMemberName(id: string, name: string, fallback: string) {
  return name && name !== id ? name : fallback + " " + id.slice(0, 5).toUpperCase();
}
