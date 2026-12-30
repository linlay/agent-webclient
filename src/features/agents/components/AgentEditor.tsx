import { AGENT_ICON_COLORS } from "@/shared/icons/agentAppearance";
import { bindCssModuleClasses } from "@/shared/utils/cssModuleClasses";
import modelPresentation from "@/features/model-config/components/ModelMenu.module.css";
import React from "react";
import { interactionDefaults } from "@/shared/contracts/interaction";
import {
  Dropdown,
  Flex,
  Input,
  Modal,
  Popover,
  Select,
  Switch,
  Tooltip,
  type MenuProps,
} from "antd";
import { AgentCapabilitiesEditor } from "@/features/agents/components/AgentCapabilitiesEditor";
import {
  BUDGET_PLACEHOLDER,
  SIMPLE_BUDGET_TEMPLATE,
  contextOptionPresentation,
  interactionPresentation,
  modePresentation,
  promptEntriesToJson,
  toolFilterForOption,
  toolSourceLabel,
  visibilityPresentation,
  type AgentFormState,
  type AgentToolFilter,
  type IconKind,
} from "@/features/agents/lib/agentDefinition";
import type {
  AgentSkillOption,
  AgentToolOption,
} from "@/features/agents/lib/agentOptions";
import { AGENT_ICON_NAMES, AgentIcon } from "@/shared/icons/agent";
import type { I18nContextValue } from "@/shared/i18n";
import { MaterialIcon, type MaterialIconName } from "@/shared/ui/MaterialIcon";
import { UiButton } from "@/shared/ui/UiButton";
import { ModelOptionsDropdown } from "@/features/model-config/components/ModelOptionsDropdown";
const presentationClasses = bindCssModuleClasses({ ...modelPresentation });


const AGENT_FORM_GRID_CLASS_NAME =
  "agent-form-grid tw:grid tw:grid-cols-3 tw:max-[860px]:grid-cols-1 tw:[&_.field-group]:mb-0";
const AGENT_FORM_FULL_WIDTH_CLASS_NAME =
  "field-group agent-form-full-width tw:col-span-3 tw:max-[860px]:col-span-1";
const AGENT_FORM_SECTION_CLASS_NAME = "agent-form-section";
const AGENT_FORM_SECTION_HEADING_CLASS_NAME =
  "agent-form-section-heading tw:flex tw:items-center tw:gap-1.5";
const AGENT_MONO_TEXTAREA_CLASS_NAME =
  "settings-textarea agent-mono-textarea tw:font-code";
const AGENT_PROMPT_TEXTAREA_CLASS_NAME =
  "settings-textarea agent-prompt-textarea tw:min-h-[120px]";

export const AGENT_FORM_SECTION_IDS = [
  "agent-section-basic",
  "agent-section-model",
  "agent-section-prompts",
  "agent-section-context-capabilities",
  "agent-section-advanced",
  "agent-section-interaction",
] as const;

export type AgentFormSectionId = (typeof AGENT_FORM_SECTION_IDS)[number];

// Display order only, independent of the protocol union: the detail select
// lists the concrete levels after "inherit" with the most verbose one last.
const AGENT_DETAIL_LEVEL_OPTIONS = ["simple", "summary", "detailed"] as const;

interface AgentFormSectionProps {
  children: React.ReactNode;
  icon: MaterialIconName;
  id: AgentFormSectionId;
  title: string;
}

const AgentFormSection: React.FC<AgentFormSectionProps> = ({
  children,
  icon,
  id,
  title,
}) => {
  const titleId = `${id}-title`;
  return (
    <section
      id={id}
      className={AGENT_FORM_SECTION_CLASS_NAME}
      aria-labelledby={titleId}
      tabIndex={-1}
    >
      <div className={AGENT_FORM_SECTION_HEADING_CLASS_NAME}>
        <MaterialIcon name={icon} />
        <h3 id={titleId}>{title}</h3>
      </div>
      {children}
    </section>
  );
};

export interface AgentEditorProps {
  connectors?: React.ReactNode;
  toolsManagementDisabled?: boolean;
  t: I18nContextValue["t"];
  form: AgentFormState;
  formError: string;
  selectedIconValue: unknown;
  iconEditorOpen: boolean;
  setIconEditorOpen: (open: boolean) => void;
  updateForm: (patch: Partial<AgentFormState>) => void;
  modeOptions: Array<{ value: string; label: string }>;
  setMode: (mode: string) => void;
  loadingOptions: boolean;
  visibilityScopeOptions: Array<{ value: string; label: string }>;
  greetingEntries: string[];
  introductionEntries: string[];
  wonderEntries: string[];
  modelItems: MenuProps["items"];
  onModelMenuClick: NonNullable<MenuProps["onClick"]>;
  onModelMenuOpenChange: (open: boolean) => void;
  queryModelButtonStateClass: string;
  showFastBadge: boolean;
  selectedModelLabel: string;
  // Input limit of the selected model; undefined while no model is selected.
  selectedModelContextWindow?: number;
  selectedReasoningLabel: string;
  contextTagOptions: Array<{ value: string; label: string }>;
  filteredToolOptions: AgentToolOption[];
  selectedTools: AgentToolOption[];
  filteredSkillOptions: AgentSkillOption[];
  selectedSkills: AgentSkillOption[];
  toolFilter: AgentToolFilter;
  toolSearchText: string;
  skillSearchText: string;
  toolsExpanded: boolean;
  skillsExpanded: boolean;
  canImportPrivateSkill: boolean;
  skillsManagementDisabled: boolean;
  onSkillToggle: (skillId: string, enabled: boolean) => void;
  setToolFilter: (filter: AgentToolFilter) => void;
  setToolSearchText: (value: string) => void;
  setSkillSearchText: (value: string) => void;
  setToolsExpanded: (expanded: boolean) => void;
  setSkillsExpanded: (expanded: boolean) => void;
  openPrivateSkillImport: () => void;
}

export const AgentEditor: React.FC<AgentEditorProps> = (props) => {
  const {
    t,
    form,
    formError,
    selectedIconValue,
    iconEditorOpen,
    setIconEditorOpen,
    updateForm,
    modeOptions,
    setMode,
    loadingOptions,
    visibilityScopeOptions,
    greetingEntries,
    introductionEntries,
    wonderEntries,
    modelItems,
    onModelMenuClick,
    onModelMenuOpenChange,
    queryModelButtonStateClass,
    showFastBadge,
    selectedModelLabel,
    selectedModelContextWindow,
    selectedReasoningLabel,
    contextTagOptions,
    filteredToolOptions,
    selectedTools,
    filteredSkillOptions,
    selectedSkills,
    toolFilter,
    toolSearchText,
    skillSearchText,
    toolsExpanded,
    skillsExpanded,
    canImportPrivateSkill,
    skillsManagementDisabled,
    onSkillToggle,
    setToolFilter,
    setToolSearchText,
    setSkillSearchText,
    setToolsExpanded,
    setSkillsExpanded,
    openPrivateSkillImport,
  } = props;
  const [promptEditorField, setPromptEditorField] = React.useState<"soulPrompt" | "agentsPrompt">("soulPrompt");
  const [promptEditorOpen, setPromptEditorOpen] = React.useState(false);
  React.useEffect(() => setPromptEditorOpen(false), [form.key]);
  const openPromptEditor = (field: "soulPrompt" | "agentsPrompt") => {
    setPromptEditorField(field);
    setPromptEditorOpen(true);
  };
  const promptEditorFile = promptEditorField === "soulPrompt" ? "SOUL.md" : "AGENTS.md";
  const interaction = interactionDefaults(form.mode);
  const memoryConfig = JSON.parse(form.memoryConfigText || "{}") || {};
  const interactionFields = [
    "model",
    "accessLevel",
    "skills",
    "kbases",
    "connectors",
    "localFiles",
    "chatRecords",
    "showPlanningMode",
    "showEditingMode",
    "showTerminal",
  ] as const;
  return (
    <div className="agent-editor-fieldset">
      <AgentFormSection
        id={AGENT_FORM_SECTION_IDS[0]}
        icon="person"
        title={t("agentConsole.basic.identityTitle")}
      >
        <div className="agent-basic-identity">
          <div className="agent-identity-avatar-column">
            <div className="agent-icon-picker">
              <div data-agent-identity="" className="agent-identity-avatar" aria-hidden="true">
                <AgentIcon
                  icon={selectedIconValue as any}
                  mode={form.mode}
                  type="agent"
                  props={{
                    icon: { width: 80, height: 80 },
                    avatar: {
                      size: 80,
                      icon: <MaterialIcon name="smart_toy" />,
                    },
                  }}
                />
              </div>
              <Popover
                open={iconEditorOpen}
                onOpenChange={setIconEditorOpen}
                trigger="click"
                placement="bottom"
                arrow={false}
                destroyOnHidden
                classNames={{ root: "agent-icon-editor-popover" }}
                content={
                  <div
                    id="agent-icon-editor"
                    className="agent-icon-editor-panel"
                  >
                    <div className="field-group">
                      <label htmlFor="agent-icon-kind-input">
                        {t("agentConsole.field.icon")}
                      </label>
                      <Select
                        id="agent-icon-kind-input"
                        value={form.iconKind}
                        options={[
                          {
                            value: "none",
                            label: t("agentConsole.field.iconKind.none"),
                          },
                          {
                            value: "builtin",
                            label: t("agentConsole.field.iconKind.builtin"),
                          },
                          {
                            value: "image",
                            label: t("agentConsole.field.iconKind.image"),
                          },
                        ]}
                        onChange={(value: IconKind) =>
                          updateForm({ iconKind: value })
                        }
                      />
                    </div>
                    {form.iconKind === "builtin" && (
                      <div className="field-group">
                        <label htmlFor="agent-icon-name-input">
                          {t("agentConsole.field.iconName")}
                        </label>
                        <Select
                          id="agent-icon-name-input"
                          showSearch
                          allowClear
                          value={form.iconName || undefined}
                          options={AGENT_ICON_NAMES.map((name) => ({
                            value: name,
                            label: <Flex data-agent-identity="" gap={8} align="center"><AgentIcon type="agent" icon={{ name, color: form.iconColor }} props={{ icon: { width: 22, height: 22 } }} />{t(`agentConsole.icon.${name}`)}</Flex>,
                          }))}
                          onChange={(value) =>
                            updateForm({ iconName: value || "" })
                          }
                        />
                      </div>
                    )}
                    {form.iconKind === "builtin" && <div className="field-group">
                      <label htmlFor="agent-icon-color-input">{t("agentConsole.field.iconColor")}</label>
                      <Flex gap={8} align="center">
                        <input type="color" aria-label={t("agentConsole.field.iconColor")}
                          value={/^#[0-9a-f]{6}$/i.test(form.iconColor || "") ? form.iconColor : "#426c4b"}
                          onChange={event => updateForm({ iconColor: event.target.value })} />
                        <Input id="agent-icon-color-input" value={form.iconColor || ""} allowClear
                          placeholder={t("agentConsole.field.iconColor.inherit")}
                          onChange={event => updateForm({ iconColor: event.target.value })} />
                      </Flex>
                      <Flex gap={6} wrap style={{ marginTop: 8 }}>
                        {AGENT_ICON_COLORS.map(color => <UiButton key={color} size="mini" variant="ghost"
                          aria-label={t("agentConsole.field.iconColor.select", { color })}
                          aria-pressed={form.iconColor?.toUpperCase() === color}
                          onClick={() => updateForm({ iconColor: color })}>
                          <span style={{ display: "block", width: 16, height: 16, borderRadius: "50%", background: color }} />
                        </UiButton>)}
                      </Flex>
                    </div>}
                    {form.iconKind === "image" && (
                      <div className="field-group">
                        <label htmlFor="agent-icon-image-input">
                          {t("agentConsole.field.iconImage")}
                        </label>
                        <Input
                          id="agent-icon-image-input"
                          placeholder={t("agentConsole.placeholder.iconImage")}
                          value={form.iconImage}
                          onChange={(event) =>
                            updateForm({ iconImage: event.target.value })
                          }
                        />
                      </div>
                    )}
                  </div>
                }
              >
                <UiButton
                  size="sm"
                  variant="ghost"
                  className="agent-icon-picker-action"
                  aria-expanded={iconEditorOpen}
                  aria-controls="agent-icon-editor"
                >
                  <MaterialIcon name="image" />
                  {t("agentConsole.basic.changeIcon")}
                </UiButton>
              </Popover>
            </div>
          </div>
          <div className="agent-identity-fields">
            <div className="field-group">
              <label htmlFor="agent-name-input">
                {t("agentConsole.field.name")}
              </label>
              <Input
                id="agent-name-input"
                value={form.name}
                onChange={(event) => updateForm({ name: event.target.value })}
              />
            </div>
            <div className="field-group">
              <label htmlFor="agent-role-input">
                {t("agentConsole.field.role")}
              </label>
              <Input
                id="agent-role-input"
                value={form.role}
                onChange={(event) => updateForm({ role: event.target.value })}
              />
            </div>
          </div>
          <div className="field-group agent-identity-description">
            <label htmlFor="agent-description-input">
              {t("agentConsole.field.description")}
            </label>
            <Input.TextArea
              id="agent-description-input"
              className="agent-description-textarea"
              rows={4}
              value={form.description}
              onChange={(event) =>
                updateForm({ description: event.target.value })
              }
            />
          </div>
        </div>

        <div className="agent-basic-runtime">
          <div className="agent-subsection-heading">
            <MaterialIcon name="play_circle" />
            <h3 id="agent-mode-label">{t("agentConsole.basic.runtimeTitle")}</h3>
          </div>
          <div className="field-group">
            <div
              id="agent-mode-options"
              className="agent-choice-grid agent-mode-choice-grid"
              role="radiogroup"
              aria-labelledby="agent-mode-label"
            >
              {modeOptions.map((option) => {
                const presentation = modePresentation(
                  option.value,
                  option.label,
                  t,
                );
                return (
                  <Tooltip key={option.value} title={presentation.description} trigger={["hover", "focus"]}>
                    <label
                      className={`agent-choice-card ${form.mode === option.value ? "is-selected" : ""}`}
                    >
                      <input
                        type="radio"
                        name="agent-mode"
                        value={option.value}
                        checked={form.mode === option.value}
                        onChange={() => setMode(option.value)}
                      />
                      <MaterialIcon name={presentation.icon} />
                      <span className="agent-choice-card-copy">
                        <span className="agent-choice-card-title">
                          {presentation.label}
                        </span>
                        <span className="agent-choice-card-description">
                          {presentation.description}
                        </span>
                      </span>
                    </label>
                  </Tooltip>
                );
              })}
            </div>
          </div>
          <div className="field-group">
            <span id="agent-visibility-label" className="field-label">
              {t("agentConsole.field.visibility")}
            </span>
            <div
              id="agent-visibility-options"
              className="agent-choice-grid agent-visibility-choice-grid"
              role="group"
              aria-labelledby="agent-visibility-label"
              aria-busy={loadingOptions}
            >
              {visibilityScopeOptions.map((option) => {
                const checked = form.visibilityScopes.includes(option.value);
                const presentation = visibilityPresentation(
                  option.value,
                  option.label,
                  t,
                );
                return (
                  <Tooltip key={option.value} title={presentation.description} trigger={["hover", "focus"]}>
                    <label
                      className={`agent-choice-card ${checked ? "is-selected" : ""}`}
                    >
                      <input
                        type="checkbox"
                        value={option.value}
                        checked={checked}
                        onChange={() =>
                          updateForm({
                            visibilityScopes: checked
                              ? form.visibilityScopes.filter(
                                  (scope) => scope !== option.value,
                                )
                              : [...form.visibilityScopes, option.value],
                          })
                        }
                      />
                      <MaterialIcon name={presentation.icon} />
                      <span className="agent-choice-card-copy">
                        <span className="agent-choice-card-title">
                          {presentation.label}
                        </span>
                      </span>
                    </label>
                  </Tooltip>
                );
              })}
            </div>
          </div>
        </div>
      </AgentFormSection>

      <AgentFormSection
        id={AGENT_FORM_SECTION_IDS[1]}
        icon="psychology"
        title={t("agentConsole.section.model")}
      >
        <div className="agent-model-selector-card">
          <div className="agent-model-dropdown">
            <ModelOptionsDropdown
              menu={{
                className: presentationClasses("query-settings-menu"),
                items: modelItems,
                onClick: onModelMenuClick,
              }}
              onOpenChange={onModelMenuOpenChange}
              placement="topRight"
              trigger={["click"]}
            >
              <UiButton
                className={`query-settings-btn tw:!rounded-lg tw:!px-2 tw:!text-[13px] tw:text-text-muted tw:[&_.material-icon]:flex-none tw:[&_.material-icon]:text-sm tw:[&_.ui-btn-label]:inline-flex tw:[&_.ui-btn-label]:min-w-0 tw:[&_.ui-btn-label]:items-center tw:[&_.ui-btn-label]:gap-1 tw:[&_.ui-btn-label>span:not(.material-icon)]:min-w-0 tw:[&_.ui-btn-label>span:not(.material-icon)]:overflow-hidden tw:[&_.ui-btn-label>span:not(.material-icon)]:text-ellipsis tw:[&_.ui-btn-label>span:not(.material-icon)]:whitespace-nowrap query-model-btn tw:overflow-hidden ${queryModelButtonStateClass}`.trim()}
                variant="ghost"
                size="sm"
                disabled={loadingOptions}
                title={formError || t("composer.query.model.title")}
                onClick={(event) => event.preventDefault()}
              >
                {showFastBadge ? <MaterialIcon name="bolt" /> : null}
                <span className="query-model-label tw:text-text-main">
                  {selectedModelLabel}
                </span>
                <span>{selectedReasoningLabel}</span>
                <MaterialIcon name="expand_more" />
              </UiButton>
            </ModelOptionsDropdown>
          </div>
        </div>
        {form.mode !== "PROXY" && form.mode !== "CHANNEL" && (
          <div className={AGENT_FORM_FULL_WIDTH_CLASS_NAME}>
            <label htmlFor="agent-max-input-tokens">{t("agentConsole.field.maxInputTokens")}</label>
            <Input id="agent-max-input-tokens" type="number" min={1} max={selectedModelContextWindow}
              placeholder={selectedModelContextWindow ? String(selectedModelContextWindow) : ""}
              value={form.maxInputTokensText}
              onChange={event => updateForm({maxInputTokensText: event.target.value})} />
            {selectedModelContextWindow ? (
              <p className={`tw:text-xs ${Number(form.maxInputTokensText) > selectedModelContextWindow ? "tw:text-danger" : "tw:text-text-muted"}`}>
                {t("agentConsole.field.maxInputTokensHint", { limit: selectedModelContextWindow })}
              </p>
            ) : null}
          </div>
        )}
      </AgentFormSection>

      <AgentFormSection
        id={AGENT_FORM_SECTION_IDS[5]}
        icon="tune"
        title={t("agents.interaction.title")}
      >
        <p>{t("agents.interaction.description")}</p>
        <div className="field-group">
          <label htmlFor="agent-default-access-level">{t("agents.access.default")}</label>
          <Select id="agent-default-access-level" value={form.defaultAccessLevel || "inherit"}
            options={[
              { value: "inherit", label: t("agents.access.platformDefault") },
              ...(["ask_for_approval", "auto_approve", "full_access"] as const).map(value => ({value, label: t(`composer.query.access.${value}`)})),
            ]}
            onChange={value => updateForm({ defaultAccessLevel: value === "ask_for_approval" || value === "auto_approve" || value === "full_access" ? value : undefined })} />
          <p className="tw:text-xs tw:text-text-muted">{t("agents.access.hint")}</p>
        </div>
        <div className="field-group">
          <label htmlFor="agent-default-detail">{t("agents.interaction.defaultDetail")}</label>
          <Select
            id="agent-default-detail"
            value={form.interactionConfig?.defaultDetail || "inherit"}
            options={[
              { value: "inherit", label: t("agents.interaction.defaultDetail.inherit"), description: "" },
              ...AGENT_DETAIL_LEVEL_OPTIONS.map(value => ({
                value,
                label: t(`agents.interaction.defaultDetail.${value}`),
                description: t(`detailChooser.${value}.description`),
              })),
            ]}
            optionRender={option => (
              <div className="tw:flex tw:min-w-0 tw:items-center tw:gap-3 tw:py-1 tw:whitespace-nowrap">
                <span className="tw:shrink-0">{option.label}</span>
                {option.data.description && (
                  <span className="tw:min-w-0 tw:truncate tw:text-xs tw:font-normal tw:text-text-muted" title={option.data.description}>{option.data.description}</span>
                )}
              </div>
            )}
            onChange={(value: "inherit" | "simple" | "detailed" | "summary") => {
              const overrides = { ...form.interactionConfig };
              if (value === "inherit") delete overrides.defaultDetail;
              else overrides.defaultDetail = value;
              updateForm({ interactionConfig: Object.keys(overrides).length ? overrides : undefined });
            }}
          />
        </div>
        <div className="agent-subsection-heading">
          <MaterialIcon name="tune" />
          <h3 id="agent-interaction-options-title">{t("agents.interaction.controlsTitle")}</h3>
        </div>
        <div
          className="agent-choice-grid agent-interaction-choice-grid"
          role="group"
          aria-labelledby="agent-interaction-options-title"
        >
          {interactionFields.map((key) => {
            const attachment = key === "localFiles" || key === "chatRecords" || key === "skills" || key === "kbases";
            const checked = attachment
              ? (form.interactionConfig?.attachment?.[key] ??
                interaction.attachment[key])
              : (form.interactionConfig?.[key] ?? interaction[key]);
            const presentation = interactionPresentation(key, t);
            return (
              <label
                key={key}
                className={`agent-choice-card ${checked ? "is-selected" : ""}`}
              >
                <MaterialIcon name={presentation.icon} />
                <span className="agent-choice-card-copy">
                  <span className="agent-choice-card-title">
                    {presentation.label}
                  </span>
                  <span className="agent-choice-card-description">
                    {presentation.description}
                  </span>
                </span>
                <Switch
                  size="small"
                  checked={checked}
                  aria-label={presentation.label}
                  onChange={(value) => {
                    updateForm({
                      interactionConfig: attachment
                        ? {
                            ...form.interactionConfig,
                            attachment: {
                              ...form.interactionConfig?.attachment,
                              [key]: value,
                            },
                          }
                        : { ...form.interactionConfig, [key]: value },
                    });
                  }}
                />
              </label>
            );
          })}
        </div>
        <UiButton
          className="agent-interaction-reset"
          variant="ghost"
          size="sm"
          onClick={() => updateForm({ interactionConfig: undefined })}
        >
          {t("agents.interaction.reset")}
        </UiButton>
      </AgentFormSection>
      <AgentFormSection
        id={AGENT_FORM_SECTION_IDS[3]}
        icon="hub"
        title={t("agentConsole.section.capabilities")}
      >
        {form.mode !== "PROXY" && form.mode !== "CHANNEL" && (
          <label className="agent-choice-card">
            <Switch size="small" checked={memoryConfig.enabled === true}
              onChange={enabled => updateForm({ memoryConfigText: JSON.stringify({ ...memoryConfig, enabled }) })} />
            <span className="agent-choice-card-copy">
              <span className="agent-choice-card-title">{t("agentConsole.context.collectMemory")}</span>
              <span className="agent-choice-card-description">{t("agentConsole.context.collectHint")}</span>
            </span>
          </label>
        )}
        {form.mode !== "PROXY" && form.mode !== "CHANNEL" && (
          <label className="agent-choice-card">
            <span className="agent-choice-card-copy">
              <span className="agent-choice-card-title">{t("agentConsole.context.memoryProject")}</span>
              <Input value={memoryConfig.projectId || ""} allowClear maxLength={128}
                aria-label={t("agentConsole.context.memoryProject")}
                onChange={event => updateForm({ memoryConfigText: JSON.stringify({
                  ...memoryConfig, projectId: event.target.value.trim() || undefined,
                }) })} />
              <span className="agent-choice-card-description">{t("agentConsole.context.memoryProjectHint")}</span>
            </span>
          </label>
        )}
        <AgentCapabilitiesEditor
          connectors={props.connectors}
          toolsManagementDisabled={props.toolsManagementDisabled}
          contextOptions={contextTagOptions.map((option) => {
            const presentation = contextOptionPresentation(option.value);
            return {
              value: option.value,
              label: option.label,
              icon: presentation.icon,
              description: t(presentation.descriptionKey),
            };
          })}
          contextTags={form.contextTags}
          tools={form.tools}
          skills={form.skills}
          filteredTools={filteredToolOptions}
          selectedTools={selectedTools}
          filteredSkills={filteredSkillOptions}
          selectedSkills={selectedSkills}
          toolFilter={toolFilter}
          toolSearchText={toolSearchText}
          skillSearchText={skillSearchText}
          toolsExpanded={toolsExpanded}
          skillsExpanded={skillsExpanded}
          canImportPrivateSkill={canImportPrivateSkill}
          skillsManagementDisabled={skillsManagementDisabled}
          t={t}
          getToolCategory={toolFilterForOption}
          getToolSourceLabel={(tool) =>
            toolSourceLabel(tool.sourceCategory, t) || tool.kind
          }
          onContextTagsChange={(contextTags) => updateForm({ contextTags })}
          onToolsChange={(tools) => updateForm({ tools })}
          onSkillToggle={onSkillToggle}
          onToolFilterChange={setToolFilter}
          onToolSearchTextChange={setToolSearchText}
          onSkillSearchTextChange={setSkillSearchText}
          onToolsExpandedChange={setToolsExpanded}
          onSkillsExpandedChange={setSkillsExpanded}
          onImportPrivateSkill={openPrivateSkillImport}
        />
      </AgentFormSection>

      <AgentFormSection
        id={AGENT_FORM_SECTION_IDS[2]}
        icon="subject"
        title={t("agentConsole.section.prompts")}
      >
        <div className={AGENT_FORM_GRID_CLASS_NAME}>
          <div className={AGENT_FORM_FULL_WIDTH_CLASS_NAME}>
            <div className="agent-prompt-field-heading">
              <label htmlFor="agent-soul-input">
                {t("agentConsole.prompt.soul.label")}
                <span>SOUL.md</span>
              </label>
              <Tooltip title={t("agentConsole.prompt.soul.description")}>
                <button
                  type="button"
                  className="agent-prompt-help"
                  aria-label={t("agentConsole.prompt.soul.description")}
                >
                  <MaterialIcon name="info" />
                </button>
              </Tooltip>
              <UiButton
                className="agent-prompt-heading-action"
                size="sm"
                variant="ghost"
                aria-label={t("agentConsole.prompt.expandEditorFor", { file: "SOUL.md" })}
                onClick={() => openPromptEditor("soulPrompt")}
              >
                <MaterialIcon name="expand_content" />
                {t("agentConsole.prompt.expandEditor")}
              </UiButton>
            </div>
            <Input.TextArea
              id="agent-soul-input"
              className={AGENT_PROMPT_TEXTAREA_CLASS_NAME}
              rows={10}
              value={form.soulPrompt}
              onChange={(event) =>
                updateForm({ soulPrompt: event.target.value })
              }
            />
          </div>
          <div className={AGENT_FORM_FULL_WIDTH_CLASS_NAME}>
            <div className="agent-prompt-field-heading">
              <label htmlFor="agent-agents-input">
                {t("agentConsole.prompt.agents.label")}
                <span>AGENTS.md</span>
              </label>
              <Tooltip title={t("agentConsole.prompt.agents.description")}>
                <button
                  type="button"
                  className="agent-prompt-help"
                  aria-label={t("agentConsole.prompt.agents.description")}
                >
                  <MaterialIcon name="info" />
                </button>
              </Tooltip>
              <UiButton
                className="agent-prompt-heading-action"
                size="sm"
                variant="ghost"
                aria-label={t("agentConsole.prompt.expandEditorFor", { file: "AGENTS.md" })}
                onClick={() => openPromptEditor("agentsPrompt")}
              >
                <MaterialIcon name="expand_content" />
                {t("agentConsole.prompt.expandEditor")}
              </UiButton>
            </div>
            <Input.TextArea
              id="agent-agents-input"
              className={AGENT_PROMPT_TEXTAREA_CLASS_NAME}
              rows={10}
              value={form.agentsPrompt}
              onChange={(event) =>
                updateForm({ agentsPrompt: event.target.value })
              }
            />
          </div>
          <div className={AGENT_FORM_FULL_WIDTH_CLASS_NAME}>
            <div className="agent-prompt-field-heading">
              <span
                id="agent-greetings-label"
                className="agent-prompt-field-label"
              >
                {t("agentConsole.field.greetings")}
              </span>
              <Tooltip
                title={t("agentConsole.prompt.greetings.description", {
                  agentToken: "${agent}",
                })}
              >
                <button
                  type="button"
                  className="agent-prompt-help"
                  aria-label={t("agentConsole.prompt.greetings.description", {
                    agentToken: "${agent}",
                  })}
                >
                  <MaterialIcon name="info" />
                </button>
              </Tooltip>
              <UiButton
                className="agent-prompt-heading-action"
                size="sm"
                variant="ghost"
                onClick={() =>
                  updateForm({
                    greetingsText: promptEntriesToJson([
                      ...greetingEntries,
                      "",
                    ]),
                  })
                }
              >
                <MaterialIcon name="add" />
                {t("agentConsole.prompt.addGreeting")}
              </UiButton>
            </div>
            <div
              className="agent-prompt-entry-list"
              role="group"
              aria-labelledby="agent-greetings-label"
            >
              {(greetingEntries.length ? greetingEntries : [""]).map(
                (entry, index) => (
                  <div className="agent-prompt-entry" key={`greeting-${index}`}>
                    <Input
                      id={index === 0 ? "agent-greetings-input" : undefined}
                      aria-label={t("agentConsole.prompt.greetings.item", {
                        index: index + 1,
                      })}
                      placeholder={t(
                        "agentConsole.prompt.greetings.placeholder",
                        { agentToken: "${agent}" },
                      )}
                      value={entry}
                      onChange={(event) => {
                        const next = [
                          ...(greetingEntries.length ? greetingEntries : [""]),
                        ];
                        next[index] = event.target.value;
                        updateForm({
                          greetingsText: promptEntriesToJson(next),
                        });
                      }}
                    />
                    <UiButton
                      size="mini"
                      variant="ghost"
                      aria-label={t("agentConsole.prompt.removeItem", {
                        index: index + 1,
                      })}
                      onClick={() =>
                        updateForm({
                          greetingsText: promptEntriesToJson(
                            greetingEntries.filter(
                              (_, entryIndex) => entryIndex !== index,
                            ),
                          ),
                        })
                      }
                    >
                      <MaterialIcon name="delete" />
                    </UiButton>
                  </div>
                ),
              )}
            </div>
          </div>
          <div className={AGENT_FORM_FULL_WIDTH_CLASS_NAME}>
            <div className="agent-prompt-field-heading">
              <span
                id="agent-introductions-label"
                className="agent-prompt-field-label"
              >
                {t("agentConsole.field.introductions")}
              </span>
              <Tooltip
                title={t("agentConsole.prompt.introductions.description")}
              >
                <button
                  type="button"
                  className="agent-prompt-help"
                  aria-label={t(
                    "agentConsole.prompt.introductions.description",
                  )}
                >
                  <MaterialIcon name="info" />
                </button>
              </Tooltip>
              <UiButton
                className="agent-prompt-heading-action"
                size="sm"
                variant="ghost"
                onClick={() =>
                  updateForm({
                    introductionsText: promptEntriesToJson([
                      ...introductionEntries,
                      "",
                    ]),
                  })
                }
              >
                <MaterialIcon name="add" />
                {t("agentConsole.prompt.addIntroduction")}
              </UiButton>
            </div>
            <div
              className="agent-prompt-entry-list"
              role="group"
              aria-labelledby="agent-introductions-label"
            >
              {(introductionEntries.length ? introductionEntries : [""]).map(
                (entry, index) => (
                  <div
                    className="agent-prompt-entry"
                    key={`introduction-${index}`}
                  >
                    <Input
                      id={index === 0 ? "agent-introductions-input" : undefined}
                      aria-label={t("agentConsole.prompt.introductions.item", {
                        index: index + 1,
                      })}
                      placeholder={t(
                        "agentConsole.prompt.introductions.placeholder",
                      )}
                      value={entry}
                      onChange={(event) => {
                        const next = [
                          ...(introductionEntries.length
                            ? introductionEntries
                            : [""]),
                        ];
                        next[index] = event.target.value;
                        updateForm({
                          introductionsText: promptEntriesToJson(next),
                        });
                      }}
                    />
                    <UiButton
                      size="mini"
                      variant="ghost"
                      aria-label={t("agentConsole.prompt.removeItem", {
                        index: index + 1,
                      })}
                      onClick={() =>
                        updateForm({
                          introductionsText: promptEntriesToJson(
                            introductionEntries.filter(
                              (_, entryIndex) => entryIndex !== index,
                            ),
                          ),
                        })
                      }
                    >
                      <MaterialIcon name="delete" />
                    </UiButton>
                  </div>
                ),
              )}
            </div>
          </div>
          <div className={AGENT_FORM_FULL_WIDTH_CLASS_NAME}>
            <div className="agent-prompt-field-heading">
              <span
                id="agent-wonders-label"
                className="agent-prompt-field-label"
              >
                {t("agentConsole.field.wonders")}
              </span>
              <Tooltip title={t("agentConsole.prompt.wonders.description")}>
                <button
                  type="button"
                  className="agent-prompt-help"
                  aria-label={t("agentConsole.prompt.wonders.description")}
                >
                  <MaterialIcon name="info" />
                </button>
              </Tooltip>
              <UiButton
                className="agent-prompt-heading-action"
                size="sm"
                variant="ghost"
                onClick={() =>
                  updateForm({
                    wondersText: promptEntriesToJson([...wonderEntries, ""]),
                  })
                }
              >
                <MaterialIcon name="add" />
                {t("agentConsole.prompt.addWonder")}
              </UiButton>
            </div>
            <div
              className="agent-prompt-entry-list"
              role="group"
              aria-labelledby="agent-wonders-label"
            >
              {(wonderEntries.length ? wonderEntries : [""]).map(
                (entry, index) => (
                  <div className="agent-prompt-entry" key={`wonder-${index}`}>
                    <Input
                      id={index === 0 ? "agent-wonders-input" : undefined}
                      aria-label={t("agentConsole.prompt.wonders.item", {
                        index: index + 1,
                      })}
                      placeholder={t("agentConsole.prompt.wonders.placeholder")}
                      value={entry}
                      onChange={(event) => {
                        const next = [
                          ...(wonderEntries.length ? wonderEntries : [""]),
                        ];
                        next[index] = event.target.value;
                        updateForm({ wondersText: promptEntriesToJson(next) });
                      }}
                    />
                    <UiButton
                      size="mini"
                      variant="ghost"
                      aria-label={t("agentConsole.prompt.removeItem", {
                        index: index + 1,
                      })}
                      onClick={() =>
                        updateForm({
                          wondersText: promptEntriesToJson(
                            wonderEntries.filter(
                              (_, entryIndex) => entryIndex !== index,
                            ),
                          ),
                        })
                      }
                    >
                      <MaterialIcon name="delete" />
                    </UiButton>
                  </div>
                ),
              )}
            </div>
          </div>
        </div>
      </AgentFormSection>

      <AgentFormSection
        id={AGENT_FORM_SECTION_IDS[4]}
        icon="tune"
        title={t("agentConsole.section.advancedConfig")}
      >
        <div className={AGENT_FORM_GRID_CLASS_NAME}>
          <div className={AGENT_FORM_FULL_WIDTH_CLASS_NAME}>
            <label htmlFor="agent-controls-input">
              {t("agentConsole.field.controls")}
            </label>
            <Input.TextArea
              id="agent-controls-input"
              className={AGENT_MONO_TEXTAREA_CLASS_NAME}
              rows={5}
              value={form.controlsText}
              onChange={(event) =>
                updateForm({ controlsText: event.target.value })
              }
            />
          </div>
          {form.mode === "TEAM" && <>
            <div className={AGENT_FORM_FULL_WIDTH_CLASS_NAME}>
              <label htmlFor="agent-team-members">{t("agentConsole.field.teamMembers")}</label>
              <Input id="agent-team-members" value={form.teamMembersText || ""}
                onChange={event => updateForm({teamMembersText: event.target.value})} />
            </div>
            <div className={AGENT_FORM_FULL_WIDTH_CLASS_NAME}>
              <label htmlFor="agent-team-parallel">{t("agentConsole.field.teamParallel")}</label>
              <Input id="agent-team-parallel" type="number" min={1} max={5} value={form.teamMaxParallel ?? 5}
                onChange={event => updateForm({teamMaxParallel: Number(event.target.value)})} />
            </div>
          </>}
          <div className={AGENT_FORM_FULL_WIDTH_CLASS_NAME}>
            <label htmlFor="agent-knowledge-input">{t("knowledge.binding.config")}</label>
            <Input.TextArea id="agent-knowledge-input" className={AGENT_MONO_TEXTAREA_CLASS_NAME} rows={3}
              value={form.kbaseConfigText || ""} onChange={event => updateForm({kbaseConfigText: event.target.value})} />
          </div>
          <div className={AGENT_FORM_FULL_WIDTH_CLASS_NAME}>
            <label htmlFor="agent-runtime-input">
              {t("agentConsole.field.runtimeConfig")}
            </label>
            <Input.TextArea
              id="agent-runtime-input"
              className={AGENT_MONO_TEXTAREA_CLASS_NAME}
              rows={5}
              placeholder='{"environmentId":"shell","level":"RUN"}'
              value={form.runtimeConfigText}
              onChange={(event) =>
                updateForm({ runtimeConfigText: event.target.value })
              }
            />
          </div>
          <div className={AGENT_FORM_FULL_WIDTH_CLASS_NAME}>
            <div className="agent-advanced-field-heading">
              <label htmlFor="agent-budget-input">
                {t("agentConsole.field.budget")}
              </label>
              <Dropdown
                menu={{
                  items: [
                    {
                      key: "simple",
                      label: t("agentConsole.budget.template.simple"),
                    },
                    {
                      key: "advanced",
                      label: t("agentConsole.budget.template.advanced"),
                    },
                  ],
                  onClick: ({ key }) =>
                    updateForm({
                      budgetText:
                        key === "simple"
                          ? SIMPLE_BUDGET_TEMPLATE
                          : BUDGET_PLACEHOLDER,
                    }),
                }}
                placement="bottomRight"
                trigger={["click"]}
              >
                <UiButton
                  className="agent-budget-template-trigger"
                  size="mini"
                  variant="ghost"
                >
                  <MaterialIcon name="content_copy" />
                  <span>{t("agentConsole.budget.template")}</span>
                  <MaterialIcon name="expand_more" />
                </UiButton>
              </Dropdown>
            </div>
            <Input.TextArea
              id="agent-budget-input"
              className={AGENT_MONO_TEXTAREA_CLASS_NAME}
              rows={7}
              placeholder={BUDGET_PLACEHOLDER}
              value={form.budgetText}
              onChange={(event) =>
                updateForm({ budgetText: event.target.value })
              }
            />
          </div>
          {form.mode === "PROXY" && (
            <div className={AGENT_FORM_FULL_WIDTH_CLASS_NAME}>
              <label htmlFor="agent-proxy-input">
                {t("agentConsole.field.proxyConfig")}
              </label>
              <Input.TextArea
                id="agent-proxy-input"
                className={AGENT_MONO_TEXTAREA_CLASS_NAME}
                rows={5}
                placeholder='{"baseUrl":"http://127.0.0.1:3210","timeoutMs":300000}'
                value={form.proxyConfigText}
                onChange={(event) =>
                  updateForm({ proxyConfigText: event.target.value })
                }
              />
            </div>
          )}
        </div>
      </AgentFormSection>
      <Modal
        open={promptEditorOpen}
        title={`${t(promptEditorField === "soulPrompt" ? "agentConsole.prompt.soul.label" : "agentConsole.prompt.agents.label")} · ${promptEditorFile}`}
        width="min(1120px, calc(100vw - 48px))"
        centered
        destroyOnHidden
        onCancel={() => setPromptEditorOpen(false)}
        styles={{ body: { height: "min(70vh, 760px)" } }}
        footer={
          <UiButton variant="primary" size="sm" onClick={() => setPromptEditorOpen(false)}>
            {t("agentConsole.prompt.finishEditing")}
          </UiButton>
        }
      >
        <Input.TextArea
          aria-label={promptEditorFile}
          className={AGENT_MONO_TEXTAREA_CLASS_NAME}
          style={{ height: "100%", resize: "none" }}
          autoFocus
          value={form[promptEditorField]}
          onChange={event => updateForm({ [promptEditorField]: event.target.value })}
        />
      </Modal>
    </div>
  );
};
