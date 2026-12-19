// OURS (2026-12-14): enhance the static menu and copy only the selected public text.
(() => {
  for (const menu of document.querySelectorAll('header [popover]')) {
    menu.addEventListener('click', (event) => {
      if (event.target.closest('a')) menu.hidePopover?.();
    });
  }

  function enableCopy(buttonId, textId, statusId, success) {
    const button = document.getElementById(buttonId);
    if (!button) return;
    const text = document.getElementById(textId);
    const status = document.getElementById(statusId);
    button.onclick = async () => {
      try {
        await navigator.clipboard.writeText(text.textContent);
        status.textContent = success;
      } catch {
        const details = text.closest('details');
        if (details) details.open = true;
        text.focus();
        window.getSelection()?.selectAllChildren(text);
        status.textContent = 'Copy the selected text using your device’s Copy command.';
      }
    };
    button.hidden = false;
  }
  enableCopy('copy-chat', 'chat-text', 'chat-status', 'Copied. Paste it into your chat.');
  enableCopy('copy-request', 'first-request', 'copy-status', 'Copied. Paste it into your chat.');
  enableCopy('copy-address', 'server-address', 'address-status', 'Server address copied.');
})();
