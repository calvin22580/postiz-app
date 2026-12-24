// OURS (2026-12-14): enhance the static menu and copy only the selected public text.
(() => {
  for (const menu of document.querySelectorAll('header [popover]')) {
    menu.addEventListener('click', (event) => {
      if (event.target.closest('a')) menu.hidePopover?.();
    });
  }

  // The menu of a long page marks the section being read.
  const contents = [...document.querySelectorAll('.jump a')].map((link) => [link, document.querySelector(link.hash)]);
  const mark = () => {
    const [now] = contents.findLast(([, section]) => section.getBoundingClientRect().top < innerHeight / 3) ?? [];
    for (const [link] of contents) {
      if ((link === now) === (link.ariaCurrent === 'true')) continue;
      if (link === now) {
        link.ariaCurrent = 'true';
        const row = link.closest('.wrap');
        if (row.scrollWidth > row.clientWidth) row.scrollTo({ left: link.offsetLeft - row.offsetLeft - 20 });
      } else link.ariaCurrent = null;
    }
  };
  if (contents.length) {
    addEventListener('scroll', mark, { passive: true });
    mark();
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
