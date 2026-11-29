/** Append the Link device name only to the user-facing label. */
export function agentDisplayName(name: string, deviceName?: string): string {
  const platform = deviceName?.trim();
  return platform ? `${name} @${platform}` : name;
}
