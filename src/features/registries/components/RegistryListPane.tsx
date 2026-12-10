import { CreateMenuButton } from "@/shared/ui/CreateMenuButton";
import { useMemo, useState } from "react";
import { Spin } from "antd";
import type { MenuProps } from "antd";
import {
  REGISTRY_CONSOLE_TABS,
  REGISTRY_STATUS_FILTERS,
  listItemOwnerLabel,
  registryCapabilityChips,
  registryItemKey,
  registryItemIcon,
  registryListMeta,
  registryListTitle,
  registryStatusTone,
  toolListMeta,
  translateWithFallback,
  type RegistryCapabilityChip,
  type RegistryStatusFilter,
} from "@/features/registries/lib/registryConsole";
import type {
  AdminRegistryListItem,
  RegistryConsoleTab,
} from "@/shared/data";
import { useI18n } from "@/shared/i18n";
import { BottomSheet } from "@/shared/ui/BottomSheet";
import { MaterialIcon } from "@/shared/ui/MaterialIcon";
import { RowMoreMenu } from "@/shared/ui/RowMoreMenu";
import { SearchFilterBar } from "@/shared/ui/SearchFilterBar";
import { UiButton } from "@/shared/ui/UiButton";
import { UiTag } from "@/shared/ui/UiTag";
import { useOverflowTitle } from "@/shared/ui/useOverflowTitle";
import styles from "./RegistryConsole.module.css";

const LIST_CLASS_NAME =
  "automation-console-list tw:flex tw:min-h-0 tw:min-w-0 tw:flex-col tw:gap-2 tw:overflow-hidden tw:max-[860px]:max-h-[260px]";
const TOOLBAR_CLASS_NAME =
  "automation-console-toolbar registry-console-toolbar tw:grid tw:grid-cols-[minmax(0,1fr)_auto_auto] tw:items-center tw:gap-2 tw:px-[6px] tw:pt-[6px] tw:max-[860px]:grid-cols-[minmax(0,1fr)_auto_auto]";
const LIST_ITEM_CLASS_NAME =
  "automation-list-item tw:flex tw:w-full tw:flex-col tw:gap-[3px] tw:bg-transparent tw:px-2.5 tw:py-2 tw:text-left tw:text-ink-1 tw:hover:bg-bg-hover tw:[&.is-active]:bg-[var(--bg-selected)] tw:[&.is-active]:text-[var(--nav-selected-text)]";
const CAPABILITY_CHIP_CLASS_NAME =
  "registry-capability-chip tw:inline-flex tw:h-5 tw:w-[22px] tw:min-w-[22px] tw:flex-none tw:items-center tw:justify-center tw:rounded-[var(--radius-sm)] tw:p-0 tw:[&_.material-icon-svg]:h-3 tw:[&_.material-icon-svg]:w-3";
const LIST_ITEM_TITLE_CLASS_NAME =
  "automation-list-item-title tw:inline-flex tw:min-w-0 tw:flex-1 tw:items-baseline tw:gap-[5px] tw:overflow-hidden tw:whitespace-nowrap";
const LIST_ITEM_OWNER_CLASS_NAME =
  "automation-list-item-owner tw:max-w-[42%] tw:flex-none tw:overflow-hidden tw:text-ellipsis tw:text-xs tw:text-ink-muted";
const LIST_ITEM_META_CLASS_NAME =
  "automation-list-item-meta registry-list-meta tw:flex tw:min-w-0 tw:items-center tw:gap-1.5 tw:overflow-hidden tw:text-[11px] tw:text-ink-muted";

/** List row title: the tooltip repeats the visible label and only appears when it is clipped. */
function RegistryListItemTitle({
  ownerLabel,
  text,
}: {
  ownerLabel: string;
  text: string;
}) {
  const content = ownerLabel ? `[${ownerLabel}] ${text}` : text;
  const { ref, title } = useOverflowTitle(content);
  return (
    <span ref={ref} className={LIST_ITEM_TITLE_CLASS_NAME} title={title}>
      {ownerLabel ? (
        <span className={LIST_ITEM_OWNER_CLASS_NAME}>[{ownerLabel}]</span>
      ) : null}
      <strong>{text}</strong>
    </span>
  );
}

/** List row meta: the tooltip carries the full text and only appears when it is clipped. */
function RegistryListItemMeta({
  tooltip,
  meta,
  children,
}: {
  tooltip: string;
  meta: string;
  children?: React.ReactNode;
}) {
  const { ref, title } = useOverflowTitle(tooltip);
  return (
    <span ref={ref} className={LIST_ITEM_META_CLASS_NAME} title={title}>
      <span className="registry-list-meta-text tw:min-w-0 tw:overflow-hidden tw:text-ellipsis tw:whitespace-nowrap">
        {meta}
      </span>
      {children}
    </span>
  );
}

export function RegistryCapabilityIconTag({
  chip,
  label,
}: {
  chip: RegistryCapabilityChip;
  label: string;
}) {
  return (
    <UiTag
      tone="muted"
      className={CAPABILITY_CHIP_CLASS_NAME}
      title={label}
      role="img"
      aria-label={label}
    >
      <MaterialIcon name={chip.icon} />
    </UiTag>
  );
}

export interface RegistryListPaneProps {
  currentCategoryItems: AdminRegistryListItem[];
  filteredItems: AdminRegistryListItem[];
  isToolsTab: boolean;
  loading: boolean;
  refreshDisabled: boolean;
  searchText: string;
  selectedKey: string;
  statusDropdownOpen: boolean;
  statusFilter: RegistryStatusFilter;
  toolsLoading: boolean;
  /** 移动端：行内「更多」改用 BottomSheet 动作面板。 */
  mobile?: boolean;
  /** 行内动作进行中（保存、校验、删除、载入详情）时禁用菜单。 */
  actionsDisabled?: boolean;
  onCreate: () => void;
  onCreateConversation?: () => void;
  onRefresh: () => void;
  onSearchChange: (value: string) => void;
  onSelect: (item: AdminRegistryListItem) => void;
  onStatusDropdownOpenChange: (open: boolean) => void;
  onStatusFilterChange: (status: RegistryStatusFilter) => void;
  onEditConversation?: (item: AdminRegistryListItem) => void;
  onValidate?: (item: AdminRegistryListItem) => void;
  onDelete?: (item: AdminRegistryListItem) => void;
}

export function RegistryCategoryTabs({
  activeCategory,
  categoryCounts,
  onSwitchCategory,
  extra,
}: {
  activeCategory: RegistryConsoleTab;
  categoryCounts: Record<RegistryConsoleTab, number>;
  onSwitchCategory: (category: RegistryConsoleTab) => void;
  extra?: React.ReactNode;
}) {
  const { t } = useI18n();
  return (
    <div className={`registry-category-tabs-header ${styles.categoryTabsHeader || ""}`}>
      <div
        className={`registry-category-tabs ${styles.categoryTabs || ""}`}
        role="tablist"
        aria-label={t("registryConsole.section.categories")}
      >
        {REGISTRY_CONSOLE_TABS.map((category) => (
          <button
            type="button"
            key={category}
            role="tab"
            aria-selected={category === activeCategory}
            className={`registry-category-tab ${styles.categoryTab || ""}`}
            onClick={() => onSwitchCategory(category)}
          >
            <span>
              {translateWithFallback(
                t,
                `registryConsole.category.${category}`,
                category,
              )}
            </span>
            <strong>{categoryCounts[category]}</strong>
          </button>
        ))}
      </div>
      {extra ? (
        <div className={`registry-category-tabs-actions ${styles.categoryTabsActions || ""}`}>
          {extra}
        </div>
      ) : null}
    </div>
  );
}

export function RegistryListPane(props: RegistryListPaneProps) {
  const { t } = useI18n();
  const [actionsItem, setActionsItem] = useState<AdminRegistryListItem | null>(null);
  const [actionsOpen, setActionsOpen] = useState(false);
  const isFiltered = props.searchText.trim().length > 0 ||
    (!props.isToolsTab && props.statusFilter !== "all");
  const moreLabel = t("leftSidebar.moreActions");
  const hasRowActions =
    !props.isToolsTab &&
    Boolean(props.onEditConversation || props.onValidate || props.onDelete);
  const rowMenuItems: MenuProps["items"] = useMemo(
    () => [
      ...(props.onEditConversation
        ? [
            {
              key: "edit-conversation",
              icon: <MaterialIcon name="question_answer" />,
              label: t("resourceAssistant.conversationEdit"),
            },
          ]
        : []),
      ...(props.onValidate
        ? [
            {
              key: "validate",
              icon: <MaterialIcon name="rule" />,
              label: t("registryConsole.action.validate"),
            },
          ]
        : []),
      ...(props.onDelete
        ? [
            { type: "divider" as const },
            {
              key: "delete",
              icon: <MaterialIcon name="delete" />,
              label: t("registryConsole.action.delete"),
              danger: true,
            },
          ]
        : []),
    ],
    [props.onDelete, props.onEditConversation, props.onValidate, t],
  );
  const runRowAction = (key: string, item: AdminRegistryListItem) => {
    if (key === "edit-conversation") props.onEditConversation?.(item);
    else if (key === "validate") props.onValidate?.(item);
    else if (key === "delete") props.onDelete?.(item);
  };
  const openActions = (item: AdminRegistryListItem) => {
    setActionsItem(item);
    setActionsOpen(true);
  };
  const runSheetAction = (action: "edit" | "validate" | "delete") => {
    const item = actionsItem;
    setActionsOpen(false);
    if (!item) return;
    if (action === "edit") props.onEditConversation?.(item);
    else if (action === "validate") props.onValidate?.(item);
    else props.onDelete?.(item);
  };
  const actionsName = actionsItem
    ? registryListTitle(actionsItem) || actionsItem.file
    : "";
  const statusMenu: MenuProps = useMemo(
    () => ({
      onClick: (info) =>
        props.onStatusFilterChange(info.key as RegistryStatusFilter),
      selectedKeys: [props.statusFilter],
      items: REGISTRY_STATUS_FILTERS.map((status) => ({
        key: status,
        label: translateWithFallback(
          t,
          `registryConsole.filter.status.${status}`,
          status,
        ),
      })),
    }),
    [props, t],
  );

  return (
      <div className={LIST_CLASS_NAME}>
        <div className={TOOLBAR_CLASS_NAME}>
          <SearchFilterBar
            searchText={props.searchText}
            onSearchChange={props.onSearchChange}
            searchPlaceholder={
              props.isToolsTab
                ? t("registryConsole.searchToolsPlaceholder")
                : t("registryConsole.searchPlaceholder")
            }
            filters={
              props.isToolsTab
                ? []
                : [
                    {
                      key: "status",
                      label: t("registryConsole.filter.status.all"),
                      icon: "filter_list",
                      active: props.statusFilter !== "all",
                      open: props.statusDropdownOpen,
                      onOpenChange: props.onStatusDropdownOpenChange,
                      menu: statusMenu,
                    },
                  ]
            }
          />
          <UiButton
            size="sm"
            variant="ghost"
            iconOnly
            onClick={props.onRefresh}
            disabled={props.refreshDisabled}
            aria-label={t("registryConsole.action.refresh")}
          >
            <MaterialIcon name="refresh" />
          </UiButton>
          {!props.isToolsTab ? (
            <CreateMenuButton label={t("registryConsole.action.new")} onManual={props.onCreate} onConversation={props.onCreateConversation} />
          ) : null}
        </div>
        <div className="automation-console-count tw:text-xs tw:text-ink-muted">
          {t(
            isFiltered
              ? "registryConsole.list.count.filtered"
              : props.isToolsTab
                ? "registryConsole.list.count.tools"
                : "registryConsole.list.count",
            {
              count: isFiltered
                ? props.filteredItems.length
                : props.currentCategoryItems.length,
            },
          )}
        </div>
        <div className="automation-console-list-scroll tw:min-h-0 tw:flex-auto tw:overflow-auto">
          <Spin spinning={props.isToolsTab ? props.toolsLoading : props.loading}>
            {props.filteredItems.length === 0 ? (
              <div className="command-empty-state">
                {props.isToolsTab
                  ? t("registryConsole.tools.empty")
                  : t("registryConsole.empty")}
                {!props.isToolsTab ? (
                  <UiButton size="sm" variant="primary" onClick={props.onCreate}>
                    {t("registryConsole.action.create")}
                  </UiButton>
                ) : null}
              </div>
            ) : (
              <div className="automation-list-items tw:flex tw:flex-col">
                {props.filteredItems.map((item) => {
                  const itemKey =
                    String(item.category) === "tools"
                      ? `tools/${item.file}`
                      : registryItemKey(item);
                  const meta = props.isToolsTab
                    ? toolListMeta(item)
                    : registryListMeta(item, t);
                  const icon = registryItemIcon(item);
                  const ownerLabel = listItemOwnerLabel(item, props.isToolsTab, t);
                  const chips = props.isToolsTab ? [] : registryCapabilityChips(item);
                  const capabilityTitle = chips
                    .map((chip) => t(chip.labelKey))
                    .join(", ");
                  const row = (
                    <button
                      type="button"
                      key={itemKey}
                      className={`${LIST_ITEM_CLASS_NAME} ${itemKey === props.selectedKey ? "is-active" : ""}`}
                      onClick={() => props.onSelect(item)}
                    >
                      <span className="automation-list-item-head tw:flex tw:min-w-0 tw:items-center tw:justify-between tw:gap-2 tw:[&_.ui-tag]:flex-none">
                        {icon ? (
                          <img
                            className={styles.registryIcon}
                            src={icon.icon}
                            width={16}
                            height={16}
                            alt=""
                            aria-hidden="true"
                            data-monochrome={icon.isMonochrome}
                          />
                        ) : null}
                        <RegistryListItemTitle
                          ownerLabel={ownerLabel}
                          text={registryListTitle(item)}
                        />
                        <UiTag tone={registryStatusTone(item.status)}>
                          {translateWithFallback(
                            t,
                            `registryConsole.status.${item.status}`,
                            item.status,
                          )}
                        </UiTag>
                      </span>
                      <RegistryListItemMeta
                        tooltip={[meta, capabilityTitle].filter(Boolean).join(" · ")}
                        meta={meta}
                      >
                        {chips.length ? (
                          <span
                            className="registry-capability-chips tw:inline-flex tw:flex-none tw:items-center tw:gap-1"
                            aria-label={capabilityTitle}
                          >
                            {chips.map((chip) => (
                              <RegistryCapabilityIconTag
                                key={chip.key}
                                chip={chip}
                                label={t(chip.labelKey)}
                              />
                            ))}
                          </span>
                        ) : null}
                      </RegistryListItemMeta>
                    </button>
                  );
                  if (!hasRowActions) return row;
                  return (
                    <RowMoreMenu
                      key={itemKey}
                      items={rowMenuItems}
                      onSelect={(info) => {
                        info.domEvent.stopPropagation();
                        runRowAction(info.key, item);
                      }}
                      label={moreLabel}
                      ariaLabel={`${registryListTitle(item) || item.file}: ${moreLabel}`}
                      disabled={props.actionsDisabled}
                      className="registry-list-item-wrap"
                      onMoreClick={
                        props.mobile ? () => openActions(item) : undefined
                      }
                    >
                      {row}
                    </RowMoreMenu>
                  );
                })}
              </div>
            )}
          </Spin>
        </div>
        {props.mobile && hasRowActions ? (
          <BottomSheet
            open={actionsOpen}
            onClose={() => setActionsOpen(false)}
            ariaLabel={moreLabel}
            getContainer=".layout-mobile"
          >
            <div className="registry-actions-list">
              <div className="registry-actions-sheet-title">{actionsName}</div>
              {props.onEditConversation ? (
                <button
                  type="button"
                  className="registry-actions-row"
                  disabled={props.actionsDisabled}
                  onClick={() => runSheetAction("edit")}
                >
                  <MaterialIcon name="question_answer" />
                  <span>{t("resourceAssistant.conversationEdit")}</span>
                </button>
              ) : null}
              {props.onValidate ? (
                <button
                  type="button"
                  className="registry-actions-row"
                  disabled={props.actionsDisabled}
                  onClick={() => runSheetAction("validate")}
                >
                  <MaterialIcon name="rule" />
                  <span>{t("registryConsole.action.validate")}</span>
                </button>
              ) : null}
              {props.onDelete ? (
                <button
                  type="button"
                  className="registry-actions-row is-danger"
                  disabled={props.actionsDisabled}
                  onClick={() => runSheetAction("delete")}
                >
                  <MaterialIcon name="delete" />
                  <span>{t("registryConsole.action.delete")}</span>
                </button>
              ) : null}
            </div>
          </BottomSheet>
        ) : null}
      </div>
  );
}
