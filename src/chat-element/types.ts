export type ChatTheme = "light" | "dark";
export type ConnectionState = "connected" | "reconnecting" | "disconnected";

export interface ChatResource {
  name: string;
  mimeType: string;
  sizeBytes: number;
  url: string;
  storageType?: "chat" | "pan";
  sha256?: string;
  artifactId?: string;
}

/** Accept gateway wire events, including callers using the older CDK event declarations. */
export interface ChatEvent {
  type: string;
  chatId?: string;
  runId?: string;
  timestamp?: number;
}

export interface ChatSession<Event extends ChatEvent = ChatEvent> {
  chatId: string;
  theme?: ChatTheme;
  history?: readonly Event[];
  onDownload?: (request: { chatId: string; resource: ChatResource }) => Promise<"saved" | "cancelled">;
}

export interface ChatFeed {
  append<Event extends ChatEvent>(event: Event): Promise<void>;
  consume(openStream: (signal: AbortSignal) => AsyncIterable<ChatEvent>): Promise<void>;
  setConnectionState(state: ConnectionState): void;
}
