import type { ACPProject, EngineDirectoryEntry } from "@/shared/data/api/dto/agentEngine";
import { defaultAgentIconName } from "@/shared/icons/agentAppearance";
import { selectedCreationDefinition } from "@/shared/creation/creation-profile";
import type {
  AgentCreationGroupOption,
  AgentCreationOptionsResponse,
  AgentCreationTypeKey,
  AgentCreationTypeOption,
  CreateAgentRequest,
} from "@/shared/data";

/**
 * The New Project dialog follows the same selection rules as Desktop for
 * options returned by Agent Platform.
 */

export type ProjectCreationSelection = {
  typeKey: AgentCreationTypeKey;
  groups: string[];
  /** True once the user changed the groups by hand. */
  groupsTouched: boolean;
  /** Model picked by hand; empty means "use the type's default". */
  modelKey: string;
  engineId: string;
};

export type ProjectCreationProblem =
  "typeUnavailable" | "directoryRequired" | "modelRequired" | "engineRequired" | "engineUnavailable";

export function findProjectCreationType(
  options: AgentCreationOptionsResponse,
  typeKey: string,
): AgentCreationTypeOption | undefined {
  return options.types.find((item) => item.key === typeKey);
}

export function selectableProjectCreationGroups(
  options: AgentCreationOptionsResponse,
  typeKey: string,
): AgentCreationGroupOption[] {
  const type = findProjectCreationType(options, typeKey);
  if (!type?.supportsGroups) return [];
  return options.groups.filter((group) => group.available);
}

function defaultGroups(options: AgentCreationOptionsResponse, typeKey: string): string[] {
  const type = findProjectCreationType(options, typeKey);
  if (!type?.supportsGroups) return [];
  const selectable = new Set(selectableProjectCreationGroups(options, typeKey).map((group) => group.key));
  return type.defaultGroups.filter((key) => selectable.has(key));
}

export function initialProjectCreationSelection(options: AgentCreationOptionsResponse): ProjectCreationSelection {
  const type = options.types.find((item) => item.available) ?? options.types[0];
  const typeKey = (type?.key ?? "general") as AgentCreationTypeKey;
  return {
    typeKey,
    groups: defaultGroups(options, typeKey),
    groupsTouched: false,
    modelKey: "",
    engineId: projectEngines(type).find(isProjectEngineAvailable)?.engineId ?? "",
  };
}

/**
 * Switching type applies the new type's default groups until the user has
 * edited the groups; after that the user's choice is kept, minus anything the
 * new type cannot use.
 */
export function changeProjectCreationType(
  options: AgentCreationOptionsResponse,
  selection: ProjectCreationSelection,
  typeKey: AgentCreationTypeKey,
): ProjectCreationSelection {
  const type = findProjectCreationType(options, typeKey);
  const selectable = new Set(selectableProjectCreationGroups(options, typeKey).map((group) => group.key));
  const groups = selection.groupsTouched
    ? selection.groups.filter((key) => selectable.has(key))
    : defaultGroups(options, typeKey);
  return {
    ...selection,
    typeKey,
    groups,
    engineId: selection.engineId || projectEngines(type).find(isProjectEngineAvailable)?.engineId || "",
  };
}

export function setProjectCreationGroups(
  options: AgentCreationOptionsResponse,
  selection: ProjectCreationSelection,
  groupKeys: string[],
): ProjectCreationSelection {
  const selectable = new Set(selectableProjectCreationGroups(options, selection.typeKey).map((group) => group.key));
  // Keep the configured display order regardless of click order.
  const groups = options.groups
    .map((group) => group.key)
    .filter((key) => selectable.has(key) && groupKeys.includes(key));
  return { ...selection, groups, groupsTouched: true };
}

/**
 * The model that will be used: the hand-picked one, else the type default when
 * Agent Platform reports it as available, else the first model in the list.
 */
export function resolveProjectCreationModel(
  options: AgentCreationOptionsResponse,
  selection: ProjectCreationSelection,
): string {
  const type = findProjectCreationType(options, selection.typeKey);
  if (!type?.modelRequired) return "";
  if (selection.modelKey && options.models.some((model) => model.key === selection.modelKey)) {
    return selection.modelKey;
  }
  if (type.defaultModelAvailable && type.defaultModelKey) return type.defaultModelKey;
  return options.models[0]?.key ?? "";
}

export function projectCreationProblem(
  options: AgentCreationOptionsResponse,
  selection: ProjectCreationSelection,
  workspaceDir: string,
): ProjectCreationProblem | null {
  const type = findProjectCreationType(options, selection.typeKey);
  if (!type || !type.available) return "typeUnavailable";
  if (!workspaceDir.trim()) return "directoryRequired";
  if (type.key === "acp" && !selection.engineId) return "engineRequired";
  if (
    type.key === "acp" &&
    !projectEngines(type).some(
      (engine) => engine.engineId === selection.engineId && isProjectEngineAvailable(engine),
    )
  )
    return "engineUnavailable";
  if (type.modelRequired && !resolveProjectCreationModel(options, selection)) {
    return "modelRequired";
  }
  return null;
}

export function buildProjectCreateRequest(
  options: AgentCreationOptionsResponse,
  selection: ProjectCreationSelection,
  workspaceDir: string,
  name = "",
): CreateAgentRequest {
  const type = findProjectCreationType(options, selection.typeKey);
  const workspaceRoot = workspaceDir.trim();
  const trimmedName = name.trim();
  if (selection.typeKey === "acp") {
    // The plugin manages its model and capabilities after session preparation.
    const definition: ACPProject & { name?: string } = {
      ...(trimmedName ? { name: trimmedName } : {}),
      engine: "acp",
      runtimeConfig: { workspaceRoot, engineId: selection.engineId },
    };
    return { isProject: true, definition };
  }
  const definition: Record<string, unknown> = {};
  if (trimmedName) definition.name = trimmedName;
  Object.assign(definition, selectedCreationDefinition(options, selection.typeKey, selection.groups));
  definition.mode = type?.mode ?? selection.typeKey.toUpperCase();
  definition.icon ??= { name: defaultAgentIconName(String(definition.mode)) };
  definition.runtimeConfig = { workspaceRoot };
  // Only a model that differs from the type default is sent; otherwise Agent
  // Platform applies its own configured default.
  const modelKey = resolveProjectCreationModel(options, selection);
  if (modelKey && modelKey !== type?.defaultModelKey) {
    definition.modelConfig = { modelKey };
  }
  return {
    isProject: true,
    definition,
  };
}

export function projectEngines(type?: AgentCreationTypeOption): EngineDirectoryEntry[] {
  const directory = type?.engineDirectory;
  return type?.available === true && directory?.ready === true && Array.isArray(directory.engines)
    ? directory.engines
    : [];
}

// A freshly installed plugin has not probed its CLI yet. Platform verifies it on first use.
export function isProjectEngineAvailable(engine: EngineDirectoryEntry): boolean {
  return (
    engine.enabled === true &&
    engine.syncState === "applied" &&
    (engine.dependencyState === "ready" || engine.dependencyState === "unknown")
  );
}

/** Directory states are observations from Platform; unknown authentication is not a failure. */
export function projectEngineStatus(engine: EngineDirectoryEntry) {
  if (engine.enabled !== true) return "disabled";
  if (engine.syncState !== "applied") return "syncPending";
  if (engine.dependencyState === "missing") return "dependencyMissing";
  if (engine.dependencyState !== "ready") return "dependencyUnknown";
  if (engine.runtimeState === "failed" || engine.authState === "error") return "runtimeError";
  if (engine.authState === "required") return "authRequired";
  if (engine.authState === "authenticating") return "authPending";
  return engine.authState === "authenticated" ? "ready" : "authUnknown";
}
