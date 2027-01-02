import { bindCssModuleClasses } from "@/shared/utils/cssModuleClasses";
import modelPresentation from "@/features/model-config/components/ModelMenu.module.css";
import React from "react";
import { Tooltip, type MenuProps } from "antd";
import type {
  CoderModelOption,
  QueryModelOverride,
  QueryReasoningEffort,
  QueryServiceTier,
  ReasoningEffortOption,
  ServiceTierOption,
} from "@/shared/data";
import { resolveModelPresentation } from "@/shared/icons/model";
import { MaterialIcon } from "@/shared/ui/MaterialIcon";
import { UiButton } from "@/shared/ui/UiButton";
import {
  filterServiceTierOptions,
  getModelDisplayName,
  normalizeModelServiceTier,
  supportedModelServiceTiers,
  toModelOptionText,
  translatedModelOptionLabel,
} from "@/features/model-config/lib/modelOptions";
const presentationClasses = bindCssModuleClasses({ ...modelPresentation });


export type ModelOptionsStatus = "idle" | "loaded" | "empty" | "failed";

export type ModelListAction = {
  label: string;
  busy?: boolean;
  disabled?: boolean;
  onTrigger: () => void;
};

const MENU_ITEM_CLASS =
  "query-settings-menu-item tw:inline-flex tw:items-center tw:justify-between tw:gap-1.5 tw:text-[13px] tw:[&_.material-icon]:text-sm";
const MODEL_MENU_ITEM_CLASS = presentationClasses("query-model-menu-item");
const MODEL_GROUP_TITLE_CLASS = presentationClasses("query-model-menu-group-title");
const MODEL_LIST_GROUP_CLASS = presentationClasses("query-model-list-group");
const MODEL_SETTINGS_GROUP_CLASS = presentationClasses("query-model-settings-group");
const MODEL_REFRESH_BUTTON_CLASS =
  presentationClasses("query-model-menu-refresh ui-icon-hover-20");
const MODEL_REFRESH_ICON_CLASS = presentationClasses("query-model-menu-refresh-icon");
const MODEL_LOCK_BADGE_CLASS = presentationClasses("query-model-menu-lock-badge");

function itemLabel(content: React.ReactNode): React.ReactElement {
  return React.createElement("span", { className: MENU_ITEM_CLASS }, content);
}

/** 档位选项排在同一行的分段选择里，选中态由样式高亮表达，不再占用勾选图标。 */
function chipClass(selected: boolean, loading = false): string {
  const classes = ["query-model-chip"];
  if (selected) classes.push("is-selected");
  if (loading) classes.push("is-loading");
  return presentationClasses(classes.join(" "));
}

/** 当前模型改为左渐隐背景与细条呼吸标识，省去右侧勾选图标占用空间。 */
function modelRowClass(selected: boolean, loading = false, locked = false): string {
  const classes = ["query-model-option"];
  if (selected) classes.push("is-current");
  if (loading) classes.push("is-loading");
  if (locked) classes.push("is-locked");
  return presentationClasses(classes.join(" "));
}

function modelGroupLabel(
  groupLabel: string,
  modelListAction?: ModelListAction,
  modelKeyLocked = false,
  t?: (key: string) => string,
): React.ReactNode {
  if (modelKeyLocked && t) {
    return (
      <span className={MODEL_GROUP_TITLE_CLASS}>
        <span>{groupLabel}</span>
        <Tooltip title={t("composer.query.model.keyLockedTooltip")}>
          <span className={MODEL_LOCK_BADGE_CLASS}>
            <MaterialIcon name="lock" aria-hidden="true" />
            <span>{t("composer.query.model.keyLocked")}</span>
          </span>
        </Tooltip>
      </span>
    );
  }
  if (!modelListAction) {
    return groupLabel;
  }
  const busy = Boolean(modelListAction.busy);
  return React.createElement(
    "span",
    { className: MODEL_GROUP_TITLE_CLASS },
    React.createElement("span", null, groupLabel),
    React.createElement(
      UiButton,
      {
        type: "button",
        className: MODEL_REFRESH_BUTTON_CLASS,
        variant: "ghost",
        size: "mini",
        iconOnly: true,
        disabled: busy || Boolean(modelListAction.disabled),
        title: modelListAction.label,
        "aria-label": modelListAction.label,
        "aria-busy": busy ? "true" : undefined,
        onClick: (event: React.MouseEvent<HTMLButtonElement>) => {
          event.preventDefault();
          event.stopPropagation();
          modelListAction.onTrigger();
        },
      },
      React.createElement(MaterialIcon, {
        name: "refresh",
        className: `${MODEL_REFRESH_ICON_CLASS}${busy ? " is-spinning" : ""}`,
      }),
    ),
  );
}

export function buildModelMenuItems({
  models,
  reasoningEfforts,
  serviceTiers = filterServiceTierOptions([]),
  modelOverride,
  selectedModelKey,
  selectedReasoningEffort,
  selectedServiceTier,
  modelsLoading = false,
  status = "idle",
  savingItemKey = null,
  modelKeyLocked = false,
  modelListAction,
  t,
}: {
  models: CoderModelOption[];
  reasoningEfforts: ReasoningEffortOption[];
  serviceTiers?: ServiceTierOption[];
  modelOverride: QueryModelOverride;
  selectedModelKey?: string;
  selectedReasoningEffort?: QueryReasoningEffort;
  selectedServiceTier?: QueryServiceTier;
  modelsLoading?: boolean;
  status?: ModelOptionsStatus;
  savingItemKey?: string | null;
  modelKeyLocked?: boolean;
  modelListAction?: ModelListAction;
  t: (key: string) => string;
}): MenuProps["items"] {
  const modelStatusItem = (() => {
    if (models.length > 0) return null;
    if (modelsLoading) {
      return { key: "model-status:loading", disabled: true, label: itemLabel(t("composer.query.model.loading")) };
    }
    if (status === "failed") {
      return { key: "model-status:failed", disabled: true, label: itemLabel(t("composer.query.model.loadFailed")) };
    }
    if (status === "empty") {
      return { key: "model-status:empty", disabled: true, label: itemLabel(t("composer.query.model.empty")) };
    }
    return null;
  })();

  const activeModelKey = selectedModelKey || modelOverride.key;
  const selectedModel = models.find((model) => toModelOptionText(model.key) === toModelOptionText(activeModelKey));
  const availableServiceTiers = serviceTiers.filter((option) =>
    supportedModelServiceTiers(selectedModel).has(normalizeModelServiceTier(option.key) || "STANDARD"),
  );

  const modelMenuChildren = [
    ...(modelStatusItem ? [modelStatusItem] : []),
    ...models.map((model) => {
      const key = toModelOptionText(model.key);
      const selected = activeModelKey === key;
      const isSaving = savingItemKey === `model:${key}`;
      const presentation = resolveModelPresentation(model);
      const visionLabel = model.isVision === true ? t("composer.query.model.vision") : "";
      return {
        key: `model:${encodeURIComponent(key)}`,
        className: modelRowClass(selected, isSaving, modelKeyLocked),
        ...(modelKeyLocked ? { disabled: true } : {}),
        ...(selected ? { "aria-current": "true" as const } : {}),
        ...(isSaving ? { "aria-busy": "true" as const } : {}),
        label: (
          <span className={MODEL_MENU_ITEM_CLASS}>
            {isSaving ? (
              <span
                className={presentationClasses("query-model-menu-icon query-model-menu-saving")}
                aria-hidden="true"
              >
                <MaterialIcon name="progress_activity" className="tw:animate-ui-spin" />
              </span>
            ) : (
              <img
                className={presentationClasses(`query-model-menu-icon${presentation.isMonochrome ? " is-monochrome" : ""}`)}
                src={presentation.icon}
                alt=""
                aria-hidden
              />
            )}
            <span className={presentationClasses("query-model-menu-copy")}>
              <span className={presentationClasses("query-model-menu-title")}>
                <span className={presentationClasses("query-model-menu-name")} data-model-name>
                  {getModelDisplayName(model)}
                </span>
                {visionLabel && (
                  <Tooltip title={visionLabel}>
                    <span
                      className={presentationClasses("query-model-menu-vision")}
                      role="img"
                      aria-label={visionLabel}
                    />
                  </Tooltip>
                )}
              </span>
              {presentation.provider && (
                <span className={presentationClasses("query-model-menu-provider")}>{presentation.provider}</span>
              )}
            </span>
          </span>
        ),
      };
    }),
  ];

  const currentReasoningKey = toModelOptionText(
    selectedReasoningEffort || modelOverride.reasoningEffort,
  );
  const currentServiceTierKey =
    normalizeModelServiceTier(selectedServiceTier || modelOverride.serviceTier) || "STANDARD";

  const reasoningItems = reasoningEfforts.length > 0
    ? reasoningEfforts.map((option) => {
        const isSaving = savingItemKey === `reasoning:${option.key}`;
        const labelText = translatedModelOptionLabel("composer.query.reasoning", option, t);
        return {
          key: `reasoning:${option.key}`,
          className: chipClass(toModelOptionText(option.key) === currentReasoningKey, isSaving),
          ...(isSaving ? { "aria-busy": "true" as const } : {}),
          label: isSaving ? (
            <span className={presentationClasses("query-model-chip-loading")}>
              <span className={presentationClasses("query-model-chip-loading-label")}>{labelText}</span>
              <span className={presentationClasses("query-model-chip-loading-spinner")} aria-hidden="true">
                <MaterialIcon name="progress_activity" className="tw:animate-ui-spin" />
              </span>
            </span>
          ) : labelText,
        };
      })
    : [
        {
          key: "reasoning:empty",
          disabled: true,
          className: chipClass(false),
          label: t("composer.query.reasoning.empty"),
        },
      ];
  const serviceTierItems = availableServiceTiers.map((option) => {
    const isSaving = savingItemKey === `serviceTier:${option.key}`;
    const labelText = translatedModelOptionLabel("composer.query.serviceTier", option, t);
    return {
      key: `serviceTier:${option.key}`,
      className: chipClass(
        (normalizeModelServiceTier(option.key) || "STANDARD") === currentServiceTierKey,
        isSaving,
      ),
      ...(isSaving ? { "aria-busy": "true" as const } : {}),
      label: isSaving ? (
        <span className={presentationClasses("query-model-chip-loading")}>
          <span className={presentationClasses("query-model-chip-loading-label")}>{labelText}</span>
          <span className={presentationClasses("query-model-chip-loading-spinner")} aria-hidden="true">
            <MaterialIcon name="progress_activity" className="tw:animate-ui-spin" />
          </span>
        </span>
      ) : labelText,
    };
  });

  // 模型列表在上、速度与智能各占一行排在它下面：label 在左、分段选项靠右，
  // 档位行位于列表的滚动区外，所以列表滚动时档位行保持不动。整份菜单仍然只有一级。
  return [
    {
      key: "models",
      type: "group" as const,
      className: MODEL_LIST_GROUP_CLASS,
      label: modelGroupLabel(t("composer.query.model.group"), modelListAction, modelKeyLocked, t),
      children: modelMenuChildren,
    },
    { key: "model-settings-divider", type: "divider" as const },
    {
      key: "service-tier",
      type: "group" as const,
      className: MODEL_SETTINGS_GROUP_CLASS,
      label: t("composer.query.serviceTier.group"),
      children: serviceTierItems,
    },
    {
      key: "reasoning",
      type: "group" as const,
      className: MODEL_SETTINGS_GROUP_CLASS,
      label: t("composer.query.reasoning.group"),
      children: reasoningItems,
    },
  ];
}
