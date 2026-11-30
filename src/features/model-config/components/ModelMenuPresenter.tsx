import { bindCssModuleClasses } from "@/shared/utils/cssModuleClasses";
import modelPresentation from "@/features/model-config/components/ModelMenu.module.css";
import React from "react";
import type { MenuProps } from "antd";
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
const MODEL_REFRESH_BUTTON_CLASS =
  presentationClasses("query-model-menu-refresh ui-icon-hover-20");
const MODEL_REFRESH_ICON_CLASS = presentationClasses("query-model-menu-refresh-icon");
const MODEL_SETTINGS_ITEM_CLASS = presentationClasses("query-model-settings-item");
const MODEL_SETTINGS_LABEL_CLASS = presentationClasses("query-model-settings-label");
const MODEL_SETTINGS_VALUE_CLASS = presentationClasses("query-model-settings-value");

function itemLabel(content: React.ReactNode): React.ReactElement {
  return React.createElement("span", { className: MENU_ITEM_CLASS }, content);
}

/** 表头下面的档位入口：左边是 label，右边是当前值，行尾的 chevron-right 由子菜单箭头提供。 */
function settingsRowLabel(label: string, value: string): React.ReactElement {
  return React.createElement(
    "span",
    { className: MODEL_SETTINGS_ITEM_CLASS },
    React.createElement("span", { className: MODEL_SETTINGS_LABEL_CLASS }, label),
    React.createElement("span", { className: MODEL_SETTINGS_VALUE_CLASS }, value),
  );
}

function modelGroupLabel(
  groupLabel: string,
  modelListAction?: ModelListAction,
): React.ReactNode {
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
      const presentation = resolveModelPresentation(model);
      return {
        key: `model:${encodeURIComponent(key)}`,
        label: React.createElement(
          "span",
          { className: MODEL_MENU_ITEM_CLASS },
          React.createElement("img", {
            className: presentationClasses(`query-model-menu-icon${presentation.isMonochrome ? " is-monochrome" : ""}`),
            src: presentation.icon,
            alt: "",
            "aria-hidden": true,
          }),
          React.createElement(
            "span",
            { className: presentationClasses("query-model-menu-copy") },
            React.createElement("span", { className: presentationClasses("query-model-menu-name") }, getModelDisplayName(model)),
            React.createElement("span", { className: presentationClasses("query-model-menu-provider") }, presentation.provider),
          ),
        ),
        extra: activeModelKey === key ? React.createElement(MaterialIcon, { name: "check" }) : null,
      };
    }),
  ];

  const currentReasoningKey = toModelOptionText(selectedReasoningEffort || modelOverride.reasoningEffort);
  const currentReasoningOption = reasoningEfforts.find(
    (option) => toModelOptionText(option.key) === currentReasoningKey,
  );
  const reasoningValue = currentReasoningOption
    ? translatedModelOptionLabel("composer.query.reasoning", currentReasoningOption, t)
    : currentReasoningKey
      ? t(`composer.query.reasoning.${currentReasoningKey}`)
      : t("composer.query.reasoning.default");
  const currentServiceTierKey =
    normalizeModelServiceTier(selectedServiceTier || modelOverride.serviceTier) || "STANDARD";
  const currentServiceTierOption = serviceTiers.find(
    (option) => normalizeModelServiceTier(option.key) === currentServiceTierKey,
  );
  const serviceTierValue = currentServiceTierOption
    ? translatedModelOptionLabel("composer.query.serviceTier", currentServiceTierOption, t)
    : t(`composer.query.serviceTier.${currentServiceTierKey}`);
  const settingsPopupClassName = presentationClasses("query-settings-submenu");

  const reasoningItem = {
    key: "reasoning",
    popupClassName: settingsPopupClassName,
    label: settingsRowLabel(t("composer.query.reasoning.group"), reasoningValue),
    children: reasoningEfforts.map((option) => ({
      key: `reasoning:${option.key}`,
      label: itemLabel(translatedModelOptionLabel("composer.query.reasoning", option, t)),
      extra:
        (selectedReasoningEffort || modelOverride.reasoningEffort) === option.key
          ? React.createElement(MaterialIcon, { name: "check" })
          : null,
    })),
  };
  const serviceTierItem = {
    key: "service-tier",
    popupClassName: settingsPopupClassName,
    label: settingsRowLabel(t("composer.query.serviceTier.group"), serviceTierValue),
    children: availableServiceTiers.map((option) => ({
      key: `serviceTier:${option.key}`,
      label: itemLabel(translatedModelOptionLabel("composer.query.serviceTier", option, t)),
      extra:
        (selectedServiceTier || modelOverride.serviceTier || "STANDARD") === option.key
          ? React.createElement(MaterialIcon, { name: "check" })
          : null,
    })),
  };

  // 整体保持一级菜单：档位入口排在模型列表表头下面，hover 这两行才展开二级菜单。
  return [
    {
      key: "models",
      label: modelGroupLabel(t("composer.query.model.group"), modelListAction),
      type: "group" as const,
      children: [
        reasoningItem,
        serviceTierItem,
        { key: "model-settings-divider", type: "divider" as const },
        ...modelMenuChildren,
      ],
    },
  ];
}
