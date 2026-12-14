// OURS (2026-12-14): enhance the static menu and first request.
(() => {
  for (const menu of document.querySelectorAll('header [popover]')) {
    menu.addEventListener('click', (event) => {
      if (event.target.closest('a')) menu.hidePopover?.();
    });
  }

  const button = document.getElementById('copy-request');
  if (!button) return;
  const request = document.getElementById('first-request');
  const status = document.getElementById('copy-status');
  button.onclick = async () => {
    try {
      await navigator.clipboard.writeText(request.textContent);
      status.textContent = 'Copied. Paste it into your chat.';
    } catch {
      request.focus();
      window.getSelection()?.selectAllChildren(request);
      status.textContent = 'Copy the selected text using your device’s Copy command.';
    }
  };
  button.hidden = false;
})();
