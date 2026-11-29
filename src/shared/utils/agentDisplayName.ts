/** A local agent has no remote device ID. */
export function agentDisplayName(name: string, origin?: { deviceId?: string; deviceName?: string } | null): string {
  const platform = origin?.deviceName?.trim();
  return origin?.deviceId && platform ? `${name} @${platform}` : name;
}
