export type RunActivityVariant = "general" | "code" | "knowledge" | "team" | "agent" | "executor";
export interface RunActivityAppearance { variant: RunActivityVariant; color?: string }
