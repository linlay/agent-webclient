import { useCallback, useEffect, useRef, useState } from "react";
import { useBlocker } from "react-router-dom";
import { ApiError, getMemoryAgents, removeMemoryAgent, getMemoryFile, saveMemoryFile, deleteMemoryFile, getMemoryDates, searchMemoryFiles } from "@/shared/data";
import type { MemoryAgent, MemoryDocument, MemoryKind, MemoryMatch } from "@/shared/data";
import { useI18n } from "@/shared/i18n";
export function useMemoryFiles() {
    const { t } = useI18n();
    const [document, setDocument] = useState<MemoryDocument | null>(null);
    const [draft, setDraft] = useState("");
    const [agents, setAgents] = useState<MemoryAgent[]>([]);
    const [agentKey, setAgentKey] = useState("");
    const dateGeneration = useRef(0);
    const [dates, setDates] = useState<string[]>([]);
    const [today, setToday] = useState("");
    const [nextBefore, setNextBefore] = useState("");
    const [matches, setMatches] = useState<MemoryMatch[] | null>(null);
    const [searchBefore, setSearchBefore] = useState("");
    const [query, setQuery] = useState("");
    const [error, setError] = useState("");
    const [message, setMessage] = useState("");
    const [busy, setBusy] = useState(false);
    const [conflict, setConflict] = useState(false);
    const generation = useRef(0);
    const pending = useRef(false);
    const queryRef = useRef(query);
    queryRef.current = query;
    const searchedQuery = useRef("");
    const dirty = document !== null && draft !== document.content;
    const report = useCallback((err: unknown) => {
        const failure = err instanceof ApiError ? (err.data as { error?: { code?: string; details?: Record<string, number> } } | null)?.error : undefined;
        const reason = failure?.code;
        if (reason === "over_budget" && failure?.details) {
            setError(t("memoryFiles.over_budget") + " " + t("memoryFiles.attempt", failure.details));
            return;
        }
        if (reason === "memory_busy" || reason === "legacy_layout" || reason === "unsupported_format" || reason === "over_budget") {
            setError(t("memoryFiles." + reason));
        }
        else if (err instanceof ApiError && err.status === 409) {
            setConflict(true);
            setError(t("memoryFiles.conflict"));
        }
        else
            setError(err instanceof Error ? err.message : t("memoryFiles.error"));
    }, [t]);
    const refreshAgents = async () => {
        const result = await getMemoryAgents();
        setAgents(result.data.agents);
        setToday(result.data.today);
    };
    const refreshDates = async (key: string, before = "") => {
        const id = ++dateGeneration.current;
        if (!key) return;
        const result = await getMemoryDates(key, before);
        if (id !== dateGeneration.current) return;
        setDates(old => before ? [...new Set([...old, ...result.data.dates])] : result.data.dates);
        setToday(result.data.today);
        setNextBefore(result.data.nextBefore);
    };
    const load = async (kind: MemoryKind, date = "", key = agentKey) => {
        const id = ++generation.current;
        pending.current = true;
        setBusy(true);
        setError("");
        setMessage("");
        setConflict(false);
        try {
            const result = await getMemoryFile(kind, date, key);
            if (id !== generation.current) return;
            if (key !== agentKey) {
                setAgentKey(key);
                setDates([]);
                setNextBefore("");
                setQuery("");
                setMatches(null);
                setSearchBefore("");
            }
            setDocument(result.data);
            setDraft(result.data.content);
            await refreshDates(key);
        }
        catch (err) {
            if (id === generation.current) report(err);
        }
        finally {
            if (id === generation.current) {
                pending.current = false;
                setBusy(false);
            }
        }
    };
    useEffect(() => {
        void load("summary");
        void refreshAgents().catch(report);
        return () => { generation.current++; dateGeneration.current++; };
    }, []);
    useEffect(() => {
        const guard = (event: BeforeUnloadEvent) => { if (dirty || pending.current) {
            event.preventDefault();
            event.returnValue = "";
        } };
        window.addEventListener("beforeunload", guard);
        return () => window.removeEventListener("beforeunload", guard);
    }, [dirty]);
    const blocker = useBlocker(({ currentLocation, nextLocation }) => currentLocation.pathname !== nextLocation.pathname && (dirty || pending.current));
    useEffect(() => { if (blocker.state !== "blocked")
        return; if (!pending.current && window.confirm(t("memoryFiles.discard")))
        blocker.proceed();
    else
        blocker.reset(); }, [blocker, t]);
    const canLeave = () => !pending.current && (!dirty || window.confirm(t("memoryFiles.discard")));
    const select = (kind: MemoryKind, date = "") => { if (canLeave())
        void load(kind, date); };
    const save = async () => {
        if (!document || pending.current)
            return;
        pending.current = true;
        setBusy(true);
        setError("");
        setMessage("");
        try {
            const result = await saveMemoryFile({ ...document, content: draft });
            setDocument(result.data);
            setDraft(result.data.content);
            setConflict(false);
            setMessage(t("memoryFiles.saved"));
            await Promise.all([refreshDates(agentKey), refreshAgents()]);
        }
        catch (err) {
            report(err);
        }
        finally {
            pending.current = false;
            setBusy(false);
        }
    };
    const remove = async () => {
        if (!document || pending.current || !window.confirm(t("memoryFiles.deleteConfirm")))
            return;
        pending.current = true;
        setBusy(true);
        setError("");
        setMessage("");
        try {
            const result = await deleteMemoryFile(document);
            setDocument(result.data);
            setDraft("");
            setConflict(false);
            setMessage(t("memoryFiles.deleted"));
            await Promise.all([refreshDates(agentKey), refreshAgents()]);
        }
        catch (err) {
            report(err);
        }
        finally {
            pending.current = false;
            setBusy(false);
        }
    };
    const search = useCallback(async (before = "") => {
        if (pending.current || !query.trim())
            return;
        searchedQuery.current = query;
        pending.current = true;
        setBusy(true);
        setError("");
        try {
            const result = await searchMemoryFiles(query, before, agentKey);
            if (queryRef.current === query) {
                setMatches(old => before ? [...(old || []), ...result.data.matches] : result.data.matches);
                setSearchBefore(result.data.nextBefore);
            }
        }
        catch (err) {
            if (queryRef.current === query) report(err);
        }
        finally {
            pending.current = false;
            setBusy(false);
        }
    }, [query, report, agentKey]);
    useEffect(() => {
        setMatches(null);
        setSearchBefore("");
    }, [query]);
    useEffect(() => {
        if (!query.trim()) {
            searchedQuery.current = "";
            setMatches(null);
            setSearchBefore("");
            return;
        }
        if (busy || searchedQuery.current === query) return;
        const timer = setTimeout(() => void search(), 300);
        return () => clearTimeout(timer);
    }, [query, busy, search]);
    const selectAgent = (key: string) => {
        if (key !== agentKey && canLeave()) void load("summary", "", key);
    };
    const removeAgent = async () => {
        const agent = agents.find(item => item.agentKey === agentKey);
        if (!agent || pending.current || dirty || !window.confirm(t("memoryFiles.removeConfirm", { name: agent.name || agentKey, count: agent.dailyFiles }))) return;
        pending.current = true;
        setBusy(true);
        setError("");
        try {
            await removeMemoryAgent(agentKey, agent.revision);
            setDocument(null);
            setDraft("");
            setAgentKey("");
            setDates([]);
            setQuery("");
            setMatches(null);
            setAgents(old => old.filter(item => item.agentKey !== agentKey));
            await load("summary", "", "");
        } catch (err) {
            report(err);
        } finally {
            pending.current = false;
            setBusy(false);
        }
    };
    return { agents, agentKey, selectAgent, removeAgent, document, draft, setDraft, dates, today, nextBefore, matches, query, setQuery, searchBefore, error, message, busy, dirty, conflict,
        select, save, remove, search, canLeave, reload: () => {
            if (!canLeave()) return false;
            void load(document?.kind || "summary", document?.date);
            void refreshAgents().catch(report);
            return true;
        },
        moreDates: () => { if (!pending.current)
            void refreshDates(agentKey, nextBefore).catch(report); },
        clearSearch: () => { setMatches(null); setQuery(""); setSearchBefore(""); } };
}
