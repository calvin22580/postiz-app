// OURS (2026-12-16): LayoutContext already handles redirects and billing
// dialogs. A dismissed payment dialog can still return its 402 response.
export function needsSaveWarning(response: Response | null) {
  if (!response) return true;
  return ![401, 402, 406].includes(response.status) &&
    !['logout', 'reload', 'onboarding'].some(name => response.headers.get(name));
}
