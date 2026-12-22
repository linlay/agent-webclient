import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { message } from "antd";
import {
  isRegistryEditableCategory,
  defaultRegistryFileName,
  defaultRegistryFileStem,
  filterRegistryItems,
  findRegistryFileConflict,
  normalizeToolToSummary,
  registryDetailFromSource,
  registryItemKey,
  registryListTitle,
  registryTemplateForCategory,
  toolSearchHaystack,
  type RegistryEditableCategory,
  type RegistryStatusFilter,
} from "@/features/registries/lib/registryConsole";
import {
  ApiError,
  deleteAdminSource,
  getAdminRegistries,
  getAdminSource,
  getAdminTools,
  updateAdminSource,
  validateAdminRegistry,
  type AdminRegistryDetailResponse,
  type AdminRegistryListItem,
  type AdminToolSummary,
  type RegistryConsoleTab,
} from "@/shared/data";
import { useI18n } from "@/shared/i18n";

export function useRegistryConsoleRuntime() {
  const { t } = useI18n();
  const [items, setItems] = useState<AdminRegistryListItem[]>([]);
  const [selectedKey, setSelectedKey] = useState("");
  const [detail, setDetail] = useState<AdminRegistryDetailResponse | null>(null);
  const [draft, setDraft] = useState("");
  const [searchText, setSearchText] = useState("");
  const [activeCategory, setActiveCategory] =
    useState<RegistryConsoleTab>("providers");
  const [statusFilter, setStatusFilter] =
    useState<RegistryStatusFilter>("all");
  const [loading, setLoading] = useState(false);
  const [detailLoading, setDetailLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [validating, setValidating] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [newDraft, setNewDraft] = useState(false);
  const [error, setError] = useState("");
  const [statusDropdownOpen, setStatusDropdownOpen] = useState(false);
  const [toolItems, setToolItems] = useState<AdminToolSummary[]>([]);
  const [selectedTool, setSelectedTool] = useState<AdminToolSummary | null>(null);
  const [toolsLoading, setToolsLoading] = useState(false);
  const listRequestRef = useRef(0);
  const detailRequestRef = useRef(0);
  const toolsRequestRef = useRef(0);

  const isToolsTab = activeCategory === "tools";
  const normalizedToolSummaries = useMemo(
    () => toolItems.map(normalizeToolToSummary),
    [toolItems],
  );
  const categoryCounts = useMemo(() => {
    const counts: Record<RegistryConsoleTab, number> = {
      providers: 0,
      models: 0,
      tools: toolItems.length,
    };
    for (const item of items) {
      const category = item.category as RegistryConsoleTab;
      if (category in counts) counts[category] += 1;
    }
    return counts;
  }, [items, toolItems.length]);
  const currentCategoryItems = useMemo(
    () =>
      isToolsTab
        ? normalizedToolSummaries
        : items.filter((item) => item.category === activeCategory),
    [activeCategory, isToolsTab, items, normalizedToolSummaries],
  );
  const filteredToolItems = useMemo(() => {
    const needle = searchText.trim().toLowerCase();
    if (!needle) return normalizedToolSummaries;
    return normalizedToolSummaries.filter((item) => {
      const original = toolItems.find(
        (tool) => (tool.key || tool.name || "unknown") === item.file,
      );
      return original ? toolSearchHaystack(original).includes(needle) : false;
    });
  }, [normalizedToolSummaries, searchText, toolItems]);
  const filteredItems = useMemo(
    () =>
      isToolsTab
        ? filteredToolItems
        : filterRegistryItems(items, {
            searchText,
            categoryFilter: activeCategory as RegistryEditableCategory,
            statusFilter,
          }),
    [activeCategory, filteredToolItems, isToolsTab, items, searchText, statusFilter],
  );

  const refreshToolsList = useCallback(async () => {
    const request = ++toolsRequestRef.current;
    setToolsLoading(true);
    setError("");
    try {
      const response = await getAdminTools();
      const data = response.data;
      const list: AdminToolSummary[] = (
        Array.isArray(data)
          ? data
          : (data as unknown as { items?: AdminToolSummary[] })?.items || []
      ).filter((tool) => String(tool.sourceCategory || "").trim().toLowerCase() !== "mcp");
      if (request !== toolsRequestRef.current) return null;
      setToolItems(list);
      return list;
    } catch (loadError) {
      if (request === toolsRequestRef.current) {
        setError(loadError instanceof Error ? loadError.message : String(loadError));
      }
      return null;
    } finally {
      if (request === toolsRequestRef.current) setToolsLoading(false);
    }
  }, []);

  const loadDetail = useCallback(
    async (item: Pick<AdminRegistryListItem, "category" | "file">) => {
      const request = ++detailRequestRef.current;
      setDetailLoading(true);
      setError("");
      try {
        const response = await getAdminSource({
          type: "registry",
          category: item.category,
          file: item.file,
        });
        if (request !== detailRequestRef.current) return null;
        const nextDetail = registryDetailFromSource(response.data, item);
        setDetail(nextDetail);
        setDraft(nextDetail.content || "");
        setDirty(false);
        setNewDraft(false);
        return nextDetail;
      } catch (loadError) {
        if (request === detailRequestRef.current) {
          setError(loadError instanceof Error ? loadError.message : String(loadError));
        }
        return null;
      } finally {
        if (request === detailRequestRef.current) setDetailLoading(false);
      }
    },
    [],
  );

  const loadRegistries = useCallback(
    async (preferredKey?: string, categoryOverride?: RegistryEditableCategory) => {
      const request = ++listRequestRef.current;
      setLoading(true);
      setError("");
      try {
        const response = await getAdminRegistries();
        if (request !== listRequestRef.current) return;
        const nextItems = (response.data.items || []).filter(
          (item) => isRegistryEditableCategory(item.category),
        );
        setItems(nextItems);
        const category =
          categoryOverride || (activeCategory as RegistryEditableCategory);
        const categoryItems = nextItems.filter(
          (item) => item.category === category,
        );
        const target =
          (preferredKey
            ? categoryItems.find((item) => registryItemKey(item) === preferredKey)
            : null) ||
          categoryItems.find((item) => registryItemKey(item) === selectedKey) ||
          categoryItems[0] ||
          null;
        if (target && !newDraft) {
          setSelectedKey(registryItemKey(target));
          await loadDetail(target);
        } else if (!newDraft) {
          setSelectedKey("");
          setDetail(null);
          setDraft("");
          setDirty(false);
        }
      } catch (loadError) {
        if (request === listRequestRef.current) {
          setError(loadError instanceof Error ? loadError.message : String(loadError));
        }
      } finally {
        if (request === listRequestRef.current) setLoading(false);
      }
    },
    [activeCategory, loadDetail, newDraft, selectedKey],
  );

  const loadTools = useCallback(async () => {
    const list = await refreshToolsList();
    if (!list) return;
    const first = list[0];
    setSelectedTool(first || null);
    setSelectedKey(first ? `tools/${first.key || first.name || "0"}` : "");
  }, [refreshToolsList]);

  useEffect(() => {
    void loadRegistries(undefined, "providers");
    // The initial category is stable; later refreshes are explicit.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const confirmDiscard = useCallback(
    () => !dirty || window.confirm(t("registryConsole.confirm.discard")),
    [dirty, t],
  );

  // 行内菜单对任意行生效：先按该行切换选中并载入详情，再由调用方继续执行动作。
  const openItem = useCallback(
    async (
      item: AdminRegistryListItem,
    ): Promise<AdminRegistryDetailResponse | null> => {
      if (!confirmDiscard()) return null;
      const isTool = String(item.category) === "tools";
      const key = isTool ? `tools/${item.file}` : registryItemKey(item);
      setSelectedKey(key);
      if (isTool) {
        detailRequestRef.current += 1;
        setDetailLoading(false);
        setSelectedTool(
          toolItems.find(
            (tool) => (tool.key || tool.name || "unknown") === item.file,
          ) || null,
        );
        return null;
      }
      return loadDetail(item);
    },
    [confirmDiscard, loadDetail, toolItems],
  );

  const selectItem = useCallback(
    (item: AdminRegistryListItem) => {
      void openItem(item);
    },
    [openItem],
  );

  const switchCategory = useCallback((category: RegistryConsoleTab) => {
    if (category === activeCategory || !confirmDiscard()) return;
    setActiveCategory(category);
    setNewDraft(false);
    setDirty(false);
    detailRequestRef.current += 1;
    setDetailLoading(false);
    if (category === "tools") {
      setDetail(null);
      setDraft("");
      if (toolItems.length === 0) void loadTools();
      else {
        const first = toolItems[0];
        setSelectedKey(`tools/${first.key || first.name || "0"}`);
        setSelectedTool(first);
      }
      return;
    }
    const target = items.find((item) => item.category === category);
    if (target) {
      setSelectedKey(registryItemKey(target));
      void loadDetail(target);
    } else {
      setSelectedKey("");
      setDetail(null);
      setDraft("");
    }
  }, [activeCategory, confirmDiscard, items, loadDetail, loadTools, toolItems]);

  const startNew = useCallback(() => {
    if (isToolsTab || !confirmDiscard()) return;
    detailRequestRef.current += 1;
    setDetailLoading(false);
    const category = activeCategory as RegistryEditableCategory;
    const file = defaultRegistryFileName(category, items);
    const content = registryTemplateForCategory(category, file);
    setSelectedKey(`${category}/${file}`);
    setDetail({
      category,
      file,
      key: file.replace(/\.ya?ml$/i, ""),
      status: "ready",
      summary: {},
      content,
    });
    setDraft(content);
    setDirty(true);
    setNewDraft(true);
    message.info(t("registryConsole.message.newDraft"));
    setError("");
  }, [activeCategory, confirmDiscard, isToolsTab, items, t]);

  const runValidate = useCallback(
    async (
      category: AdminRegistryListItem["category"],
      file: string,
      content: string,
    ) => {
      setValidating(true);
      setError("");
      try {
        const response = await validateAdminRegistry({
          category,
          file,
          content,
        });
        setDetail((current) =>
          current && current.category === category && current.file === file
            ? {
                ...current,
                status: response.data.status,
                diagnostics: response.data.diagnostics,
                summary: response.data.summary,
                parsed: response.data.parsed,
              }
            : current,
        );
        if (response.data.status === "invalid")
          message.error(t("registryConsole.message.validationInvalid"));
        else message.success(t("registryConsole.message.validationReady"));
      } catch (validationError) {
        setError(
          validationError instanceof Error
            ? validationError.message
            : String(validationError),
        );
      } finally {
        setValidating(false);
      }
    },
    [t],
  );

  const validateDraft = useCallback(async () => {
    if (!detail || isToolsTab) return;
    await runValidate(detail.category, detail.file, draft);
  }, [detail, draft, isToolsTab, runValidate]);

  const validateItem = useCallback(
    async (item: AdminRegistryListItem) => {
      if (isToolsTab) return;
      const current = detail;
      if (
        current &&
        !newDraft &&
        current.category === item.category &&
        current.file === item.file
      ) {
        await validateDraft();
        return;
      }
      const opened = await openItem(item);
      if (!opened) return;
      await runValidate(opened.category, opened.file, opened.content || "");
    },
    [detail, isToolsTab, newDraft, openItem, runValidate, validateDraft],
  );

  const deleteItem = useCallback(
    async (item: AdminRegistryListItem) => {
      if (isToolsTab || deleting) return;
      const { category, file } = item;
      setDeleting(true);
      setError("");
      try {
        const source = await getAdminSource({
          type: "registry",
          category,
          file,
        });
        await deleteAdminSource({
          target: { type: "registry", category, file },
          baseSha256: source.data.sha256,
        });
        const refreshed = await getAdminRegistries();
        const nextItems = (refreshed.data.items || []).filter((entry) =>
          isRegistryEditableCategory(entry.category),
        );
        setItems(nextItems);
        const current = detail;
        if (
          current &&
          !newDraft &&
          current.category === category &&
          current.file === file
        ) {
          detailRequestRef.current += 1;
          setDetailLoading(false);
          setDetail(null);
          setDraft("");
          setDirty(false);
          setSelectedKey("");
          const next = nextItems.find((entry) => entry.category === category);
          if (next) {
            setSelectedKey(registryItemKey(next));
            await loadDetail(next);
          }
        }
        message.success(
          t("registryConsole.message.deleted", {
            name: registryListTitle(item) || file,
          }),
        );
      } catch (deleteError) {
        const apiError = deleteError instanceof ApiError ? deleteError : null;
        const code = apiError
          ? String(apiError.platformError?.code || apiError.code || "")
          : "";
        if (code === "registry_in_use") {
          message.error(
            `${t("registryConsole.message.deleteInUse")} ${apiError?.message || ""}`.trim(),
          );
        } else if (code === "conflict") {
          message.error(t("registryConsole.message.deleteConflict"));
        } else {
          setError(
            deleteError instanceof Error
              ? deleteError.message
              : String(deleteError),
          );
        }
      } finally {
        setDeleting(false);
      }
    },
    [deleting, detail, isToolsTab, loadDetail, newDraft, t],
  );

  /**
   * 保存当前草稿。`fileName` 只在新建草稿弹出的命名框里传入，用于决定落盘位置；
   * 新建草稿没有基线 sha，不传 `baseSha256`，因此覆盖已有文件由后端直接原子写。
   * 成功返回 null，失败返回错误文案（同时写入页面级 error）。
   */
  const saveDraft = useCallback(
    async (fileName?: string): Promise<string | null> => {
      if (!detail || isToolsTab) return null;
      const targetFile = fileName || detail.file;
      setSaving(true);
      setError("");
      try {
        const response = await updateAdminSource({
          target: {
            type: "registry",
            category: detail.category,
            file: targetFile,
          },
          content: draft,
          baseSha256: newDraft ? undefined : detail.sha256,
        });
        const refreshedResponse = await getAdminRegistries();
        const refreshedItems = (refreshedResponse.data.items || []).filter(
          (item) => isRegistryEditableCategory(item.category),
        );
        const refreshed = refreshedItems.find(
          (item) =>
            item.category === detail.category && item.file === targetFile,
        );
        const nextDetail = {
          ...registryDetailFromSource(response.data, {
            ...detail,
            ...refreshed,
          }),
          file: targetFile,
        };
        setDetail(nextDetail);
        setDraft(nextDetail.content || draft);
        setDirty(false);
        setNewDraft(false);
        setSelectedKey(registryItemKey(nextDetail));
        setItems(refreshedItems);
        message.success(t("registryConsole.message.savedWaiting"));
        return null;
      } catch (saveError) {
        const failure =
          saveError instanceof Error ? saveError.message : String(saveError);
        setError(failure);
        return failure;
      } finally {
        setSaving(false);
      }
    },
    [detail, draft, isToolsTab, newDraft, t],
  );

  /**
   * 点保存时重拉一次列表做权威重名判断；拉取失败时退回已加载的快照，
   * 不因为一次列表请求失败就阻断保存。
   */
  const refreshFileNameConflict = useCallback(
    async (stem: string): Promise<string> => {
      if (!detail) return "";
      try {
        const response = await getAdminRegistries();
        const nextItems = (response.data.items || []).filter((item) =>
          isRegistryEditableCategory(item.category),
        );
        setItems(nextItems);
        return findRegistryFileConflict(nextItems, detail.category, stem);
      } catch {
        return findRegistryFileConflict(items, detail.category, stem);
      }
    },
    [detail, items],
  );

  /** 新建草稿命名框的默认主干：跟随草稿里的 key。 */
  const defaultFileNameStem = useMemo(
    () =>
      detail ? defaultRegistryFileStem(draft, detail.key, detail.file) : "",
    [detail, draft],
  );

  const refreshCurrent = useCallback(() => {
    if (isToolsTab) void loadTools();
    else if (detail && !newDraft) void loadDetail(detail);
  }, [detail, isToolsTab, loadDetail, loadTools, newDraft]);

  const updateDraft = useCallback((value: string) => {
    setDraft(value);
    setDirty(true);
  }, []);

  return {
    activeCategory,
    categoryCounts,
    currentCategoryItems,
    defaultFileNameStem,
    deleteItem,
    deleting,
    detail,
    detailLoading,
    dirty,
    draft,
    error,
    filteredItems,
    isToolsTab,
    loading,
    loadRegistries,
    newDraft,
    openItem,
    refreshCurrent,
    refreshFileNameConflict,
    saveDraft,
    saving,
    searchText,
    selectItem,
    selectedKey,
    selectedTool,
    setSearchText,
    setStatusDropdownOpen,
    setStatusFilter,
    startNew,
    statusDropdownOpen,
    statusFilter,
    switchCategory,
    toolsLoading,
    updateDraft,
    validateDraft,
    validateItem,
    validating,
  };
}
