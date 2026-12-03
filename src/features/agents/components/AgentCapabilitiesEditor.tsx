import React from "react";
import { Input, Popover, Tooltip } from "antd";
import type { MaterialIconName } from "@/shared/ui/MaterialIcon";
import { MaterialIcon } from "@/shared/ui/MaterialIcon";
import { UiButton } from "@/shared/ui/UiButton";
import type {
  AgentSkillOption,
  AgentToolOption,
} from "@/features/agents/lib/agentOptions";

export type AgentToolFilter = "all" | "file" | "desktop" | "system";

export interface AgentCapabilitiesEditorProps {
  connectors?: React.ReactNode;
  toolsManagementDisabled?: boolean;
  contextOptions: Array<{
    value: string;
    label: string;
    icon: MaterialIconName;
    description: string;
  }>;
  contextTags: string[];
  tools: string[];
  skills: string[];
  filteredTools: AgentToolOption[];
  selectedTools: AgentToolOption[];
  filteredSkills: AgentSkillOption[];
  selectedSkills: AgentSkillOption[];
  toolFilter: AgentToolFilter;
  toolSearchText: string;
  skillSearchText: string;
  toolsExpanded: boolean;
  skillsExpanded: boolean;
  canImportPrivateSkill: boolean;
  skillsManagementDisabled: boolean;
  t: (key: string, vars?: Record<string, unknown>) => string;
  getToolCategory: (tool: AgentToolOption) => Exclude<AgentToolFilter, "all">;
  getToolSourceLabel: (tool: AgentToolOption) => string;
  onContextTagsChange: (value: string[]) => void;
  onToolsChange: (value: string[]) => void;
  onSkillToggle: (skillId: string, enabled: boolean) => void;
  onToolFilterChange: (value: AgentToolFilter) => void;
  onToolSearchTextChange: (value: string) => void;
  onSkillSearchTextChange: (value: string) => void;
  onToolsExpandedChange: (value: boolean) => void;
  onSkillsExpandedChange: (value: boolean) => void;
  onImportPrivateSkill: () => void;
}

function toolIcon(category: Exclude<AgentToolFilter, "all">): MaterialIconName {
  if (category === "file") return "description";
  if (category === "desktop") return "terminal";
  return "settings";
}

export const AgentCapabilitiesEditor: React.FC<AgentCapabilitiesEditorProps> = (props) => (
  <div className="agent-context-capabilities">
    <section className="agent-context-block" aria-labelledby="agent-context-heading">
      <h4 id="agent-context-heading">{props.t("agentConsole.context.title")}</h4>
      <div
        className="agent-choice-grid agent-context-choice-grid"
        role="group"
        aria-labelledby="agent-context-heading"
      >
        {props.contextOptions.map((option) => {
          const checked = props.contextTags.includes(option.value);
          return (
            <label
              key={option.value}
              className={`agent-choice-card ${checked ? "is-selected" : ""}`}
            >
              <input
                type="checkbox"
                checked={checked}
                onChange={() =>
                  props.onContextTagsChange(
                    checked
                      ? props.contextTags.filter((key) => key !== option.value)
                      : [...props.contextTags, option.value],
                  )
                }
              />
              <MaterialIcon name={option.icon} />
              <span className="agent-choice-card-copy">
                <span className="agent-choice-card-title">{option.label}</span>
                <span className="agent-choice-card-description">
                  {option.description}
                </span>
              </span>
            </label>
          );
        })}
      </div>
    </section>

    {props.connectors}

    <section className="agent-context-block" aria-labelledby="agent-tools-heading">
      <div className="agent-context-block-heading">
        <h4 id="agent-tools-heading">{props.t("agentConsole.field.tools")}</h4>
        <Popover
            content={(
              <div id="agent-tools-manager" className="agent-capability-manager agent-capability-popover agent-capability-popover--compact">
                <div className="agent-tool-list-toolbar">
                  <Input aria-label={props.t("agentConsole.context.searchTools")} prefix={<MaterialIcon name="search" />} placeholder={props.t("agentConsole.context.searchTools")} value={props.toolSearchText} onChange={(event) => props.onToolSearchTextChange(event.target.value)} />
                  <div className="agent-tool-filter" role="group" aria-label={props.t("agentConsole.context.filterTools")}>
                    {(["all", "file", "desktop", "system"] as const).map((filter) => (
                      <button key={filter} type="button" className={props.toolFilter === filter ? "is-active" : ""} onClick={() => props.onToolFilterChange(filter)}>{props.t(`agentConsole.context.toolFilter.${filter}`)}</button>
                    ))}
                  </div>
                </div>
                <div className="agent-selectable-list agent-capability-scroll" role="group" aria-label={props.t("agentConsole.field.tools")}>
                  {props.filteredTools.filter(tool => tool.binding?.removable !== false).map((tool) => (
                    <label key={tool.key} className="agent-selectable-row">
                      <input type="checkbox" disabled={tool.binding?.removable === false} checked={tool.binding?.removable === false ? tool.binding.active : props.tools.includes(tool.key)} onChange={(event) => props.onToolsChange(event.target.checked ? [...props.tools, tool.key] : props.tools.filter((key) => key !== tool.key))} />
                      <MaterialIcon name={toolIcon(props.getToolCategory(tool))} />
                      <span className="agent-selectable-row-copy"><strong>{tool.label}</strong>{tool.label !== tool.key ? <span>· {tool.key}</span> : null}</span>
                      <span className="agent-selectable-row-meta">{tool.binding?.source === "preset" ? props.t("agentConsole.tools.preset") : props.getToolSourceLabel(tool) || tool.kind}</span>
                    </label>
                  ))}
                </div>
              </div>
            )}
            open={props.toolsExpanded && !props.toolsManagementDisabled}
            onOpenChange={props.onToolsExpandedChange}
            placement="bottomRight"
            trigger={["click"]}
          >
            <UiButton size="sm" variant="ghost" disabled={props.toolsManagementDisabled} aria-expanded={props.toolsExpanded && !props.toolsManagementDisabled} aria-controls="agent-tools-manager"><MaterialIcon name="tune" />{props.t("agentConsole.context.manageTools")}</UiButton>
          </Popover>
      </div>
      <div className="agent-tool-tag-list" aria-live="polite">
        <strong>{props.t("agentConsole.context.selectedCount", { count: props.selectedTools.filter(tool => tool.binding?.removable !== false).length })}</strong>
        {props.selectedTools.filter(tool => tool.binding?.removable !== false).map((tool) => (
          <span key={tool.key} className="agent-tool-tag" title={tool.binding?.removable === false ? props.t(tool.binding.source === "preset" ? "agentConsole.tools.presetManaged" : "agentConsole.tools.autoManaged") : undefined}>
            <MaterialIcon name={toolIcon(props.getToolCategory(tool))} />
            <span>{tool.label}</span>
            {tool.binding?.source === "preset" && <span>{props.t("agentConsole.tools.preset")}</span>}
            {tool.binding?.excluded && <span>{props.t(tool.binding.active ? "agentConsole.tools.excludedButActive" : "agentConsole.tools.excluded")}</span>}
            {tool.binding?.removable === false ? <MaterialIcon name="lock" /> : <button type="button" aria-label={props.t("agentConsole.prompt.removeItem", { index: tool.label })} onClick={() => props.onToolsChange(props.tools.filter((key) => key !== tool.key))}><MaterialIcon name="close" /></button>}
          </span>
        ))}
      </div>
      {(["preset", "automatic"] as const).map(group => {
        const tools = props.selectedTools.filter(tool => tool.binding?.removable === false && (group === "preset" ? tool.binding.source === "preset" : tool.binding.source !== "preset"));
        return tools.length ? <details key={group} className="tw:mt-3 tw:rounded-control tw:border tw:border-line-soft tw:p-3">
          <summary className="tw:cursor-pointer tw:text-xs tw:text-ink-muted">{props.t(group === "preset" ? "agents.tools.presets" : "agents.tools.automatic", { count: tools.length })}</summary>
          <p className="tw:my-2 tw:text-xs tw:text-ink-muted">{props.t("agents.tools.managedHint")}</p>
          <div className="agent-tool-tag-list">{tools.map(tool => <span key={tool.key} className="agent-tool-tag">
            <span>{tool.label}</span>
            {tool.binding?.excluded && <span>{props.t(tool.binding.active ? "agentConsole.tools.excludedButActive" : "agentConsole.tools.excluded")}</span>}
            <MaterialIcon name="lock" />
          </span>)}</div>
        </details> : null;
      })}
    </section>

    <section className="agent-context-block" aria-labelledby="agent-skills-heading">
      <div className="agent-context-block-heading">
        <h4 id="agent-skills-heading">{props.t("agentConsole.field.skills")}</h4>
        <span className="agent-context-heading-actions">
          <UiButton size="sm" variant="ghost" onClick={props.onImportPrivateSkill} disabled={!props.canImportPrivateSkill} title={props.canImportPrivateSkill ? props.t("agentConsole.privateSkill.import.title") : props.t("agentConsole.privateSkill.import.disabled")}><MaterialIcon name="folder_zip" />{props.t("agentConsole.privateSkill.import.action")}</UiButton>
          <Popover
              content={(
                <div id="agent-skills-manager" className="agent-capability-manager agent-capability-popover agent-capability-popover--compact agent-skill-manager-popover">
                  <Input className="agent-skill-search" aria-label={props.t("agentConsole.context.searchSkills")} prefix={<MaterialIcon name="search" />} placeholder={props.t("agentConsole.context.searchSkills")} value={props.skillSearchText} onChange={(event) => props.onSkillSearchTextChange(event.target.value)} />
                  <div className="agent-selectable-list agent-capability-scroll agent-skill-single-line-list" role="group" aria-label={props.t("agentConsole.field.skills")}>
                    {props.filteredSkills.filter(skill => skill.source !== "private").map((skill) => {
                      const description = skill.description || props.t(skill.source === "private" ? "agentConsole.privateSkill.source.private" : "agentConsole.privateSkill.source.center");
                      return (
                        <label key={skill.id} className="agent-selectable-row agent-skill-row agent-skill-row--single-line">
                          <input
                            type="checkbox"
                            checked={props.skills.some((id) => id.toLowerCase() === skill.id.toLowerCase())}
                            disabled={props.skillsManagementDisabled}
                            onChange={(event) => props.onSkillToggle(skill.id, event.target.checked)}
                          />
                          <MaterialIcon name="skills" />
                          <span className="agent-selectable-row-copy"><strong className="agent-skill-title">{skill.label}</strong><Tooltip title={description} placement="right" mouseEnterDelay={0.35} overlayClassName="agent-skill-description-tooltip"><span className="agent-skill-description-help" tabIndex={0} aria-label={description}><MaterialIcon name="info" /></span></Tooltip></span>
                        </label>
                      );
                    })}
                  </div>
                </div>
              )}
              open={props.skillsExpanded}
              onOpenChange={props.onSkillsExpandedChange}
              placement="bottomRight"
              trigger={["click"]}
            >
              <UiButton size="sm" variant="ghost" aria-expanded={props.skillsExpanded} aria-controls="agent-skills-manager" disabled={props.skillsManagementDisabled}><MaterialIcon name="tune" />{props.t("agentConsole.context.manageSkills")}</UiButton>
            </Popover>
        </span>
      </div>
      <div className="agent-selected-skill-list" aria-live="polite">
        <strong>{props.t("agentConsole.context.selectedCount", { count: props.selectedSkills.length })}</strong>
        {props.selectedSkills.map((skill) => {
          const description = skill.description || props.t(skill.source === "private" ? "agentConsole.privateSkill.source.private" : "agentConsole.privateSkill.source.center");
          return (
            <div key={skill.id} className="agent-selected-skill-row">
              <MaterialIcon name="skills" />
              <span className="agent-selected-skill-copy"><strong className="agent-skill-title">{skill.label}</strong><span className="agent-skill-inline-separator" aria-hidden="true">·</span><span className="agent-skill-description" title={description}>{description}</span></span>
              <button
                type="button"
                aria-label={props.t("agentConsole.prompt.removeItem", { index: skill.label })}
                disabled={props.skillsManagementDisabled}
                onClick={() => props.onSkillToggle(skill.id, false)}
              >
                <MaterialIcon name="close" />
              </button>
            </div>
          );
        })}
      </div>
    </section>
  </div>
);
