// OURS (2026-12-17): hard-off artifact. No environment, managed boot or
// database setting can enable it. Only isolated tests substitute a boot.
export function pilotBoot(): string | undefined {
  return undefined;
}
