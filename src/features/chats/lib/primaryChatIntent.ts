export function supportsPrimaryChat(mode: string | undefined): boolean {
  return String(mode || "").trim().toUpperCase() === "BOT";
}
