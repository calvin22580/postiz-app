// OURS (2026-12-14): enhance the static menu and copy only the selected public text.
(() => {
  for (const menu of document.querySelectorAll('header [popover]')) {
    menu.addEventListener('click', (event) => {
      if (event.target.closest('a')) menu.hidePopover?.();
    });
  }

  // The menu of a long page marks the section being read. Where sections stand
  // side by side, that is the one just picked, or else the one nearest the top.
  const contents = [...document.querySelectorAll('.jump a')].map((link) => [link, document.querySelector(link.hash)]);
  const mark = () => {
    const read = contents
      .map(([link, section]) => ({ link, top: section.getBoundingClientRect().top }))
      .filter(({ top }) => top < Math.max(innerHeight / 3, 200));
    const now = (read.find(({ link, top }) => link.hash === location.hash && top > 0)
      ?? read.reduce((last, next) => (last && last.top >= next.top ? last : next), undefined))?.link;
    for (const [link] of contents) {
      if ((link === now) === (link.ariaCurrent === 'true')) continue;
      if (link === now) {
        link.ariaCurrent = 'true';
        const row = link.closest('.wrap');
        if (row.scrollWidth > row.clientWidth) row.scrollTo({ left: link.offsetLeft - row.offsetLeft - 20 });
      } else {
        link.ariaCurrent = null;
        // Back above the first section, the row starts again.
        if (!now) link.closest('.wrap').scrollTo?.({ left: 0 });
      }
    }
  };
  if (contents.length) {
    addEventListener('scroll', mark, { passive: true });
    // Picking a section beside the last one doesn't scroll the page.
    addEventListener('hashchange', mark);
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
