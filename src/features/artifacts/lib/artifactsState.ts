export interface ResourceFile {
  mimeType: string;
  name: string;
  sha256: string;
  sizeBytes: number;
  type: "file";
  url: string;
  storageType?: "chat" | "pan";
}

export interface ArtifactFile extends ResourceFile {
  artifactId?: string;
}

export interface PublishedArtifact {
  artifactId: string;
  artifact: ResourceFile;
  timestamp: number;
  /** 标记为从 `/api/chat` 详情载荷恢复的产物，区别于实时运行事件产物。 */
  source?: "chat";
}

export interface ArtifactsState {
  artifacts: PublishedArtifact[];
}

export type ArtifactsAction =
  | { type: "UPSERT_ARTIFACT"; artifact: PublishedArtifact };

export function createInitialArtifactsState(): ArtifactsState {
  return { artifacts: [] };
}

export function reduceArtifactsState<S extends ArtifactsState>(state: S, action: ArtifactsAction): S;
export function reduceArtifactsState<S extends ArtifactsState>(state: S, action: { type: string }): S | null;
export function reduceArtifactsState<S extends ArtifactsState>(state: S, input: { type: string }): S | null {
  const action = input as ArtifactsAction;
  switch (action.type) {
    case "UPSERT_ARTIFACT":
      return { ...state, artifacts: upsertArtifact(state.artifacts, action.artifact) };
    default: return null;
  }
}

export function upsertArtifact(
  artifacts: PublishedArtifact[],
  artifact: PublishedArtifact,
): PublishedArtifact[] {
  const index = artifacts.findIndex(
    (item) => item.artifactId === artifact.artifactId,
  );
  if (index < 0) {
    return [...artifacts, artifact];
  }
  // Attach may redeliver a publication already restored from the Chat manifest.
  const previous = artifacts[index];
  if (previous.source === "chat" && previous.artifact.url === artifact.artifact.url &&
    previous.artifact.sha256 === artifact.artifact.sha256) {
    return artifacts;
  }
  const next = artifacts.slice();
  next[index] = artifact;
  return next;
}
