// OURS (2026-12-15): distinguish ordinary navigation (null) from a broken
// draft link (''). The latter must show the missing notice, never another row.
export function draftHandle(hash: string) {
  if (!/^#draft/i.test(hash)) return null;
  return /^#draft=([a-f0-9]{32})$/.exec(hash)?.[1] ?? '';
}
