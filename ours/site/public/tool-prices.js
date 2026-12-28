// OURS (2026-12-27): works out what each tool costs for the accounts a visitor
// picks on /guides/social-media-tool-price-calculator/. The figures come with the
// page and the sums are done in the browser, so nothing chosen is sent to us.
// Without this file the page still shows a table of the most common sizes.
(() => {
  const get = (id) => document.getElementById(id);
  const { networks, tools, vat } = JSON.parse(get('figures').textContent);
  const counts = document.querySelectorAll('[data-network]');
  const chosen = (name) => document.querySelector(`input[name=${name}]:checked`).value;
  const list = (names, last) => names.join(', ').replace(/, ([^,]+)$/, ` ${last} $1`);
  const add = (parent, tag, text) => parent.appendChild(Object.assign(document.createElement(tag), { textContent: text }));

  document.querySelector('.controls').hidden = false;
  get('result').hidden = false;

  const show = () => {
    const picked = Array.from(counts, (select) => [select.dataset.network, Number(select.value)]).filter(([, count]) => count);
    const accounts = picked.reduce((sum, [, count]) => sum + count, 0);
    const people = Number(get('people').value);
    const onX = (picked.find(([name]) => name === 'X') || [])[1] || 0;
    const fits = [];
    const without = new Map();
    const small = [];
    for (const { tool, posts, sets, prices, x, vat: adds, guide } of tools) {
      const missing = picked.map(([name]) => name).filter((name) => !posts.includes(name));
      const units = sets ? Math.max(...picked.map(([, count]) => count)) : accounts;
      const price = accounts && accounts <= 30 && !missing.length && prices[people - 1][units - 1];
      if (missing.length) without.set(list(missing, 'or'), [...(without.get(list(missing, 'or')) || []), tool]);
      else if (price) fits.push({ tool, guide, plan: price[0], pounds: Math.round((price[chosen('pay')] + (x || 0) * onX) * (adds && chosen('vat') === 'add' ? vat : 1)) });
      else if (accounts) small.push(tool);
    }
    fits.sort((a, b) => a.pounds - b.pounds);
    const top = fits.length ? fits[fits.length - 1].pounds : 1;
    const bars = get('result').querySelector('dl');
    bars.textContent = '';
    for (const { tool, guide, plan, pounds } of fits) {
      const row = add(bars, 'div', '');
      row.style.setProperty('--share', Math.max(1, Math.round((pounds / top) * 100)) + '%');
      if (tool === 'Kanosena') row.className = 'ours';
      add(add(row, 'dt', ''), 'a', `${tool} ${plan}`).href = guide;
      add(row, 'dd', '£' + pounds.toLocaleString('en-GB'));
    }
    const said = accounts > 30 ? 'That’s more than 30 accounts. Ask each tool for a price'
      : accounts ? `A month, for ${accounts} account${accounts > 1 ? 's' : ''} and ${people} ${people > 1 ? 'people' : 'person'}`
      : 'Choose at least one account';
    get('result').querySelector('figcaption').textContent = said;
    const verb = (names) => (names.length > 1 ? 'don’t' : 'doesn’t');
    get('left-out').textContent = [
      ...Array.from(without, ([missing, names]) => `${list(names, 'and')} ${verb(names)} post to ${missing}.`),
      ...(small.length && accounts <= 30 ? [`${list(small, 'and')} ${verb(small)} have a plan we could price for that many.`] : []),
    ].join(' ');
    const metaOnly = accounts && picked.every(([name]) => networks.indexOf(name) < 2);
    const free = [
      metaOnly && 'Meta Business Suite would do this for free.',
      accounts && accounts <= 3 && people === 1 && 'Buffer’s free plan covers up to three accounts.',
      accounts && people === 1 && picked.every(([name, count]) => count === 1 && name !== 'LinkedIn' && name !== 'X') && 'Metricool’s free plan covers this too, with up to 20 posts a month.',
      ...tools.filter(({ tool, note }) => note && chosen('vat') === 'add' && fits.some((fit) => fit.tool === tool)).map(({ note }) => note),
      ...tools.filter(({ tool, xNote }) => xNote && onX && fits.some((fit) => fit.tool === tool)).map(({ xNote }) => xNote),
    ];
    get('also').textContent = free.filter(Boolean).join(' ');
  };

  document.querySelector('.controls').addEventListener('change', show);
  show();
})();
