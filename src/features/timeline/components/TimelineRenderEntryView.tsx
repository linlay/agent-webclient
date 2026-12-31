import React from "react";
import { Flex } from "antd";
import type { Agent } from "@/features/agents/lib/agentState";
import type { TimelineRenderEntry } from "@/features/timeline/lib/timelineDisplay";
import { formatResponseDuration } from "@/shared/utils/formatResponseDuration";
import { AgentIcon } from "@/shared/icons/agent";
import { MaterialIcon } from "@/shared/ui/MaterialIcon";
import { useI18n } from "@/shared/i18n";
import { TimelineRow } from "./TimelineRow";
import type { AgentSkill } from "@/shared/data/api/dto/agents";

const TASK_GROUP_CLASS_NAME = "timeline-task-group tw:flex tw:flex-col tw:gap-2";
const TASK_GROUP_HEADER_CLASS_NAME =
  "timeline-task-group-header tw:group tw:cursor-pointer tw:appearance-none tw:py-[5px]";
const TASK_GROUP_HEADER_EXPANDED_CLASS_NAME = "is-expanded";
const TASK_GROUP_AGENT_CLASS_NAME =
  "timeline-task-group-agent tw:inline-flex tw:max-w-[160px] tw:shrink-0 tw:items-center tw:gap-[5px] tw:min-w-0";
const TASK_GROUP_AGENT_AVATAR_CLASS_NAME =
  "timeline-task-group-agent-avatar tw:shrink-0";
const TASK_GROUP_AGENT_NAME_CLASS_NAME =
  "timeline-task-group-agent-name tw:min-w-0 tw:overflow-hidden tw:text-ellipsis tw:whitespace-nowrap tw:text-xs tw:font-semibold";
const TASK_GROUP_TITLE_CLASS_NAME =
  "timeline-task-group-title tw:min-w-0 tw:overflow-hidden tw:text-ellipsis tw:whitespace-nowrap tw:text-xs tw:font-semibold";
const TASK_GROUP_STATUS_BASE_CLASS_NAME =
  "timeline-task-group-status tw:h-[7px] tw:w-[7px] tw:shrink-0 tw:rounded-full tw:bg-[color-mix(in_srgb,var(--ink-muted)_84%,transparent)]";
const TASK_GROUP_STATUS_CLASS_BY_STATUS: Record<string, string> = {
  running:
    "tw:animate-[timeline-task-status-flash_1s_infinite] tw:bg-accent-electric",
  completed: "tw:bg-accent-lime",
  success: "tw:bg-accent-lime",
  failed: "tw:bg-accent-danger",
  error: "tw:bg-accent-danger",
  canceled: "tw:bg-accent-warn",
};
const TASK_GROUP_DURATION_CLASS_NAME =
  "timeline-task-group-duration tw:shrink-0 tw:text-[11px] tw:leading-none tw:text-ink-muted";
const TASK_GROUP_ICON_CLASS_NAME =
  "tw:shrink-0 tw:text-lg tw:opacity-0 tw:group-hover:opacity-100";
const TASK_GROUP_ICON_EXPANDED_CLASS_NAME = "tw:opacity-100";
const TASK_GROUP_ERROR_CLASS_NAME =
  "timeline-task-group-error tw:ml-[34px] tw:break-words tw:text-xs tw:leading-[1.45] tw:text-[color-mix(in_srgb,var(--accent-danger)_82%,var(--ink-1))]";
const TASK_GROUP_BODY_CLASS_NAME =
  "timeline-task-group-body tw:flex tw:flex-col tw:gap-2";
const EMPTY_AGENT_SKILLS: readonly AgentSkill[] = [];

function formatTaskStatus(
  status: string,
  t: (key: string, params?: Record<string, unknown>) => string,
): string {
  switch (status) {
    case "running":
      return t("timeline.taskStatus.running");
    case "completed":
      return t("timeline.taskStatus.completed");
    case "failed":
      return t("timeline.taskStatus.failed");
    case "canceled":
      return t("timeline.taskStatus.canceled");
    default:
      return status || t("timeline.taskStatus.default");
  }
}

function resolveTaskGroupAgent(
  entry: Extract<TimelineRenderEntry, { kind: "task-group" }>,
  agents: Agent[],
  fallbackAgentKey: string,
): Agent | null {
  const agentKey = String(entry.subAgentKey || fallbackAgentKey || "").trim();
  if (!agentKey) return null;

  return (
    agents.find((agent) => String(agent?.key || "").trim() === agentKey) || {
      key: agentKey,
      name: agentKey,
    }
  );
}

export interface TimelineRenderEntryViewProps {
  entry: TimelineRenderEntry;
  agents: Agent[];
  skills?: readonly AgentSkill[];
  fallbackAgentKey?: string;
  expandedTaskGroups: Record<string, boolean>;
  onToggleTaskGroup: (key: string) => void;
}

// 每次投影会重建 entry 包装，未修改的节点由 reducer 保留引用。
// 任务头还依赖状态、错误、身份和展开操作，始终重新计算，只复用其叶子行。
function sameLeafEntry(previous: TimelineRenderEntryViewProps, next: TimelineRenderEntryViewProps): boolean {
  const a = previous.entry;
  const b = next.entry;
  if (a.key !== b.key || previous.skills !== next.skills || previous.agents !== next.agents) return false;
  if (a.kind === "node" && b.kind === "node") return a.node === b.node;
  return a.kind === "tool-group" && b.kind === "tool-group" &&
    a.toolName === b.toolName && a.toolLabel === b.toolLabel && a.count === b.count &&
    a.nodes.length === b.nodes.length && a.nodes.every((node, index) => node === b.nodes[index]);
}

export const TimelineRenderEntryView = React.memo(function TimelineRenderEntryViewImpl({
  entry,
  agents,
  skills,
  fallbackAgentKey = "",
  expandedTaskGroups,
  onToggleTaskGroup,
}: TimelineRenderEntryViewProps): React.ReactElement | null {
  const { t } = useI18n();
  const activeAgentSkills = skills ?? EMPTY_AGENT_SKILLS;

  if (entry.kind === "node") {
    if (entry.node.kind === "agent-group") return null;
    return <TimelineRow node={entry.node} agents={agents} skills={activeAgentSkills} />;
  }

  if (entry.kind === "tool-group") {
    return <TimelineRow toolGroup={entry} skills={activeAgentSkills} />;
  }

  const expanded = Boolean(expandedTaskGroups[entry.key]);
  const taskDuration = formatResponseDuration(entry.durationMs, t);
  const statusText = formatTaskStatus(entry.status, t);
  const taskAgent = resolveTaskGroupAgent(
    entry,
    agents,
    fallbackAgentKey,
  );

  return (
    <section className={TASK_GROUP_CLASS_NAME}>
      <Flex data-agent-identity=""
        className={[
          TASK_GROUP_HEADER_CLASS_NAME,
          expanded ? TASK_GROUP_HEADER_EXPANDED_CLASS_NAME : "",
        ]
          .filter(Boolean)
          .join(" ")}
        align="center"
        gap={8}
        role="button"
        tabIndex={0}
        aria-expanded={expanded}
        onClick={() => onToggleTaskGroup(entry.key)}
        onKeyDown={(event) => {
          if (event.key !== "Enter" && event.key !== " ") return;
          event.preventDefault();
          onToggleTaskGroup(entry.key);
        }}
      >
        {taskAgent ? (
          <span className={TASK_GROUP_AGENT_CLASS_NAME}>
            <AgentIcon
              icon={taskAgent.icon} mode={taskAgent.mode}
              type="agent"
              props={{
                icon: {
                  className: TASK_GROUP_AGENT_AVATAR_CLASS_NAME,
                  width: 20,
                  height: 20,
                },
                avatar: {
                  className: TASK_GROUP_AGENT_AVATAR_CLASS_NAME,
                  size: 20,
                },
              }}
            />
            <span className={TASK_GROUP_AGENT_NAME_CLASS_NAME}>
              {taskAgent.name || taskAgent.key}
            </span>
          </span>
        ) : null}
        <span className={TASK_GROUP_TITLE_CLASS_NAME}>
          {entry.taskName || entry.taskId}
        </span>
        <span
          className={[
            TASK_GROUP_STATUS_BASE_CLASS_NAME,
            TASK_GROUP_STATUS_CLASS_BY_STATUS[entry.status || "unknown"] || "",
          ]
            .filter(Boolean)
            .join(" ")}
          aria-label={statusText}
          title={statusText}
        />
        {taskDuration ? (
          <span className={TASK_GROUP_DURATION_CLASS_NAME}>{taskDuration}</span>
        ) : null}
        <MaterialIcon
          className={[
            TASK_GROUP_ICON_CLASS_NAME,
            expanded ? TASK_GROUP_ICON_EXPANDED_CLASS_NAME : "",
          ]
            .filter(Boolean)
            .join(" ")}
          name={expanded ? "expand_more" : "chevron_right"}
        />
      </Flex>
      {entry.error ? (
        <div className={TASK_GROUP_ERROR_CLASS_NAME}>{entry.error}</div>
      ) : null}
      {expanded ? (
        <div className={TASK_GROUP_BODY_CLASS_NAME}>
          {entry.renderEntries.map((childEntry) => (
            <TimelineRenderEntryView
              key={childEntry.key}
              entry={childEntry}
              agents={agents}
              skills={activeAgentSkills}
              fallbackAgentKey={fallbackAgentKey}
              expandedTaskGroups={expandedTaskGroups}
              onToggleTaskGroup={onToggleTaskGroup}
            />
          ))}
        </div>
      ) : null}
    </section>
  );
}, sameLeafEntry);
