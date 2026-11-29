import { agentDisplayName } from "@/shared/utils/agentDisplayName";
import type { Agent } from "@/features/agents/lib/agentState";
import { MaterialIcon } from "@/shared/icons/material";
import { useI18n } from "@/shared/i18n";
import { AgentSwitcherPopover } from "@/features/workers/components/AgentSwitcherPopover";
import { buildTimelineAgentOptions } from "@/features/workers/lib/agentSelection";
import type { WorkerRow } from "@/features/workers/lib/workerState";
import { ComposerGitBranch } from "./ComposerGitBranch";
import styles from "./ComposerContextBar.module.css";

interface ComposerContextBarProps {
  agents: readonly Agent[];
  currentAgent?: Agent | null;
  workerRows?: WorkerRow[];
  currentAgentKey: string;
  currentWorkerName?: string;
  isCoder: boolean;
  isKbase?: boolean;
  disabled?: boolean;
  onSelectAgent: (agentKey: string) => void;
}

export function ComposerContextBar({
  agents,
  currentAgent: definition,
  workerRows = [],
  currentAgentKey,
  currentWorkerName,
  isCoder,
  isKbase = false,
  disabled = false,
  onSelectAgent,
}: ComposerContextBarProps) {
  const { t } = useI18n();
  const currentAgent = definition?.key === currentAgentKey ? definition : null;
  const summary = agents.find(agent => agent.key === currentAgentKey);
  const displayName = currentAgent?.name
    ? agentDisplayName(currentAgent.name, summary?.deviceName)
    : currentWorkerName || (summary && agentDisplayName(summary.name, summary.deviceName)) || currentAgentKey || t("composer.context.selectAgent");
  const currentWorker = currentAgentKey ? {
    type: "agent" as const, sourceId: currentAgentKey, displayName,
    role: currentAgent?.role || "",
  } : null;
  const options = buildTimelineAgentOptions({ agents: [...agents], workerRows, currentWorker });
  const selectionDisabled = disabled || options.length === 0;
  return (
    <div className={styles.bar} role="group" aria-label={t("composer.context.label")}>
      <AgentSwitcherPopover
        currentWorker={currentWorker}
        options={options}
        disabled={selectionDisabled}
        containerClassName={styles.switcher}
        onSelectAgent={(key) => { if (key !== currentAgentKey) onSelectAgent(key); }}
        renderTrigger={(open) => (
          <button
            type="button"
            className={styles.agent}
            disabled={selectionDisabled}
            aria-label={t("composer.context.selectAgent")}
            aria-haspopup="listbox"
            aria-expanded={open}
            title={displayName}
          >
            {isKbase ? (
              <span className={styles.kbaseIcon} data-agent-type-icon="kbase" aria-hidden="true" />
            ) : isCoder ? (
              <MaterialIcon name="code" className={styles.typeIcon} />
            ) : (
              <MaterialIcon name="agent_type" className={styles.typeIcon} />
            )}
            <span className={styles.agentLabel}>{displayName}</span>
            <MaterialIcon name="expand_more" />
          </button>
        )}
      />
      <ComposerGitBranch
        key={`${currentAgentKey}:${currentAgent?.workspaceDir || ""}`}
        agentKey={currentAgentKey}
        workspaceDir={currentAgent?.workspaceDir}
        disabled={disabled}
      />
    </div>
  );
}
