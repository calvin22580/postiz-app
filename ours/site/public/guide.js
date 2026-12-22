// OURS (2026-12-22): the guides work without this file. It adds the buttons that
// copy a post, and the box that finds a guide on the page that lists them.
(() => {
  const get = (id) => document.getElementById(id);

  for (const button of document.querySelectorAll('[data-copy]')) {
    button.hidden = false;
    button.onclick = async () => {
      const text = get(button.dataset.copy);
      const status = get('copied');
      try {
        await navigator.clipboard.writeText(text.textContent);
        status.textContent = 'Copied. Now fill in the highlighted parts.';
        button.textContent = 'Copied';
        setTimeout(() => { button.textContent = 'Copy'; }, 2000);
      } catch {
        text.focus();
        getSelection().selectAllChildren(text);
        status.textContent = 'Copy the selected text using your device’s Copy command.';
      }
    };
  }

  const find = get('find');
  if (!find) return;
  const items = [...document.querySelectorAll('[data-find]')];
  const groups = [...document.querySelectorAll('.group')];
  const plain = (text) => text.toLowerCase().normalize('NFD').replace(/[̀-ͯ’']/g, '');

  find.oninput = () => {
    const words = plain(find.value).split(/\s+/).filter(Boolean);
    // "plumbers" should find "plumber", and "law" should not need "lawyer".
    const match = (item) => words.every((word) => plain(item.dataset.find).includes(word.replace(/s$/, '')));
    for (const item of items) item.hidden = !match(item);
    const count = words.length ? items.filter((item) => !item.hidden).length : 0;
    for (const group of groups) group.hidden = words.length > 0 && group.id !== 'not-listed' && !group.querySelector('li:not([hidden])');
    get('found').textContent = !words.length ? '' : count ? `${count} ${count === 1 ? 'guide' : 'guides'}` : 'No guide for that yet. The ideas for any business still help.';
    if (words.length && !count) {
      const any = get('any-trade');
      any.hidden = false;
      for (const item of any.querySelectorAll('li')) item.hidden = false;
    }
  };
  find.closest('.find').hidden = false;
  if (find.value) find.oninput();
})();
