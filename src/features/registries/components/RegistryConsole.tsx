import { useResourceAssistant } from "@/features/resource-assistant/hooks/useResourceAssistant";
import React, { useEffect, useRef, useState } from "react";
import { Input, Modal } from "antd";
import { useOptionalAppContext } from "@/app/state/AppContext";
import { RegistryDetailPane } from "@/features/registries/components/RegistryDetailPane";
import {
  RegistryCategoryTabs,
  RegistryListPane,
} from "@/features/registries/components/RegistryListPane";
import { useRegistryConsoleRuntime } from "@/features/registries/hooks/useRegistryConsoleRuntime";
import {
  REGISTRY_FILE_EXTENSION,
  normalizeRegistryFileStem,
  registryItemIcon,
  registryItemKey,
  registryListTitle,
  resolveRegistryFileName,
  translateWithFallback,
  type RegistryEditableCategory,
} from "@/features/registries/lib/registryConsole";
import type { AdminRegistryListItem } from "@/shared/data";
import { useI18n } from "@/shared/i18n";
import { MaterialIcon } from "@/shared/ui/MaterialIcon";
import { UiButton } from "@/shared/ui/UiButton";
import { usePanelResize } from "@/shared/ui/usePanelResize";
import { MobileSwipeDrawer, type MobileSwipeDrawerHandle } from "@/shared/ui/MobileSwipeDrawer";
import { useMobileSwipeGestures } from "@/shared/ui/hooks/useMobileSwipeGestures";
import { useMobilePageHeaderAction } from "@/shared/ui/MobilePageHeaderAction";
import styles from "./RegistryConsole.module.css";

const CONSOLE_CLASS_NAME =
  "management-page-console automation-console registry-console tw:overflow-hidden";
const ERROR_CLASS_NAME =
  "automation-console-error tw:flex tw:items-center tw:justify-between tw:gap-3 tw:rounded-control tw:border tw:px-2.5 tw:py-2 tw:text-xs tw:text-accent-danger tw:[border-color:color-mix(in_srgb,var(--accent-danger)_42%,var(--line-soft))]";
const BODY_CLASS_NAME =
  "automation-console-body tw:grid tw:min-h-0 tw:flex-auto tw:grid-cols-[var(--registry-list-col,280px)_minmax(0,1fr)] tw:overflow-hidden tw:max-[860px]:grid-cols-1 tw:max-[860px]:overflow-auto";
const LIST_PANE_CLASS_NAME =
  "registry-console-list-pane tw:relative tw:flex tw:min-h-0 tw:min-w-0 tw:flex-col tw:overflow-hidden tw:max-[860px]:max-h-[260px] tw:border-r-1 tw:border-[var(--line-soft)]";
const RESIZE_HANDLE_CLASS_NAME = "registry-console-resize-handle";

export interface RegistryConsoleProps {
  /** 移动端：列表收进左侧抽屉，详情独占整屏。 */
  mobile?: boolean;
}

export function RegistryConsole({ mobile = false }: RegistryConsoleProps) {
  const { t } = useI18n();
  const appContext = useOptionalAppContext();
  const runtime = useRegistryConsoleRuntime();
  const assistant = useResourceAssistant();
  const [listWidth, setListWidth] = useState(280);
  const consoleRootRef = useRef<HTMLDivElement>(null);
  const detailRegionRef = useRef<HTMLDivElement>(null);
  const listDrawerRef = useRef<MobileSwipeDrawerHandle>(null);
  const emptyPanelRef = useRef<MobileSwipeDrawerHandle>(null);
  const [mobileListOpen, setMobileListOpen] = useState(false);
  const mobileListLayout = Boolean(mobile);
  const listStartWidthRef = useRef(280);
  const { handlePointerDown: handleListResize } = usePanelResize({
    axis: "horizontal",
    onResizeStart: () => {
      listStartWidthRef.current = listWidth;
    },
    onResize: (delta) =>
      setListWidth(
        Math.max(220, Math.min(520, listStartWidthRef.current + delta)),
      ),
  });
  const canLeaveDraft = () =>
    !runtime.dirty || window.confirm(t("registryConsole.confirm.discard"));
  const refresh = () => {
    if (runtime.isToolsTab || runtime.detail) {
      if (!canLeaveDraft()) return;
      runtime.refreshCurrent();
      return;
    }
    void runtime.loadRegistries(
      runtime.selectedKey,
      runtime.activeCategory as RegistryEditableCategory,
    );
  };

  const handleEditConversation = () => {
    const detail = runtime.detail;
    if (detail && !runtime.saving && !assistant.opening) {
      void assistant.open({
        kind: "registry",
        category: detail.category,
        target: { id: detail.file, name: detail.name || detail.key },
      });
    }
  };

  const isCurrentItem = (item: AdminRegistryListItem) => {
    const detail = runtime.detail;
    return Boolean(
      detail &&
        !runtime.newDraft &&
        detail.category === item.category &&
        detail.file === item.file,
    );
  };

  // 行内菜单对未选中行同样生效：先切到该行并载入详情，再执行动作。
  const runEditConversation = async (item: AdminRegistryListItem) => {
    if (mobileListLayout) setMobileListOpen(false);
    if (runtime.saving || assistant.opening) return;
    if (!isCurrentItem(item) && !(await runtime.openItem(item))) return;
    void assistant.open({
      kind: "registry",
      category: item.category,
      target: {
        id: item.file,
        name: registryListTitle(item) || item.key || item.file,
      },
    });
  };

  const runValidate = (item: AdminRegistryListItem) => {
    if (mobileListLayout) setMobileListOpen(false);
    void runtime.validateItem(item);
  };

  const requestDelete = (item: AdminRegistryListItem) => {
    if (mobileListLayout) setMobileListOpen(false);
    const name = registryListTitle(item) || item.key || item.file;
    const discardNote =
      isCurrentItem(item) && runtime.dirty
        ? ` ${t("registryConsole.confirm.deleteUnsaved")}`
        : "";
    Modal.confirm({
      title: t("registryConsole.confirm.deleteTitle"),
      content: `${t("registryConsole.confirm.deleteContent", {
        name,
        file: `${item.category}/${item.file}`,
      })}${discardNote}`,
      okText: t("registryConsole.confirm.deleteOk"),
      cancelText: t("registryConsole.confirm.deleteCancel"),
      okButtonProps: { danger: true },
      onOk: () => runtime.deleteItem(item),
    });
  };

  // ---- 新建草稿保存：先由用户确认文件名，再落盘 ----
  const nameBusyRef = useRef(false);
  const [nameDialogOpen, setNameDialogOpen] = useState(false);
  const [nameStem, setNameStem] = useState("");
  const [nameError, setNameError] = useState<"" | "empty" | "invalid">("");
  const [nameConflict, setNameConflict] = useState("");
  const [nameSaveError, setNameSaveError] = useState("");
  const [nameBusy, setNameBusy] = useState(false);

  const closeNameDialog = () => {
    if (nameBusy) return;
    setNameDialogOpen(false);
    setNameError("");
    setNameConflict("");
    setNameSaveError("");
  };

  const handleSaveRequest = () => {
    if (!runtime.detail || !runtime.dirty || runtime.saving) return;
    // 已存在的条目走原有保存路径（带 baseSha256 冲突保护），只有新建草稿才需要命名。
    if (!runtime.newDraft) {
      void runtime.saveDraft();
      return;
    }
    setNameStem(runtime.defaultFileNameStem);
    setNameError("");
    setNameConflict("");
    setNameSaveError("");
    setNameDialogOpen(true);
  };

  const handleNameStemChange = (value: string) => {
    setNameStem(value);
    setNameSaveError("");
    // 改了名字，之前的重名结论就作废了。
    setNameConflict("");
    const normalized = normalizeRegistryFileStem(value);
    setNameError(normalized.ok ? "" : normalized.reason);
  };

  const submitNameDialog = async (overwrite: boolean) => {
    if (nameBusyRef.current) return;
    const normalized = normalizeRegistryFileStem(nameStem);
    if (!normalized.ok) {
      setNameError(normalized.reason);
      return;
    }
    setNameError("");
    nameBusyRef.current = true;
    setNameBusy(true);
    try {
      if (!overwrite) {
        const conflict = await runtime.refreshFileNameConflict(normalized.stem);
        if (conflict) {
          // 重名不弹第二个 Modal：只在输入框下方内联警告，主按钮换成「覆盖保存」。
          setNameConflict(conflict);
          return;
        }
      }
      const fileName = resolveRegistryFileName(
        normalized.stem,
        overwrite ? nameConflict : undefined,
      );
      const failure = await runtime.saveDraft(fileName);
      if (failure) {
        setNameSaveError(failure);
        return;
      }
      setNameDialogOpen(false);
      setNameError("");
      setNameConflict("");
      setNameSaveError("");
    } finally {
      nameBusyRef.current = false;
      setNameBusy(false);
    }
  };

  const nameCategory = runtime.detail?.category || runtime.activeCategory;
  const namePreview = normalizeRegistryFileStem(nameStem);
  const namePreviewStem = namePreview.ok ? namePreview.stem : nameStem.trim();
  const namePreviewFile = resolveRegistryFileName(
    namePreviewStem,
    nameConflict || undefined,
  );

  const categoryLabel = translateWithFallback(
    t,
    `registryConsole.category.${runtime.activeCategory}`,
    runtime.activeCategory,
  );
  const selectedItem =
    runtime.currentCategoryItems.find(
      (item) => registryItemKey(item) === runtime.selectedKey,
    ) ||
    runtime.filteredItems.find(
      (item) => registryItemKey(item) === runtime.selectedKey,
    );
  const detailName = runtime.detail
    ? runtime.detail.name || runtime.detail.key || runtime.detail.file
    : "";
  const currentName =
    (runtime.isToolsTab ? runtime.selectedTool?.name || "" : detailName) ||
    (selectedItem ? registryListTitle(selectedItem) : "") ||
    categoryLabel;
  const selectedIcon = selectedItem ? registryItemIcon(selectedItem) : null;
  const headerIcon = runtime.isToolsTab
    ? "build"
    : runtime.activeCategory === "providers"
      ? "hub"
      : "smart_toy";

  useEffect(() => {
    if (!mobileListLayout) setMobileListOpen(false);
  }, [mobileListLayout]);
  useEffect(() => {
    const element = detailRegionRef.current;
    if (!element) return;
    element.inert = mobileListOpen;
    return () => { element.inert = false; };
  }, [mobileListOpen]);

  const openMobileList = () => setMobileListOpen(true);
  const closeMobileList = () => setMobileListOpen(false);
  const toggleMobileList = () => setMobileListOpen((open) => !open);
  useMobileSwipeGestures({
    rootRef: consoleRootRef,
    left: {
      ref: listDrawerRef,
      open: mobileListOpen,
      onOpen: openMobileList,
      onClose: closeMobileList,
    },
    right: {
      ref: emptyPanelRef,
      open: false,
      onOpen: () => {},
      onClose: () => {},
    },
    disabled: !mobileListLayout,
  });
  useMobilePageHeaderAction(
    mobileListLayout
      ? {
          label: currentName,
          ariaLabel: t("registryConsole.mobile.switcherAriaLabel", {
            name: currentName,
          }),
          avatar: selectedIcon ? (
            <img
              className={styles.registryIcon}
              src={selectedIcon.icon}
              width={20}
              height={20}
              alt=""
              aria-hidden="true"
              data-monochrome={selectedIcon.isMonochrome}
            />
          ) : (
            <MaterialIcon
              name={headerIcon}
              style={{ width: 20, height: 20, fontSize: 20 }}
            />
          ),
          icon: "swap_horiz",
          expanded: mobileListOpen,
          onActivate: toggleMobileList,
        }
      : null,
  );

  const categoryActions = mobileListLayout ? (
    <>
      <UiButton
        size="sm"
        variant="ghost"
        iconOnly
        onClick={refresh}
        disabled={
          runtime.isToolsTab
            ? runtime.loading || runtime.toolsLoading
            : runtime.detail
              ? runtime.newDraft || runtime.detailLoading
              : runtime.loading
        }
        title={t(
          runtime.isToolsTab
            ? "registryConsole.action.refresh"
            : "registryConsole.action.refreshFile",
        )}
        aria-label={t(
          runtime.isToolsTab
            ? "registryConsole.action.refresh"
            : "registryConsole.action.refreshFile",
        )}
      >
        <MaterialIcon name="refresh" />
      </UiButton>
      {!runtime.isToolsTab && runtime.detail ? (
        <UiButton
          size="sm"
          variant="primary"
          iconOnly
          aria-label={t("registryConsole.action.save")}
          loading={runtime.saving}
          disabled={runtime.saving || !runtime.dirty}
          onClick={handleSaveRequest}
        >
          <MaterialIcon name="save" />
        </UiButton>
      ) : null}
    </>
  ) : (
    <>
      {runtime.isToolsTab ? (
        <UiButton
          size="sm"
          variant="ghost"
          iconOnly
          onClick={refresh}
          disabled={runtime.loading || runtime.toolsLoading}
          title={t("registryConsole.action.refresh")}
          aria-label={t("registryConsole.action.refresh")}
        >
          <MaterialIcon name="refresh" />
        </UiButton>
      ) : runtime.detail ? (
        <>
          {runtime.dirty ? (
            <span className="registry-dirty tw:text-xs tw:text-ink-muted">
              {t("registryConsole.message.unsaved")}
            </span>
          ) : null}
          <UiButton
            size="sm"
            variant="ghost"
            iconOnly
            onClick={refresh}
            disabled={runtime.newDraft || runtime.detailLoading}
            title={t("registryConsole.action.refreshFile")}
            aria-label={t("registryConsole.action.refreshFile")}
          >
            <MaterialIcon name="refresh" />
          </UiButton>
          <UiButton
            size="sm"
            variant="primary"
            className="tw:ml-2"
            onClick={handleSaveRequest}
            disabled={runtime.saving || !runtime.dirty}
          >
            <MaterialIcon name="save" />
            <span>{t("registryConsole.action.save")}</span>
          </UiButton>
        </>
      ) : (
        <UiButton
          size="sm"
          variant="ghost"
          iconOnly
          onClick={refresh}
          disabled={runtime.loading}
          title={t("registryConsole.action.refreshFile")}
          aria-label={t("registryConsole.action.refreshFile")}
        >
          <MaterialIcon name="refresh" />
        </UiButton>
      )}
    </>
  );

  const listPane = (
    <div className={LIST_PANE_CLASS_NAME}>
      <RegistryListPane
        currentCategoryItems={runtime.currentCategoryItems}
        filteredItems={runtime.filteredItems}
        isToolsTab={runtime.isToolsTab}
        loading={runtime.loading}
        refreshDisabled={
          runtime.loading || runtime.saving || runtime.toolsLoading
        }
        searchText={runtime.searchText}
        selectedKey={runtime.selectedKey}
        statusDropdownOpen={runtime.statusDropdownOpen}
        statusFilter={runtime.statusFilter}
        toolsLoading={runtime.toolsLoading}
        mobile={mobileListLayout}
        actionsDisabled={
          runtime.saving ||
          runtime.deleting ||
          runtime.validating ||
          runtime.detailLoading ||
          assistant.opening
        }
        onCreate={() => {
          if (mobileListLayout) setMobileListOpen(false);
          runtime.startNew();
        }}
        onCreateConversation={() => {
          if (!runtime.saving && !assistant.opening && canLeaveDraft()) {
            if (mobileListLayout) setMobileListOpen(false);
            void assistant.open({
              kind: "registry",
              category: runtime.activeCategory,
            });
          }
        }}
        onRefresh={refresh}
        onSearchChange={runtime.setSearchText}
        onSelect={(item) => {
          if (mobileListLayout) setMobileListOpen(false);
          runtime.selectItem(item);
        }}
        onStatusDropdownOpenChange={runtime.setStatusDropdownOpen}
        onStatusFilterChange={runtime.setStatusFilter}
        onEditConversation={(item) => void runEditConversation(item)}
        onValidate={runValidate}
        onDelete={requestDelete}
      />
      {mobileListLayout ? null : (
        <button
          type="button"
          role="separator"
          aria-orientation="vertical"
          className={RESIZE_HANDLE_CLASS_NAME}
          onPointerDown={handleListResize}
        />
      )}
    </div>
  );

  return (
    <div
      ref={consoleRootRef}
      className={`${CONSOLE_CLASS_NAME} ${mobileListLayout ? "is-mobile" : ""}`}
    >
      <RegistryCategoryTabs
        activeCategory={runtime.activeCategory}
        categoryCounts={runtime.categoryCounts}
        onSwitchCategory={runtime.switchCategory}
        extra={categoryActions}
      />
      {runtime.error ? (
        <div className={ERROR_CLASS_NAME}>
          <span>{runtime.error}</span>
          <UiButton size="sm" variant="ghost" onClick={refresh}>
            {t("registryConsole.action.retry")}
          </UiButton>
        </div>
      ) : null}
      <div
        className={BODY_CLASS_NAME}
        style={
          { "--registry-list-col": `${listWidth}px` } as React.CSSProperties
        }
      >
        {mobileListLayout ? null : listPane}
        <div ref={detailRegionRef} className="registry-console-detail-region">
          <RegistryDetailPane
            detail={runtime.detail}
            detailLoading={runtime.detailLoading}
            dirty={runtime.dirty}
            draft={runtime.draft}
            isToolsTab={runtime.isToolsTab}
            newDraft={runtime.newDraft}
            saving={runtime.saving}
            selectedTool={runtime.selectedTool}
            theme={appContext?.state.themeMode ?? "light"}
            validating={runtime.validating}
            onEditConversation={handleEditConversation}
            onDraftChange={runtime.updateDraft}
            onRefresh={runtime.refreshCurrent}
            onSave={handleSaveRequest}
            onValidate={() => void runtime.validateDraft()}
          />
        </div>
      </div>
      <Modal
        open={nameDialogOpen}
        title={t("registryConsole.nameDialog.title")}
        onCancel={closeNameDialog}
        footer={null}
        width={460}
        centered
        destroyOnHidden
      >
        <div className={styles.nameDialog}>
          <label className={styles.nameLabel} htmlFor="registry-file-name-input">
            {t("registryConsole.nameDialog.label")}
          </label>
          <Input
            id="registry-file-name-input"
            value={nameStem}
            autoFocus
            disabled={nameBusy}
            status={nameError || nameConflict ? "error" : undefined}
            suffix={
              <span className={styles.nameSuffix}>
                {REGISTRY_FILE_EXTENSION}
              </span>
            }
            onChange={(event) => handleNameStemChange(event.target.value)}
            onKeyDown={(event) => {
              if (event.key !== "Enter") return;
              event.preventDefault();
              void submitNameDialog(Boolean(nameConflict));
            }}
          />
          {namePreviewStem ? (
            <div className={styles.nameHint}>
              {t("registryConsole.nameDialog.hint", {
                path: `${nameCategory}/${namePreviewFile}`,
              })}
            </div>
          ) : null}
          {nameError ? (
            <div className={styles.nameError} role="alert">
              {t(`registryConsole.nameDialog.error.${nameError}`)}
            </div>
          ) : null}
          {nameConflict ? (
            <div className={styles.nameConflict} role="alert">
              {t("registryConsole.nameDialog.conflict", {
                file: `${nameCategory}/${nameConflict}`,
              })}
            </div>
          ) : null}
          {nameSaveError ? (
            <div className={styles.nameError} role="alert">
              {nameSaveError}
            </div>
          ) : null}
          <div className={styles.nameActions}>
            <UiButton
              size="sm"
              variant="ghost"
              disabled={nameBusy}
              onClick={closeNameDialog}
            >
              {t("registryConsole.nameDialog.cancel")}
            </UiButton>
            {nameConflict ? (
              <UiButton
                size="sm"
                variant="primary"
                color="danger"
                loading={nameBusy}
                onClick={() => void submitNameDialog(true)}
              >
                {t("registryConsole.nameDialog.overwrite")}
              </UiButton>
            ) : (
              <UiButton
                size="sm"
                variant="primary"
                loading={nameBusy}
                onClick={() => void submitNameDialog(false)}
              >
                {t("registryConsole.action.save")}
              </UiButton>
            )}
          </div>
        </div>
      </Modal>
      {mobileListLayout ? (
        <MobileSwipeDrawer
          ref={listDrawerRef}
          side="left"
          open={mobileListOpen}
          onClose={closeMobileList}
          ariaLabel={t("registryConsole.mobile.listTitle")}
          className="registry-mobile-list-drawer"
          fullWidth
        >
          {listPane}
        </MobileSwipeDrawer>
      ) : null}
    </div>
  );
}
