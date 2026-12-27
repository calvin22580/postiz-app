// OURS (2026-12-22): the guides work without this file. It adds the buttons that
// copy a post, and the box that finds a guide on the page that lists them.
(() => {
  const get = (id) => document.getElementById(id);

  for (const button of document.querySelectorAll('[data-copy]')) {
    button.hidden = false;
    button.onclick = async () => {
      const text = get(button.dataset.copy);
      const status = button.nextElementSibling;
      status.textContent = '';
      try {
        await navigator.clipboard.writeText(text.textContent);
        status.textContent = 'Copied. Now put your own facts in.';
      } catch {
        text.focus();
        getSelection().selectAllChildren(text);
        status.textContent = 'Copy the selected text using your device’s Copy command.';
      }
    };
  }

  // A phone starts with three posts to copy (guide.css).
  const every = get('every');
  if (every) {
    const drafts = every.previousElementSibling;
    drafts.classList.add('short-list');
    every.onclick = () => {
      drafts.classList.remove('short-list');
      drafts.children[3].querySelector('button').focus();
    };
  }

  const find = get('find');
  if (!find) return;
  const items = [...document.querySelectorAll('[data-find]')];
  const groups = [...document.querySelectorAll('.group')];
  // "B and B" and "B&B" both become "bb".
  const plain = (text) => text.toLowerCase().normalize('NFD').replace(/[̀-ͯ’']/g, '')
    .replace(/\b([a-z]) ?(?:&|and) ?(?=[a-z])/g, '$1').replace(/advisor/g, 'adviser').replace(/[^a-z0-9]+/g, ' ');
  const ignored = ['a', 'am', 'an', 'and', 'at', 'business', 'businesses', 'company', 'for', 'i', 'im', 'in', 'me', 'my', 'near', 'of', 'the', 'we'];

  find.oninput = () => {
    const words = plain(find.value).split(' ').filter((word) => word && !ignored.includes(word));
    // "plumbers" should find "plumber", and "car" should not find "childcare".
    const has = (item) => (word) => (' ' + plain(item.dataset.find)).includes(' ' + word.replace(/s$/, ''));
    // "plumber in Leeds": no guide has every word, so take any of them.
    const every = items.some((item) => words.every(has(item)));
    for (const item of items) item.hidden = words.length > 0 && !(every ? words.every(has(item)) : words.some(has(item)));
    const count = words.length ? items.filter((item) => !item.hidden).length : 0;
    for (const group of groups) group.hidden = words.length > 0 && group.id !== 'not-listed' && !group.querySelector('li:not([hidden])');
    get('found').textContent = !words.length ? '' : count ? `${count} ${count === 1 ? 'guide' : 'guides'}` : 'No guide for that yet. The ideas for any business still help.';
    get('guides').classList.toggle('finding', words.length > 0);
    // The first match, beside the box: the list itself may be further down.
    const first = count && items.find((item) => !item.hidden);
    get('best').hidden = !first;
    if (first) {
      get('best').textContent = first.querySelector('h3').textContent;
      get('best').href = first.querySelector('a').href;
    }
    if (words.length && !count) {
      const any = get('any-trade');
      any.hidden = false;
      for (const item of any.querySelectorAll('li')) item.hidden = false;
    }
  };
  find.onkeydown = (event) => {
    if (event.key === 'Enter' && !get('best').hidden) get('best').click();
  };
  find.closest('.find').hidden = false;
  if (find.value) find.oninput();
})();
