import { useEngineSession } from "@/features/composer/hooks/useEngineSession";
import { EngineSessionControls } from "@/features/composer/components/EngineSessionControls";
import { hasUrlReference } from "@/shared/contracts/references";
import { usesMailboxSend } from "@/features/composer/lib/messageEntry";
import { locateSelectedTextReference } from "@/shared/data/desktop/selectedTextLocate";
import { bindCssModuleClasses } from "@/shared/utils/cssModuleClasses";
import composerPresentation from "@/features/composer/components/ComposerPresentation.module.css";
import { FailedSubmissions } from "./FailedSubmissions";
import { ComposerSeason } from "./ComposerSeason";
import type { Season } from "../lib/seasonalArtwork";
import { readComposerModel } from "../lib/composerModelSelection";
import { mergeRunAccessLevel, resolveRunAccessLevel } from "@/features/runs/lib/accessLevel";
import { readComposerAccessLevel, readComposerQueryAccessLevel, resolveComposerAccessScope } from "../lib/composerAccessLevel";
import { AgentConfigurationLink } from "@/features/composer/components/AgentConfigurationLink";
import { setPackageSelection, skillIdentity, toggleSkillSelection } from "../lib/skillPackages";
import { SelectionAnnotations } from "@/features/selection/components/SelectionAnnotations";
import { canContinueChat, hasQueryHistory, hasSendableContent, hasSendableQuery } from "@/features/composer/lib/sendEligibility";
import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import type { TextAreaRef } from "antd/es/input/TextArea";
import { App as AntdApp } from "antd";
import {
  useAppContext,
  useAppDispatch,
  useAppState,
} from "@/app/state/AppContext";
import { Buildin } from "@/features/tools/components/buildin";
import { AwaitingHtmlContainer } from "@/features/tools/components/AwaitingHtmlContainer";
import { AwaitingShell } from "@/features/composer/components/AwaitingShell";
import { MentionSuggest } from "@/features/composer/components/MentionSuggest";
import { ComposerPopover } from "@/features/composer/components/ComposerPopover";
import { SlashPaletteContent } from "@/features/composer/components/SlashPalette";
import { SteerBar } from "@/features/composer/components/SteerBar";
import {
  ComposerProvider,
  type ComposerContextValue,
} from "@/features/composer/components/ComposerContext";
import { ComposerAttachments } from "@/features/composer/components/ComposerAttachments";
import { ComposerInput } from "@/features/composer/components/ComposerInput";
import { useKBaseOptions } from "@/features/kbases/hooks/useKBaseOptions";
import { parseLeadingAgentMention } from "@/features/composer/lib/mentionParser";
import { resolveMentionCandidatesFromState } from "@/features/composer/lib/mentionCandidates";
import { ComposerActions } from "@/features/composer/components/ComposerActions";
import { ComposerWonders } from "@/features/composer/components/ComposerWonders";
import { ComposerContextBar } from "@/features/composer/components/ComposerContextBar";
import {
  resolveCurrentWorkerSummary,
  supportsActiveRunContextCompact,
} from "@/features/workers/lib/currentWorker";
import type { ComposerRequiredSkill } from "@/features/composer/lib/composerAttachments";
import {
  getLatestQueryText,
  type SlashPaletteItem,
  type ResolvedSlashPackageDefinition,
} from "@/features/composer/lib/slashCommands";
import { useSpeechInput } from "@/features/composer/hooks/useSpeechInput";
import { useActiveRunIdentity } from "@/features/composer/hooks/useActiveRunIdentity";
import { useComposerAttachments } from "@/features/composer/hooks/useComposerAttachments";
import { useDesktopNativeShare } from "@/features/composer/hooks/useDesktopNativeShare";
import { useDesktopAwaitingDigit } from "@/features/composer/hooks/useDesktopAwaitingDigit";
import { useComposerAwaiting } from "@/features/composer/hooks/useComposerAwaiting";
import { useComposerKeyboard } from "@/features/composer/hooks/useComposerKeyboard";
import { useComposerLifecycle } from "@/features/composer/hooks/useComposerLifecycle";
import { useComposerMention } from "@/features/composer/hooks/useComposerMention";
import { useRuntimeAccessLevel } from "@/features/composer/hooks/useRuntimeAccessLevel";
import { useComposerSend } from "@/features/composer/hooks/useComposerSend";
import { useInputHistory } from "@/features/composer/hooks/useInputHistory";
import { useComposerSlash } from "@/features/composer/hooks/useComposerSlash";
import { useComposerWonders } from "@/features/composer/hooks/useComposerWonders";
import { useCommandOverlayOpen } from "@/features/command-center/components/CommandOverlayProvider";
import { useGlobalSearchOpen } from "@/features/search/components/GlobalSearchOverlayProvider";
import { isDictationEnabled, isVoiceEnabled } from "@/shared/config/featureFlags";
import type {
  AgentSkill,
  QueryAccessLevel,
  QueryModelOverride,
} from "@/shared/data";
import { useI18n } from "@/shared/i18n";
import { resolveMainChatRuntime } from "@/features/runs/lib/runRuntimeState";
import { areConversationInteractionsBlocked } from "@/features/conversation/lib/chatTransition";
import { useConversationSurface } from "@/shared/ui/ConversationSurfaceContext";
import { UiButton } from "@/shared/ui/UiButton";
import { useHostRequiredSkills } from "@/features/composer/components/HostRequiredSkillsContext";
import { SelectedTextFragmentsPill } from "@/features/selection/components/SelectedTextFragmentsPill";
import { useDesktopSelectionActions } from "@/features/composer/hooks/useDesktopSelectionActions";
import { BrowserSelectionToolbar } from "@/features/selection/components/BrowserSelectionToolbar";
import { BrowserSelectionPanels } from "@/features/composer/components/BrowserSelectionPanels";
import { isDesktopAppMode } from "@/shared/utils/routing";
import { ComposerCamera } from "./ComposerCamera";
import { isMobilePath } from "@/shared/utils/mobileRoutes";
import { useSelectedTextFragments } from "@/features/selection/hooks/useSelectedTextFragments";
import { useComposerSkillMenuQuery } from "../hooks/useComposerSkillMenuQuery";
import { useAgentInteraction } from "@/features/composer/hooks/useAgentInteraction";
import { isInteractionPending } from "@/shared/contracts/interaction";
import { resolveEditingModeSync, shouldClearPlanningMode } from "@/features/composer/lib/editingModeSync";
import { resolveSkillDisplayName } from "@/features/skills/lib/skillDisplayName";
import { mergeSelectedTextFragments, mergeSelectionItems, selectedTextFragmentFromAttachment } from "@/features/selection/lib/selectedTextReference";

import { FileDropOverlay, useFileDropTarget, useConversationFileDropReceiver, useFileDropSurfaceHost } from "@/shared/ui/ConversationFileDrop";
import { useAgentAvailability } from "@/features/composer/hooks/useAgentAvailability";
const presentationClasses = bindCssModuleClasses({ ...composerPresentation });


interface ComposerAreaProps {
  season?: Season;
  enableNewChatContext?: boolean;
  emptyInputMinRows?: number;
  inputMaxRows?: number;
  showWonders?: boolean;
}

const COMPOSER_AREA_CLASS = "composer-area tw:relative tw:h-full";
const COMPOSER_AREA_FRONTEND_CLASS = "is-frontend-active";
const COMPOSER_LAYOUT_CLASS =
  "composer-layout tw:flex tw:items-stretch tw:gap-3.5 tw:h-full";
const COMPOSER_STACK_CLASS =
  "composer-stack tw:flex tw:min-w-0 tw:flex-1 tw:flex-col";
const COMPOSER_PILL_CLASS =
  presentationClasses("composer-pill tw:bg-[var(--control-input-bg)] tw:rounded-[var(--control-radius-lg)] tw:[--composer-main-min-height:84px] tw:relative tw:flex tw:gap-[2px] tw:min-w-0 tw:flex-1 tw:flex-col tw:items-start tw:border tw:border-border tw:p-1.5 tw:backdrop-blur-[10px] tw:duration-[220ms] tw:ease-in-out tw:[&_textarea]:flex-1 tw:[&_textarea]:resize-none tw:[&_textarea]:rounded-none tw:[&_textarea]:border-0 tw:[&_textarea]:bg-transparent tw:[&_textarea]:p-1.5 tw:[&_textarea]:leading-[1.45] tw:[&_textarea]:outline-none tw:mb-[10px]");
const COMPOSER_PILL_FRONTEND_CLASS = "tw:hidden";
const COMPOSER_PILL_VOICE_CLASS =
  "tw:!border-[color-mix(in_srgb,var(--accent-electric)_16%,var(--line-soft))] tw:!bg-[radial-gradient(circle_at_0%_0%,rgba(94,165,255,0.1),transparent_32%),radial-gradient(circle_at_100%_100%,rgba(13,191,143,0.08),transparent_36%),color-mix(in_srgb,var(--bg-elev-2)_97%,transparent)] tw:!py-1.5 tw:!pr-1.5 tw:!pl-3";
const VOICE_HINT_CLASS =
  "voice-hint tw:mt-1 tw:px-2 tw:py-0 tw:text-[10px] tw:text-ink-muted";
const EMPTY_AGENT_SKILLS: readonly AgentSkill[] = [];

export const ComposerArea: React.FC<ComposerAreaProps> = ({
  season,
  enableNewChatContext = false,
  emptyInputMinRows = 5,
  inputMaxRows = 10,
  showWonders = true,
}) => {
  const state = useAppState();
  const dispatch = useAppDispatch();
  const isCommandOverlayOpen = useCommandOverlayOpen();
  const isGlobalSearchOpen = useGlobalSearchOpen();
  const isAnyOverlayOpen = isCommandOverlayOpen || isGlobalSearchOpen;
  const { stateRef, querySessionsRef, activeQuerySessionRequestIdRef } =
    useAppContext();
  const { t } = useI18n();
  const { message } = AntdApp.useApp();
  const composerRef = useRef<HTMLDivElement>(null);
  const composerPillRef = useRef<HTMLDivElement>(null);
  const composerStackRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<TextAreaRef>(null);
  const isComposingRef = useRef(false);
  const deferredSendRequestedRef = useRef(false);
  const deferredDirectSteerRef = useRef(false);
  const [deferredSendReady, setDeferredSendReady] = useState(false);
  const [inputValue, setInputValue] = useState("");
  const [controlParams, setControlParams] = useState<Record<string, unknown>>(
    {},
  );
  const isRestoringDraftRef = useRef(false);

  // Restore: 当 state.composerDraft 被 reducer 更改（SET_CHAT_ID 恢复草稿）时，同步到 inputValue
  useEffect(() => {
    if (state.composerDraft !== inputValue) {
      isRestoringDraftRef.current = true;
      setInputValue(state.composerDraft);
    }
  }, [state.composerDraft]);

  useEffect(() => {
    if (state.composerDraft === inputValue) {
      return;
    }
    if (isRestoringDraftRef.current) {
      isRestoringDraftRef.current = false;
      return; // 这是 restore 触发的，不写回 reducer
    }
    dispatch({ type: "SET_COMPOSER_DRAFT", draft: inputValue });
  }, [dispatch, inputValue, state.composerDraft]);

  const isFrontendActive = !!state.activeFrontendTool;
  const dictationEnabled = isDictationEnabled();
  const currentWorker = useMemo(
    () => resolveCurrentWorkerSummary(state),
    [state],
  );
  const interactionConfig = useAgentInteraction(currentWorker);
  const currentAgentKey = useMemo(() => {
    if (currentWorker?.type !== "agent") {
      return "";
    }
    return String(currentWorker.sourceId || "").trim();
  }, [currentWorker]);
  const agentAvailability = useAgentAvailability(currentAgentKey, state.chatId);
  const agentExecutionBlocked = agentAvailability.status !== "available";
  const { activeRunId, activeRunOwner } = useActiveRunIdentity(state);
  const isExternalEngine = currentWorker?.raw?.engine === "acp";
  const engineId = String((currentWorker?.raw?.meta as Record<string, unknown> | undefined)?.engineId || "");
  const voiceEnabled = !isExternalEngine && isVoiceEnabled() && state.voiceChat.capabilities?.enabled === true;
  const isVoiceMode = voiceEnabled && state.inputMode === "voice";
  const voiceModeAvailable = voiceEnabled && Boolean(currentWorker?.raw);
  const mainChatRuntime = resolveMainChatRuntime(
    stateRef,
    activeQuerySessionRequestIdRef,
    querySessionsRef,
  );
  const isMainChatRunning = mainChatRuntime.running;
  const referenceSelectionDisabled = isExternalEngine || (isMainChatRunning &&
    ["PROXY", "CHANNEL"].includes(String(currentWorker?.raw?.mode || "").toUpperCase()));
  const presentation = useConversationSurface();
  // The /mobile shell is touch-first: Enter starts a new line and sending stays on
  // the explicit send button, so a phone keyboard never submits by accident.
  const touchComposer = isMobilePath(typeof window === "undefined" ? undefined : window.location.pathname);
  const conversationBlocking = presentation?.blocked ?? areConversationInteractionsBlocked(state);
  const chatTransitionBlocking = agentExecutionBlocked || conversationBlocking;
  const inputDisabled = conversationBlocking || (agentExecutionBlocked && agentAvailability.status !== "checking");
  const lastNode = isExternalEngine ? state.timelineNodes.get(state.timelineOrder.at(-1) ?? "") : undefined;
  const engineSession = useEngineSession({
    enabled: isExternalEngine && !chatTransitionBlocking,
    active: !chatTransitionBlocking,
    engineId,
    agentKey: currentAgentKey,
    chatId: state.chatId,
    draftChatId: state.composerUploadChatId,
    running: isMainChatRunning,
    authFailureId: lastNode?.errorDetail?.code === "auth_required" ? lastNode.id : undefined,
  });
  const fileDropAllowed = !inputDisabled && !isFrontendActive && !isVoiceMode && interactionConfig.attachment.localFiles;
  useDesktopAwaitingDigit({ state, stateRef, blocked: chatTransitionBlocking || isAnyOverlayOpen });
  const {
    addContextReference,
    setContextReferences,
    attachmentChatId,
    attachmentResetVersion,
    attachments,
    canCaptureDesktopScreenshot,
    captureDesktopScreenshot,
    clearComposerAttachments,
    fileInputRef,
    handleFileDrop,
    handleFileSelection,
    handleFilePaste,
    handleRemoveAttachment,
    hasStagedAttachments,
    hasUploadingAttachments,
    hasFailedAttachments,
    isCapturingDesktopScreenshot,
    openFilePicker,
    stageReviewAttachment,
    stageFiles,
    sendAttachmentMeta,
    sendReferences,
    uploadStagedAttachments,
  } = useComposerAttachments({
    interactionConfig,
    dispatch,
    isFrontendActive,
    isVoiceMode,
    mainChatRunning: isMainChatRunning,
    onError: (text) => {
      void message.error(text || t("composer.actions.screenshotFailed"));
    },
    state,
  });
  const includesUrlReference = hasUrlReference(sendReferences);
  const literalDraft = isExternalEngine || includesUrlReference || (!state.chatId && state.literalNewChatDraft);
  const fileDropReceiver = { enabled: fileDropAllowed, resetKey: `${state.chatId}:${state.workerSelectionKey}`, onDrop: handleFileDrop };
  const stageFileDragActive = useConversationFileDropReceiver(fileDropReceiver);
  const fileDrop = useFileDropTarget(fileDropReceiver);
  const fileDropHighlight = fileDropAllowed && (fileDrop.active || stageFileDragActive);
  // The composer owns the drop, but the hint covers the whole conversation
  // column. Shells without that column keep the composer-frame hint.
  const fileDropSurfaceHost = useFileDropSurfaceHost(composerRef, fileDropHighlight);
  const fileDropHint = fileDropHighlight ? (
    <FileDropOverlay
      variant={fileDropSurfaceHost ? "surface" : "field"}
      title={t("composer.attachments.dropTitle")}
      hint={t("composer.attachments.dropHint")}
    />
  ) : null;
  const nativeShare = useDesktopNativeShare({
    enabled: enableNewChatContext,
    chatId: state.chatId,
    pendingAgentKey: state.pendingNewChatAgentKey,
    interactionPending: isInteractionPending(interactionConfig),
    attachmentResetVersion,
    stageFiles,
  });
  // These menu selections are projections of the shared reference collection.
  const kbaseSelection = useMemo(
    () => attachments.filter(item => item.type === "kbase").map(item => ({
      id: String((item.references[0] as {id?: string})?.id || ""),
      name: item.name,
    })),
    [attachments],
  );
  const kbaseTargetAgentKey = (!literalDraft && parseLeadingAgentMention(inputValue, resolveMentionCandidatesFromState(state)).mentionAgentKey) || currentAgentKey;
  const kbaseCatalog = useKBaseOptions(kbaseTargetAgentKey, kbaseSelection.length > 0 || kbaseTargetAgentKey !== currentAgentKey);
  const updateKbaseReferences = (libraries: import("@/features/kbases/lib/kbasesState").SelectedKBase[]) => setContextReferences("kbase", libraries.map(item => ({type:"kbase", id:item.id, name:item.name})));
  const kbaseMenuAvailable = kbaseTargetAgentKey === currentAgentKey ? interactionConfig.attachment.kbases === true : kbaseCatalog.status === "success";
  const accessScope = resolveComposerAccessScope(state.accessToken);
  const accessAgentKey = currentAgentKey || ((""));
  const accessTarget = useMemo(() => ({
    scope: accessScope, chatId: state.chatId, agentKey: accessAgentKey,
  }), [accessScope, state.chatId, accessAgentKey]);
  const modelOverride = interactionConfig.model ? readComposerModel(state, accessTarget) : {};
  const setModelOverride = useCallback((value: QueryModelOverride) => {
    dispatch({ type: "SET_COMPOSER_MODEL", target: accessTarget, value });
  }, [dispatch, accessTarget]);
  const rawDefaultAccessLevel = currentWorker?.raw?.defaultAccessLevel;
  const defaultAccessLevel: QueryAccessLevel = rawDefaultAccessLevel === "auto_approve" || rawDefaultAccessLevel === "full_access" ? rawDefaultAccessLevel : "ask_for_approval";
  const queryAccessLevel = readComposerQueryAccessLevel(state, accessTarget);
  const observedAccess = state.runtimeAccessLevelByRun?.[JSON.stringify([accessScope, state.chatId, activeRunId])];
  const activeSummary = state.currentChatActiveRun?.chatId === state.chatId ? state.currentChatActiveRun : null;
  const activeAccess = activeSummary && resolveRunAccessLevel({
    chatId: state.chatId, runId: activeRunId, activeRun: activeSummary, events: [],
  });
  const confirmedAccess = activeAccess ? mergeRunAccessLevel(observedAccess, activeAccess) : observedAccess;
  const accessLevel = ((isMainChatRunning || state.activeAwaiting || activeSummary) && confirmedAccess?.accessLevel) ||
    readComposerAccessLevel(state, accessTarget, defaultAccessLevel);
  const setAccessLevel = useCallback((value: QueryAccessLevel | undefined) => {
    dispatch({ type: "SET_COMPOSER_ACCESS_LEVEL", target: accessTarget, value });
  }, [dispatch, accessTarget]);
  const hostRequiredSkills = useHostRequiredSkills();
  const skillSelection = useMemo<ComposerRequiredSkill[]>(
    () => attachments.filter(item => item.type === "skill").map(item => ({
      id: String((item.references[0] as {id?: string})?.id || ""),
      label: item.name,
      selectedViaPackageId: (item.references[0] as {meta?:{selectedViaPackageId?:string}})?.meta?.selectedViaPackageId,
    })),
    [attachments],
  );
  const updateSkillReferences = useCallback((update: ComposerRequiredSkill[] | ((current: ComposerRequiredSkill[]) => ComposerRequiredSkill[])) => setContextReferences("skill",current => {
    const existing = current.map(ref => ({id:ref.id,label:ref.name,selectedViaPackageId:ref.meta?.selectedViaPackageId as string | undefined}));
    const next = typeof update === "function" ? update(existing) : update;
    return next.map(skill => ({type:"skill" as const,id:skill.id,name:skill.label,meta:skill.selectedViaPackageId ? {selectedViaPackageId:skill.selectedViaPackageId}:undefined}));
  }), [setContextReferences]);
  const forcedSkills = useMemo<ComposerRequiredSkill[]>(() => {
    if (hostRequiredSkills.agentKey !== currentAgentKey) return [];
    return hostRequiredSkills.skills.map((id) => ({ id, label: id }));
  }, [currentAgentKey, hostRequiredSkills]);
  const effectiveSkills = useMemo(() => {
    // Host references are part of the fixed Copilot contract. A closed manual
    // entry must not silently remove them; the backend validates the request.
    const identities = new Set(forcedSkills.map((skill) => skill.id.toLowerCase()));
    return [
      ...forcedSkills,
      ...(interactionConfig.attachment.skills ? skillSelection : []).filter((skill) => {
        const identity = skill.id.trim().toLowerCase();
        if (!identity || identities.has(identity)) return false;
        identities.add(identity);
        return true;
      }),
    ];
  }, [forcedSkills, skillSelection, interactionConfig.attachment.skills]);
  const effectiveManualSkills = useMemo(() => {
    if (!interactionConfig.attachment.skills) return [];
    const forcedIdentities = new Set(forcedSkills.map((skill) => skill.id.toLowerCase()));
    return skillSelection.filter((skill) => !forcedIdentities.has(skill.id.trim().toLowerCase()));
  }, [forcedSkills, skillSelection, interactionConfig.attachment.skills]);
  const skillCatalogQuery = useComposerSkillMenuQuery(currentAgentKey, {
    enabled: Boolean(currentAgentKey && effectiveSkills.length > 0),
  });
  const activeAgentSkills = skillCatalogQuery.data?.skills ?? EMPTY_AGENT_SKILLS;
  const displayedForcedSkills = useMemo(
    () =>
      forcedSkills.map((skill) => ({
        ...skill,
        label: resolveSkillDisplayName(
          activeAgentSkills,
          skill.id,
          skill.label,
        ),
      })),
    [activeAgentSkills, forcedSkills],
  );

  const invalidSelectedSkills = !agentExecutionBlocked && skillCatalogQuery.status === "success" && skillCatalogQuery.data?.agentKey === currentAgentKey
    ? effectiveManualSkills.filter(skill => !activeAgentSkills.some(available => skillIdentity(available.id) === skillIdentity(skill.id)))
    : [];
  const skillRejection = state.skillRejection?.agentKey === currentAgentKey ? state.skillRejection : null;
  const hasInvalidSelectedSkills = invalidSelectedSkills.length > 0 || !!skillRejection;
  const selectionSignature = JSON.stringify([currentAgentKey, effectiveSkills.map(skill => skill.id)]);
  const priorSelection = useRef(selectionSignature);
  const priorRejection = useRef(state.skillRejection);
  const rejectionCatalog = useRef(skillCatalogQuery.data);
  useEffect(() => {
    if (state.skillRejection && ((priorSelection.current !== selectionSignature && priorRejection.current === state.skillRejection) ||
      (priorRejection.current === state.skillRejection && skillCatalogQuery.status === "success" && skillCatalogQuery.data !== rejectionCatalog.current))) {
      dispatch({ type: "SET_SKILL_REJECTION", rejection: null });
    }
    if (priorRejection.current !== state.skillRejection) rejectionCatalog.current = skillCatalogQuery.data;
    priorSelection.current = selectionSignature;
    priorRejection.current = state.skillRejection;
  }, [selectionSignature, state.skillRejection, skillCatalogQuery.status, skillCatalogQuery.data, dispatch]);
  useEffect(() => { dispatch({ type: "TOUCH_COMPOSER" }); }, [dispatch]);

  // Both entries come from the Platform. The editing toggle always starts off;
  // while it is shown its value is sent explicitly, and while it is hidden the
  // parameter is omitted so the Platform applies the Agent's own default.
  const planningModeAvailable =
    currentWorker?.type === "agent" && interactionConfig.showPlanningMode === true;
  const editingModeAvailable =
    currentWorker?.type === "agent" && interactionConfig.showEditingMode === true;
  const editingMode = state.editingMode === true;
  // Until the Agent detail arrives nothing is known, so choices are kept.
  const interactionPending = isInteractionPending(interactionConfig);
  const currentWorkerMode = String(currentWorker?.raw?.mode || "").trim().toUpperCase();

  useEffect(() => {
    if (shouldClearPlanningMode({ pending: interactionPending, available: planningModeAvailable, planningMode: state.planningMode })) {
      dispatch({
        type: "SET_PLANNING_MODE",
        chatId: state.chatId,
        enabled: false,
        persist: false,
      });
    }
  }, [dispatch, interactionPending, planningModeAvailable, state.planningMode, state.chatId]);
  const activeRunForChat =
    state.currentChatActiveRun?.chatId === state.chatId ? state.currentChatActiveRun : null;
  const activeRunEditingMode =
    typeof activeRunForChat?.editingMode === "boolean" ? activeRunForChat.editingMode : undefined;
  const activeRunEditingKey = activeRunForChat?.runId || "";
  const adoptedEditingRunRef = useRef("");
  const adoptedEditingChatRef = useRef(state.chatId);
  useEffect(() => {
    if (adoptedEditingChatRef.current !== state.chatId) {
      adoptedEditingChatRef.current = state.chatId;
      adoptedEditingRunRef.current = "";
    }
    const result = resolveEditingModeSync({
      pending: interactionPending,
      available: editingModeAvailable,
      current: state.editingMode,
      activeRunId: activeRunEditingKey,
      activeRunEditingMode,
      adoptedRunId: adoptedEditingRunRef.current,
    });
    adoptedEditingRunRef.current = result.adoptedRunId;
    if (result.set) dispatch({ type: "SET_EDITING_MODE", enabled: result.set.enabled });
  }, [dispatch, interactionPending, editingModeAvailable, state.editingMode, state.chatId, activeRunEditingKey, activeRunEditingMode]);
  const timelineEntries = useMemo(() => {
    return state.timelineOrder
      .map((id) => state.timelineNodes.get(id))
      .filter((node): node is NonNullable<typeof node> => Boolean(node));
  }, [state.timelineNodes, state.timelineOrder]);
  const latestQueryText = useMemo(
    () => getLatestQueryText(timelineEntries),
    [timelineEntries],
  );
  const isTimelineEmpty = useMemo(() => !state.chatId, [state.chatId]);
  const isBlankConversation = isTimelineEmpty;

  useEffect(() => {
    if (!voiceEnabled && state.inputMode === "voice") {
      dispatch({ type: "SET_INPUT_MODE", mode: "text" });
    }
  }, [dispatch, state.inputMode, voiceEnabled]);

  const {
    clearActiveAwaiting,
    handleAwaitingSubmit,
    handlePatchActiveAwaiting,
    isAwaitingActive,
  } = useComposerAwaiting({
    activeAwaiting: state.activeAwaiting,
    dispatch,
    state,
    stateRef,
  });

  const completedRun = [...state.events].reverse().find(event =>
    ["run.complete", "run.cancel", "run.error"].includes(event.type) && !event.taskId &&
    (!event.chatId || event.chatId === state.chatId),
  );
  const completedRunId = String(completedRun?.runId || (!isMainChatRunning &&
    state.chats.find(chat => chat.chatId === state.chatId)?.lastRunId) || "");
  const selectedText = useSelectedTextFragments(state.chatId, sendReferences, completedRunId);
  const selectionReferencesSignature = JSON.stringify(selectedText.references);
  const previousReferencesSignature = useRef(selectionReferencesSignature);
  useEffect(() => {
    if (previousReferencesSignature.current !== selectionReferencesSignature) dispatch({ type: "TOUCH_COMPOSER" });
    previousReferencesSignature.current = selectionReferencesSignature;
  }, [selectionReferencesSignature, dispatch]);
  const selectedFragments = useMemo(() => mergeSelectedTextFragments([
    ...sendAttachmentMeta.flatMap((attachment) => {
      const fragment = selectedTextFragmentFromAttachment(attachment);
      return fragment ? [fragment] : [];
    }),
    ...selectedText.fragments,
  ], selectedText.fragments), [sendAttachmentMeta, selectedText.fragments]);
  const visibleAttachments = attachments.filter(attachment => {
    if (attachment.type === "selection") return false;
    if (attachment.type !== "skill") return true;
    const id = String((attachment.references[0] as {id?:string})?.id || "").trim().toLowerCase();
    return !forcedSkills.some(skill => skill.id.toLowerCase() === id);
  });
  const removeSelectedFragment = (referenceId: string) => {
    dispatch({ type: "TOUCH_COMPOSER" });
    selectedText.removeFragment(referenceId);
    const restored = attachments.find((attachment) => attachment.type === "selection" &&
      attachment.references.some((reference) => reference && typeof reference === "object" &&
        (reference as { id?: unknown }).id === referenceId));
    if (restored) handleRemoveAttachment(restored.id);
  };
  const updateSelectedAnnotation = (referenceId: string, annotation: string) => {
    dispatch({ type: "TOUCH_COMPOSER" });
    selectedText.updateAnnotation(referenceId, annotation);
    const references = state.restoredSteerReferencesByChatId?.[state.chatId];
    if (references) dispatch({ type: "SET_RESTORED_STEER_REFERENCES", chatId: state.chatId,
      references: references.map(reference => {
        if (!reference || typeof reference !== "object" || Array.isArray(reference)) return reference;
        const item = reference as Record<string, unknown>;
        return item.type === "selection" && item.id === referenceId
          ? { ...item, annotation: annotation.trim() ? annotation : undefined } : reference;
      }),
    });
  };
  // 批注编辑器确认后会卸载并把焦点落到 body：等这一帧提交完再把光标交还输入框。
  const focusComposerAfterAnnotation = useCallback(() => {
    window.requestAnimationFrame(() => {
      textareaRef.current?.focus({ preventScroll: true });
    });
  }, []);
  const combinedSendReferences = useMemo(
    () => mergeSelectionItems([...sendReferences, ...selectedText.references], selectedText.references),
    [selectedText.references, sendReferences],
  );
  useEffect(() => { dispatch({type:"SET_COMPOSER_REFERENCES",references:[...forcedSkills.map(skill => ({type:"skill",id:skill.id})),...combinedSendReferences]}); }, [dispatch,forcedSkills,combinedSendReferences]);
  const combinedSendAttachmentMeta = useMemo(
    () => mergeSelectionItems([
      ...sendAttachmentMeta,
      ...selectedText.attachments.map((attachment) => ({
        ...attachment,
        size: attachment.size ?? 0,
      })),
    ], selectedText.attachments.map((attachment) => ({
      ...attachment,
      size: attachment.size ?? 0,
    }))),
    [selectedText.attachments, sendAttachmentMeta],
  );
  const selectionEnabled = Boolean(currentWorker?.raw) && !isExternalEngine && !chatTransitionBlocking;
  const selectionActions = useDesktopSelectionActions({
    enabled: selectionEnabled,
    addMainFragment: selectedText.addFragment,
    model: modelOverride,
    messageApi: message,
  });
  const [selectionScope, setSelectionScope] = useState<Element | null>(null);
  useEffect(() => {
    setSelectionScope(document.querySelector(".conversation-stage"));
  }, [state.chatId, chatTransitionBlocking]);

  const {
    activeSlashIndex,
    refetchSlashSkills,
    selectSlashItem,
    setActiveSlashIndex,
    setSlashDismissed,
    showSlashPalette,
    slashCommands,
    slashItems,
    slashDismissed,
    slashPaletteRef,
    slashPopoverMaxHeight,
    slashPopoverWidth,
    slashSkillError,
    slashSkillStatus,
    slashSkills,
    filterStartIndex,
  } = useComposerSlash({
    commandOverlayOpen: isAnyOverlayOpen,
    composerPillRef,
    composerRef,
    composerStackRef,
    inputValue: literalDraft ? "" : inputValue,
    isAwaitingActive,
    isFrontendActive,
    isVoiceMode,
    canUsePlanningMode: planningModeAvailable,
    canUseEditingMode: editingModeAvailable,
    currentAgentKey: interactionConfig.attachment.skills ? currentAgentKey : "",
    addMenuOpen: false,
  });

  const { closeMention, selectMentionByIndex, updateMentionSuggestions } =
    useComposerMention({
      dispatch,
      setInputValue,
      setSlashDismissed,
      state,
      textareaRef,
    });

  const handleSelectSlashSkill = useCallback(
    (skill: AgentSkill | ResolvedSlashPackageDefinition, trimSlash = true) => {
      if (!interactionConfig.attachment.skills || chatTransitionBlocking) {
        return;
      }
      const packageChoice = "kind" in skill && skill.kind === "package" ? skill as ResolvedSlashPackageDefinition : null;
      if (packageChoice?.disabled) return;
      const identity = skillIdentity(skill.id);
      if (!packageChoice && forcedSkills.some((item) => skillIdentity(item.id) === identity)) {
        return;
      }
      updateSkillReferences((current) => {
        const lockedKeys = forcedSkills.map(item => item.id);
        if (packageChoice) return setPackageSelection(current, packageChoice.members, true, lockedKeys, packageChoice.pkg.id);
        return toggleSkillSelection(current, skill, lockedKeys);
      });
      if (trimSlash) {
        setInputValue((current) => current.slice(0, filterStartIndex - 1));
      }
      setSlashDismissed(true);
      closeMention();
      window.requestAnimationFrame(() => {
        textareaRef.current?.resizableTextArea?.textArea?.focus();
      });
    },
    [closeMention, forcedSkills, isMainChatRunning, chatTransitionBlocking, interactionConfig.attachment.skills, setSlashDismissed, filterStartIndex],
  );

  // 「+」添加菜单选择技能时没有斜杠前缀，不能截断输入框内容。
  const handleSelectMenuSkill = useCallback(
    (skill: AgentSkill) => {
      handleSelectSlashSkill(skill, false);
    },
    [handleSelectSlashSkill],
  );

  const handleSelectPackageSkills = useCallback((members: AgentSkill[], selected: boolean, packageId?: string) => {
    if (!interactionConfig.attachment.skills || chatTransitionBlocking) return;
    updateSkillReferences(current => setPackageSelection(current, members, selected, forcedSkills.map(skill => skill.id), packageId));
  }, [interactionConfig.attachment.skills, isMainChatRunning, chatTransitionBlocking, forcedSkills]);

  const toggleVoiceMode = useCallback(() => {
    if (!voiceModeAvailable || (!isVoiceMode && (isMainChatRunning || isFrontendActive))) {
      return;
    }
    if (!isVoiceMode) window.dispatchEvent(new CustomEvent("agent:voice-start"));
    dispatch({
      type: "SET_INPUT_MODE",
      mode: isVoiceMode ? "text" : "voice",
    });
  }, [
    dispatch,
    isFrontendActive,
    isVoiceMode,
    isMainChatRunning,
    voiceModeAvailable,
  ]);

  const togglePlanningMode = useCallback(() => {
    if (!planningModeAvailable) {
      if (state.planningMode) {
        dispatch({
          type: "SET_PLANNING_MODE",
          chatId: state.chatId,
          enabled: false,
          persist: false,
        });
      }
      return;
    }
    dispatch({
      type: "SET_PLANNING_MODE",
      chatId: state.chatId,
      enabled: !state.planningMode,
      persist: true,
    });
  }, [dispatch, planningModeAvailable, state.planningMode, state.chatId]);
  const handleEditingModeChange = useCallback(
    (enabled: boolean) => {
      dispatch({
        type: "SET_EDITING_MODE",
        enabled: editingModeAvailable ? enabled : undefined,
      });
    },
    [dispatch, editingModeAvailable],
  );

  const {
    speechSupported,
    speechListening,
    speechState,
    speechStatus,
    readSpeechBands,
    startSpeechInput,
    toggleSpeechInput,
    stopSpeechInput,
    cancelSpeechInput,
  } = useSpeechInput({
    enabled: dictationEnabled,
    blocked: isVoiceMode || isFrontendActive || inputDisabled,
    scope: JSON.stringify([currentAgentKey, state.chatId]),
    inputValue,
    setInputValue,
    setSlashDismissed,
    updateMentionSuggestions,
  });

  // 输入框长按说话：只负责开启/结束这一次听写，识别文本仍写回输入框。
  const holdSpeakActiveRef = useRef(false);
  const handleHoldSpeakStart = useCallback(() => {
    if (speechListening) return;
    holdSpeakActiveRef.current = true;
    startSpeechInput();
  }, [speechListening, startSpeechInput]);
  const handleHoldSpeakEnd = useCallback(() => {
    if (!holdSpeakActiveRef.current) return;
    holdSpeakActiveRef.current = false;
    stopSpeechInput();
  }, [stopSpeechInput]);
  // 占位提示只反映当前是否具备长按说话能力；切换对话时的临时输入禁用由输入框单独拦截交互。
  const holdToSpeak =
    dictationEnabled && speechSupported && !isVoiceMode && !isFrontendActive;

  function resolveHasCompactUsage(events: typeof state.events): boolean {
    for (let i = events.length - 1; i >= 0; i -= 1) {
      const event = events[i] as Record<string, unknown>;
      if (event.type !== "compact.complete") continue;
      return Boolean(event.compactionUsage);
    }
    return false;
  }

  const currentChatDetail = state.chats.find(chat => chat.chatId === state.chatId)?.display?.effectiveDetail;
  const slashAvailability = useMemo(
    () => ({
      streaming: isMainChatRunning,
      chatDetail: currentChatDetail,
      hasLatestQuery: Boolean(latestQueryText),
      isFrontendActive,
      canUsePlanningMode: planningModeAvailable,
      canUseEditingMode: editingModeAvailable,
      canUseVoiceMode: Boolean(voiceModeAvailable),
      hasActiveChat: Boolean(String(state.chatId || "").trim()),
      hasCurrentWorker: Boolean(currentWorker),
      commandOverlayOpen: isAnyOverlayOpen,
      canShowUsage:
        Boolean(state.usageSnapshot) ||
        isMainChatRunning ||
        resolveHasCompactUsage(state.events),
      canCompactActiveRun: supportsActiveRunContextCompact(currentWorker),
      compactPending:
        state.commandStatusOverlay.visible &&
        state.commandStatusOverlay.commandType === "compact" &&
        state.commandStatusOverlay.phase === "pending",
    }),
    [
      currentWorker,
      currentChatDetail,
      isFrontendActive,
      latestQueryText,
      state.chatId,
      isMainChatRunning,
      state.usageSnapshot,
      state.events,
      state.commandStatusOverlay,
      isAnyOverlayOpen,
      voiceModeAvailable,
      planningModeAvailable,
      editingModeAvailable,
    ],
  );

  // 提取当前会话 timeline 中的主查询用户消息（排除 steer 等变体），
  // 作为输入历史的“后备来源”：输入历史翻完后继续翻阅这些历史用户消息。
  const timelineUserMessages = useMemo(() => {
    const list: string[] = [];
    for (const id of state.timelineOrder) {
      const node = state.timelineNodes.get(id);
      if (!node || node.kind !== "message" || node.role !== "user" || node.taskId) {
        continue;
      }
      if (node.messageVariant === "steer") {
        continue;
      }
      const text = node.text?.trim();
      if (text) list.push(text);
    }
    return list;
  }, [state.timelineOrder, state.timelineNodes]);

  const inputHistoryFallback = useMemo(() => {
    const map = new Map<string, readonly string[]>();
    const key = String(state.chatId || "").trim();
    if (key) map.set(key, timelineUserMessages);
    return map;
  }, [state.chatId, timelineUserMessages]);

  const inputHistory = useInputHistory(inputHistoryFallback);

  const handleHistoryPrevious = useCallback(() => {
    const next = inputHistory.navigatePrevious(state.chatId, inputValue);
    if (next === null) return;
    setInputValue(next);
  }, [inputHistory, state.chatId, inputValue]);

  const handleHistoryNext = useCallback(() => {
    const next = inputHistory.navigateNext(state.chatId);
    if (next === null) return;
    setInputValue(next);
  }, [inputHistory, state.chatId]);

  const recordSentMessage = useCallback(
    (message: string) => {
      inputHistory.record(state.chatId, message);
    },
    [inputHistory, state.chatId],
  );

  const {
    applyComposerDraft,
    executeSlashCommand,
    handleCancelSteer,
    handleSend: handleSendImmediately,
    handleSteer,
    handleSubmitQueuedSteer,
    interruptCurrentRun,
  } = useComposerSend({
    prepareSend: isExternalEngine ? engineSession.verifyBeforeSend : undefined,
    attachmentChatId: isExternalEngine ? engineSession.pendingChatId : attachmentChatId,
    accessLevel: interactionConfig.accessLevel ? queryAccessLevel : "default",
    backgroundCommandText: {
      compactPending: t("composer.background.compact.pending"),
      compactError: t("composer.background.compact.error"),
      compactWaiting: t("composer.background.compact.waiting"),
      compactCompacting: t("composer.background.compact.compacting"),
      compactToolsCompacting: t("composer.background.compact.toolsCompacting"),
      compactSummaryCompacting: t("composer.background.compact.summaryCompacting"),
    },
    clearComposerAttachments,
    closeMention,
    controlParams,
    dispatch,
    executeSlashCommandInput: {
      closeMention,
      latestQueryText,
      setInputValue,
      setSlashDismissed,
      slashAvailability,
      state: {
        rightSidebarOpen: state.rightSidebarOpen,
        planningMode: state.planningMode,
        editingMode,
        chatId: state.chatId,
        runId: state.runId,
        usagePopoverOpen: state.usagePopoverOpen,
      },
      toggleVoiceMode,
    },
    hasUploadingAttachments,
    hasFailedAttachments,
    inputValue,
    isAwaitingActive,
    isVoiceMode,
    mainChatRunning: isMainChatRunning,
    editingModeAvailable,
    modelOverride: interactionConfig.model ? modelOverride : {},
    skillReferenceAgentKey: effectiveSkills.length > 0 ? currentAgentKey : "",
    selectSlashItem,
    onSelectSlashSkill: handleSelectSlashSkill,
    sendAttachmentMeta: combinedSendAttachmentMeta,
    sendReferences: [...displayedForcedSkills.map(skill => ({type:"skill",id:skill.id,name:skill.label})),...combinedSendReferences],
    setInputValue,
    setSlashDismissed,
    showSlashPalette,
    speechListening,
    state,
    stateRef,
    querySessionsRef,
    activeQuerySessionRequestIdRef,
    stopSpeechInput: cancelSpeechInput,
    textareaRef,
    updateMentionSuggestions,
    onRecordMessage: recordSentMessage,
  });

  const submitDraft = useCallback((directSteer: boolean) => {
    if (directSteer && resolveMainChatRuntime(stateRef, activeQuerySessionRequestIdRef, querySessionsRef).running) {
      handleSubmitQueuedSteer();
      return;
    }
    handleSendImmediately();
  }, [activeQuerySessionRequestIdRef, handleSendImmediately, handleSubmitQueuedSteer, querySessionsRef, stateRef]);

  const externalSendBlocked = isExternalEngine && (
    isMainChatRunning || !engineSession.canSend || !engineId || !inputValue.trim() ||
    hasStagedAttachments || nativeShare.pending || combinedSendReferences.length > 0 || displayedForcedSkills.length > 0
  );
  const handleSend = useCallback((directSteer = false) => {
    if (chatTransitionBlocking || nativeShare.busy || nativeShare.blocked || externalSendBlocked) return;
    if (hasInvalidSelectedSkills) { void message.error(t("packageComposer.invalidSelection")); return; }
    if (!hasStagedAttachments && !nativeShare.pending) {
      submitDraft(directSteer);
      return;
    }
    if (deferredSendRequestedRef.current) return;
    deferredDirectSteerRef.current = directSteer;
    deferredSendRequestedRef.current = true;
    setDeferredSendReady(false);
    void (async () => {
      const uploaded = !hasStagedAttachments || await uploadStagedAttachments();
      // Confirm native import only after Platform has persisted every file.
      // Until then the share URL and source remain available for refresh/retry.
      const confirmed = uploaded && await nativeShare.complete();
      if (confirmed) setDeferredSendReady(true);
      else deferredSendRequestedRef.current = false;
    })();
  }, [chatTransitionBlocking, submitDraft, hasStagedAttachments, uploadStagedAttachments, hasInvalidSelectedSkills,
      message, t, nativeShare, externalSendBlocked]);

  useEffect(() => {
    if (
      !deferredSendRequestedRef.current ||
      !deferredSendReady ||
      hasStagedAttachments ||
      hasUploadingAttachments
    ) return;
    deferredSendRequestedRef.current = false;
    setDeferredSendReady(false);
    if (chatTransitionBlocking || hasInvalidSelectedSkills) return;
    submitDraft(deferredDirectSteerRef.current);
  }, [chatTransitionBlocking, submitDraft, hasStagedAttachments, hasUploadingAttachments, hasInvalidSelectedSkills, deferredSendReady]);

  const handleSelectSlashItem = useCallback(
    (item: SlashPaletteItem) => {
      if (item.kind === "command") {
        void executeSlashCommand(item.id);
        return;
      }
      handleSelectSlashSkill(item);
    },
    [executeSlashCommand, handleSelectSlashSkill],
  );

  const isCurrentChatActiveRun =
    Boolean(state.currentChatActiveRun?.runId) &&
    state.currentChatActiveRun?.chatId === state.chatId;

  const { change: handleAccessLevelChange, pending: accessPending } = useRuntimeAccessLevel({
    scope: accessScope,
    chatId: state.chatId,
    accessLevel,
    activeRunId,
    activeRunOwner,
    isRunActive:
      isMainChatRunning || isAwaitingActive || isCurrentChatActiveRun,
    setAccessLevel,
    onConfirmed: (snapshot, committed = true) => dispatch({
      type: "SYNC_COMPOSER_ACCESS_LEVEL",
      scope: accessScope,
      chatId: state.chatId,
      snapshot,
      mode: committed ? "commit" : "active",
    }),
    messageApi: message,
    t,
  });

  const {
    currentAgentWonders,
    reshuffleWonders,
    sampledIntroduction,
    sampledWonders,
  } = useComposerWonders({
    currentAgent: state.currentAgent,
    currentAgentKey,
    isBlankConversation,
    showWonders,
  });

  const hasPendingSteers =
    (state.pendingSteers[String(state.chatId || "")] || []).length > 0;
  const shouldShowSteerBar =
    !isFrontendActive && !isAwaitingActive && hasPendingSteers;
  const showSpeechHint =
    dictationEnabled &&
    !isVoiceMode &&
    speechSupported &&
    (speechState === "error" || speechState === "fallback");
  // 运行中的发送按钮（引导当前 Run）只在输入区确实有可引导文本或有效引用时出现。
  const hasSteerableContent = hasSendableContent(inputValue, combinedSendReferences, true);
  const sendDisabled =
    externalSendBlocked ||
    nativeShare.busy || nativeShare.blocked ||
    hasInvalidSelectedSkills ||
    chatTransitionBlocking ||
    (includesUrlReference && Boolean(state.chatId || isMainChatRunning || !inputValue.trim())) ||
    // Only a BOT Chat accepts a new message while a question or tool waits.
    (!usesMailboxSend(currentWorker?.type === "agent" ? currentWorker.raw?.mode : undefined) && (isFrontendActive || isAwaitingActive)) ||
    hasUploadingAttachments ||
    hasFailedAttachments ||
    !(isMainChatRunning ? hasSteerableContent : hasSendableQuery(inputValue, combinedSendReferences, hasQueryHistory(state), canContinueChat(state)));

  const handleKeyDown = useComposerKeyboard({
    // Desktop stages the draft, while the mobile hardware shortcut submits it immediately.
    onSubmitQueuedSteer: !isExternalEngine && isMainChatRunning && !isFrontendActive && !chatTransitionBlocking
      ? () => handleSend(touchComposer)
      : undefined,
    closeMention,
    dispatch,
    onSelectSlashItem: handleSelectSlashItem,
    handleSend: () => handleSend(true),
    onTogglePlanningMode: togglePlanningMode,
    canUsePlanningMode: planningModeAvailable,
    isComposingRef,
    isVoiceMode,
    mentionActiveIndex: state.mentionActiveIndex,
    mentionOpen: !literalDraft && state.mentionOpen,
    mentionSuggestionsLength: state.mentionSuggestions.length,
    selectMentionByIndex,
    selectSlashItem,
    setActiveSlashIndex,
    setSlashDismissed,
    showSlashPalette,
    slashItemsLength: slashItems.length,
    onHistoryPrevious: handleHistoryPrevious,
    onHistoryNext: handleHistoryNext,
    submitOnEnter: !touchComposer,
  });

  useComposerLifecycle({
    applyComposerDraft,
    chatId: state.chatId,
    closeMention,
    isFrontendActive,
    isVoiceMode,
    setInputValue,
    stageReviewAttachment,
    setSlashDismissed,
    stopSpeechInput: cancelSpeechInput,
    textareaRef,
  });

  const canTakePhoto = fileDropAllowed && !isMainChatRunning &&
    typeof navigator !== "undefined" && typeof navigator.mediaDevices?.getUserMedia === "function";
  const cameraScope = JSON.stringify([currentAgentKey, state.chatId, attachmentResetVersion]);
  const [openCameraScope, setOpenCameraScope] = useState<string | null>(null);
  const closeCamera = useCallback(() => setOpenCameraScope(null), []);
  useEffect(() => {
    if (!canTakePhoto || openCameraScope !== cameraScope) closeCamera();
  }, [canTakePhoto, cameraScope, closeCamera, openCameraScope]);

  const composerContextValue = useMemo<ComposerContextValue>(
    () => ({
      inputValue,
      setInputValue,
      activeSlashIndex,
      setActiveSlashIndex,
      slashDismissed,
      setSlashDismissed,
      captureDesktopScreenshot,
      openFilePicker,
      handleSend,
      interruptCurrentRun,
      executeSlashCommand: async (commandId) => {
        await executeSlashCommand(commandId);
      },
      toggleSpeechInput,
      applyComposerDraft,
    }),
    [
      activeSlashIndex,
      applyComposerDraft,
      captureDesktopScreenshot,
      executeSlashCommand,
      handleSend,
      inputValue,
      interruptCurrentRun,
      openFilePicker,
      setActiveSlashIndex,
      setSlashDismissed,
      slashDismissed,
      toggleSpeechInput,
    ],
  );

  const withSelectionSurfaces = (content: React.ReactNode) => (
    <>
      <SelectionAnnotations fragments={selectedFragments} onAnnotationChange={updateSelectedAnnotation} onRemove={removeSelectedFragment} onCommit={focusComposerAfterAnnotation} />
      <BrowserSelectionToolbar
        enabled={!isDesktopAppMode() && selectionEnabled}
        scopeElement={selectionScope}
        onAction={selectionActions.handleAction}
      />
      {!isDesktopAppMode() ? (
        <BrowserSelectionPanels />
      ) : null}
      {content}
    </>
  );

  if (!chatTransitionBlocking && isAwaitingActive && state.activeAwaiting) {
    if (state.activeAwaiting.mode === "form") {
      return withSelectionSurfaces(
        <AwaitingShell>
          <AwaitingHtmlContainer
            data={state.activeAwaiting}
            onPatch={handlePatchActiveAwaiting}
            onSubmit={handleAwaitingSubmit}
            onClose={clearActiveAwaiting}
            onResolved={clearActiveAwaiting}
          />
        </AwaitingShell>
      );
    }
    if (state.activeAwaiting.mode === "approval") {
      return withSelectionSurfaces(
        <AwaitingShell>
          <Buildin.ApprovalDialog
            data={state.activeAwaiting}
            onSubmit={handleAwaitingSubmit}
            onResolved={clearActiveAwaiting}
          />
        </AwaitingShell>
      );
    }
    if (state.activeAwaiting.mode === "plan") {
      return withSelectionSurfaces(
        <AwaitingShell>
          <Buildin.PlanDialog
            data={state.activeAwaiting}
            onSubmit={handleAwaitingSubmit}
            onResolved={clearActiveAwaiting}
          />
        </AwaitingShell>
      );
    }
    if (state.activeAwaiting.mode === "question") {
      return withSelectionSurfaces(
        <AwaitingShell>
          <Buildin.QuestionDialog
            data={state.activeAwaiting}
            onSubmit={handleAwaitingSubmit}
            onResolved={clearActiveAwaiting}
          />
        </AwaitingShell>
      );
    }
    return withSelectionSurfaces(null);
  }

  return withSelectionSurfaces(
    <ComposerProvider value={composerContextValue}>
      {canTakePhoto && openCameraScope === cameraScope && (
        <ComposerCamera
          mobile={touchComposer || (navigator.maxTouchPoints > 0 && window.matchMedia?.("(pointer: coarse)").matches)}
          onClose={closeCamera}
          onAddPhoto={(file) => stageFiles([file])}
        />
      )}
      <div
        ref={composerRef}
        className={`${COMPOSER_AREA_CLASS} ${isFrontendActive ? COMPOSER_AREA_FRONTEND_CLASS : ""}`}
      >
        <input
          ref={fileInputRef}
          className="composer-file-input"
          type="file"
          multiple
          tabIndex={-1}
          hidden
          onChange={handleFileSelection}
        />
        {!literalDraft && state.mentionOpen && <MentionSuggest />}
        {shouldShowSteerBar && (
          <SteerBar
            pendingSteers={
              state.pendingSteers[String(state.chatId || "")] || []
            }
            mainChatRunning={isMainChatRunning}
            onSubmit={(steerId) => void handleSteer(steerId)}
            onCancel={handleCancelSteer}
          />
        )}
        <div
          className={`${COMPOSER_LAYOUT_CLASS} ${isFrontendActive ? COMPOSER_AREA_FRONTEND_CLASS : ""}`}
        >
          <ComposerPopover
            getPopupContainer={() => document.body}
            width={slashPopoverWidth}
            panels={[
              {
                open: showSlashPalette,
                content: (
                  <SlashPaletteContent
                    slashPaletteRef={slashPaletteRef}
                    maxHeight={slashPopoverMaxHeight}
                    slashCommands={slashCommands}
                    slashSkills={slashSkills}
                    slashSkillStatus={slashSkillStatus}
                    slashSkillError={slashSkillError}
                    activeSlashIndex={activeSlashIndex}
                    slashAvailability={slashAvailability}
                    skillsDisabled={referenceSelectionDisabled}
                    onSelectCommand={(commandId) =>
                      void executeSlashCommand(commandId)
                    }
                    onSelectSkill={handleSelectSlashSkill}
                    onRetrySkills={() => {
                      void refetchSlashSkills().catch(() => undefined);
                    }}
                  />
                ),
              },
            ]}
          >
            <div ref={composerStackRef} className={COMPOSER_STACK_CLASS}>
              {enableNewChatContext && isBlankConversation && !conversationBlocking && !isFrontendActive && (
                <ComposerContextBar
                  agents={state.agents}
                  currentAgent={state.currentAgent}
                  workerRows={state.workerRows}
                  currentAgentKey={currentAgentKey}
                  currentWorkerName={currentWorker?.displayName}
                  isCoder={currentWorkerMode === "CODER"}
                  isKbase={currentWorkerMode === "KBASE"}
                  disabled={chatTransitionBlocking || isVoiceMode}
                  onSelectAgent={(agentKey) => {
                    window.dispatchEvent(new CustomEvent("agent:start-new-conversation", {
                      detail: {
                        agentKey,
                        preserveWorkerContext: true,
                        focusComposerOnComplete: true,
                      },
                    }));
                  }}
                />
              )}
              <div
                ref={composerPillRef}
                className={`${COMPOSER_PILL_CLASS} ${isFrontendActive ? COMPOSER_PILL_FRONTEND_CLASS : ""} ${isVoiceMode ? COMPOSER_PILL_VOICE_CLASS : ""}`}
                data-file-drag-active={fileDropHighlight ? "true" : undefined}
                {...fileDrop.handlers}
              >
                {season && !isVoiceMode && !isFrontendActive && !conversationBlocking && !fileDropHighlight && (
                  <ComposerSeason season={season} dark={state.themeMode === "dark"} length={inputValue.length} newChat={isBlankConversation} />
                )}
                {!fileDropSurfaceHost && fileDropHint}
                <FailedSubmissions agentKey={currentAgentKey} chatId={state.chatId} drafts={state.failedSubmissions || []}
                  restore={requestId => dispatch({ type: "RESTORE_FAILED_SUBMISSION", requestId })}
                  discard={requestId => dispatch({ type: "DISCARD_FAILED_SUBMISSION", requestId })} />
                {nativeShare.busy ? <div role="status" aria-live="polite" className="tw:px-2 tw:text-xs tw:text-ink-muted">
                  {t("nativeShare.receiving")}
                </div> : null}
                {nativeShare.error ? <div role="alert" className="tw:px-2 tw:text-xs tw:text-ink-muted">
                  {t("nativeShare.failed")}
                  <UiButton variant="ghost" size="sm" onClick={nativeShare.retry}>{t("nativeShare.retry")}</UiButton>
                </div> : null}
                <SelectedTextFragmentsPill onLocate={locateSelectedTextReference}
                  fragments={selectedFragments}
                  variant="annotations"
                  onRemove={removeSelectedFragment}
                />
                {hasInvalidSelectedSkills && <div role="alert">
                  {skillRejection?.message || t("packageComposer.invalidSelection")} {skillRejection?.skillId || ""} {invalidSelectedSkills.map(skill => skill.label).join("、")}
                  <AgentConfigurationLink agentKey={currentAgentKey} />
                  <UiButton variant="ghost" size="sm" onClick={() => void skillCatalogQuery.refreshPins().then(response => { if (response) dispatch({ type: "SET_SKILL_REJECTION", rejection: null }); })}>{t("composer.skills.recheck")}</UiButton>
                  <UiButton variant="ghost" size="sm" onClick={() => {
                    const ids = new Set(invalidSelectedSkills.map(skill => skillIdentity(skill.id)));
                    updateSkillReferences(current => current.filter(skill => !ids.has(skillIdentity(skill.id))));
                  }}>{t("packageComposer.removeUnavailable")}</UiButton>
                </div>}

                <ComposerInput
                  isVoiceMode={isVoiceMode}
                  isFrontendActive={isFrontendActive}
                  disabled={inputDisabled}
                  isTimelineEmpty={isTimelineEmpty}
                  inputValue={inputValue}
                  draftScopeKey={state.chatId}
                  renderAttachments={(pastedTexts, pastedTextCount) => (
                    <ComposerAttachments
                      attachments={[...displayedForcedSkills.map(skill => ({id:`forced:${skill.id}`,name:skill.label,type:"skill",size:0,status:"ready" as const,error:"",references:[{type:"skill",id:skill.id}]})),...visibleAttachments]}
                      attachmentChatId={state.chatId || attachmentChatId}
                      skills={activeAgentSkills}
                      useUnifiedComposerAttachmentRow={visibleAttachments.length > 1 && pastedTextCount === 0}
                      onRemoveAttachment={id => { if (!id.startsWith("forced:")) handleRemoveAttachment(id); }}
                    >
                      {pastedTexts}
                    </ComposerAttachments>
                  )}
                  placeholder={sampledIntroduction}
                  currentWorkerName={
                    state.voiceChat.currentAgentName ||
                    currentWorker?.displayName ||
                    ""
                  }
                  voiceStatus={state.voiceChat.status}
                  voiceError={state.voiceChat.error}
                  partialUserText={state.voiceChat.partialUserText}
                  partialAssistantText={state.voiceChat.partialAssistantText}
                  emptyInputMinRows={emptyInputMinRows}
                  inputMaxRows={inputMaxRows}
                  onInputChange={(next) => {
                    inputHistory.reset(state.chatId);
                    dispatch({ type: "SET_COMPOSER_DRAFT", draft: next });
                    setInputValue(next);
                    setSlashDismissed(false);
                    if (
                      literalDraft ||
                      slashItems.length > 0 ||
                      next.startsWith("/") ||
                      next.startsWith("#")
                    ) {
                      closeMention();
                    }
                    if (!literalDraft && !next.startsWith("/") && !next.startsWith("#")) {
                      updateMentionSuggestions(next);
                    }
                  }}
                  onKeyDown={handleKeyDown}
                  onPaste={handleFilePaste}
                  onCompositionStart={() => {
                    isComposingRef.current = true;
                  }}
                  onCompositionEnd={() => {
                    isComposingRef.current = false;
                  }}
                  textareaRef={textareaRef}
                  holdToSpeak={holdToSpeak}
                  onHoldSpeakStart={handleHoldSpeakStart}
                  onHoldSpeakEnd={handleHoldSpeakEnd}
                />
                <ComposerActions
                  renderSettings={isExternalEngine ? (compact, disabled) => (
                    <EngineSessionControls
                      session={engineSession}
                      engineId={engineId}
                      running={isMainChatRunning}
                      themeMode={state.themeMode}
                      compact={compact}
                      disabled={disabled}
                    />
                  ) : undefined}
                  interactionConfig={interactionConfig}
                  accessLevel={accessLevel}
                  defaultAccessLevel={defaultAccessLevel}
                  accessPending={accessPending}
                  accessDisabled={(isMainChatRunning || isAwaitingActive || isCurrentChatActiveRun) && (!activeRunId || !activeRunOwner || !state.chatId)}
                  isFrontendActive={isFrontendActive}
                  isVoiceMode={isVoiceMode}
                  isStreaming={isMainChatRunning}
                  interactionDisabled={chatTransitionBlocking}
                  interruptDisabled={conversationBlocking || isFrontendActive}
                  statusNotice={agentExecutionBlocked ? (
                    <span role="status" className="tw:flex tw:items-center tw:gap-2 tw:text-xs tw:text-text-sub">
                      {agentAvailability.status === "unavailable" ? (
                        <AgentConfigurationLink key={currentAgentKey} agentKey={currentAgentKey} />
                      ) : <span>{t(`composer.agent.${agentAvailability.status}`)}</span>}
                      {agentAvailability.status !== "checking" && agentAvailability.status !== "unavailable" && (
                        <UiButton variant="ghost" size="sm" onClick={agentAvailability.retry}>
                          {t("agentRoute.error.retry")}
                        </UiButton>
                      )}
                    </span>
                  ) : undefined}
                  canCaptureDesktopScreenshot={canCaptureDesktopScreenshot}
                  isCapturingDesktopScreenshot={isCapturingDesktopScreenshot}
                  modelOverride={modelOverride}
                  planningMode={state.planningMode}
                  canUsePlanningMode={planningModeAvailable}
                  editingMode={editingMode}
                  canUseEditingMode={editingModeAvailable}
                  currentChatId={state.chatId}
                  dictationEnabled={dictationEnabled}
                  hasUploadingAttachments={hasUploadingAttachments}
                  speechListening={speechListening}
                  speechSupported={speechSupported}
                  speechState={speechState}
                  readSpeechBands={readSpeechBands}
                  sendDisabled={sendDisabled}
                  onAccessLevelChange={handleAccessLevelChange}
                  onControlParamsChange={setControlParams}
                  onModelOverrideChange={setModelOverride}
                  onTogglePlanningMode={togglePlanningMode}
                  onEditingModeChange={handleEditingModeChange}
                  onAddReference={addContextReference}
                  onOpenCamera={canTakePhoto ? () => setOpenCameraScope(cameraScope) : undefined}
                  currentAgentKey={currentAgentKey}
                  isMainChatRunning={isMainChatRunning}
                  referenceSelectionDisabled={referenceSelectionDisabled}
                  kbaseCatalog={kbaseMenuAvailable ? kbaseCatalog : undefined} selectedKbases={kbaseSelection} onSelectKbases={updateKbaseReferences}
                  selectedSkillIds={effectiveSkills.map((skill) => skill.id)}
                  onSelectSkill={handleSelectMenuSkill}
                  onSelectSkills={handleSelectPackageSkills}
                  lockedSkillIds={forcedSkills.map(skill => skill.id)}
                />
                {showSpeechHint && (
                  <div className={VOICE_HINT_CLASS}>{speechStatus}</div>
                )}
              </div>
              {showWonders &&
                isBlankConversation &&
                sampledWonders.length > 0 && (
                  <ComposerWonders
                    sampledWonders={sampledWonders}
                    allWonders={currentAgentWonders}
                    onReshuffle={reshuffleWonders}
                  />
                )}
            </div>
          </ComposerPopover>
        </div>
      </div>
      {fileDropSurfaceHost && fileDropHint && createPortal(fileDropHint, fileDropSurfaceHost)}
    </ComposerProvider>
  );
};
