import { createContext, useContext } from "react";
import type { GroupHistory, GroupRoom } from "@/shared/data/api/requests/groupChats";

export interface GroupDraft {
  text: string;
  recipients: string[];
  retry?: { requestId: string; message: string; agentId?: string };
}

export interface GroupWorkspace {
  user: string | null;
  refreshIdentity: () => void;
  rooms: GroupRoom[];
  failed: boolean;
  loaded?: boolean;
  current?: GroupRoom;
  select: (id: string) => void;
  close: (roomId?: string) => void;
  drafts: Map<string, GroupDraft>;
}

export const GroupChatContext = createContext<GroupWorkspace | null>(null);
export const useGroupWorkspace = () => useContext(GroupChatContext);
export const useActiveGroup = () => useGroupWorkspace()?.current;

export interface GroupComposerProps {
  roomId: string;
  user: string;
  members: GroupHistory["members"];
  canMention: boolean;
  drafts: Map<string, GroupDraft>;
  onSent: () => void;
}
