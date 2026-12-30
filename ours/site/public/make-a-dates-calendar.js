// OURS (2026-12-28): Make your own UK dates calendar, on /guides/make-a-dates-calendar/.
// The page already lists every day. This hides the ones a visitor doesn't want
// and joins the rest into their files, all in the browser: nothing they pick is
// sent to us or saved. The text of the files comes from the build, so they match
// the calendars people subscribe to.
(() => {
  const get = (id) => document.getElementById(id);
  const all = (selector) => Array.from(document.querySelectorAll(selector));
  const parts = JSON.parse(get('parts').textContent);
  const rows = all('#list li');
  const kinds = all('input[name=kind]');
  const nation = get('nation');
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/London' }).format(new Date());
  const tick = (row) => row.querySelector('input');
  const isPast = (row) => row.dataset.end < today;
  const inNation = (row) => !nation.value || row.dataset.nations.split(' ').includes(nation.value);
  const ticked = () => kinds.filter(({ checked }) => checked);
  const label = (kind) => kind.nextElementSibling.firstChild.textContent.trim();
  const chosen = () => rows.filter((row) => !row.hidden && tick(row).checked);
  const place = () => (nation.value ? nation.selectedOptions[0].textContent : '');
  const add = (parent, tag, text) => parent.appendChild(Object.assign(document.createElement(tag), { textContent: text }));

  for (const row of rows) tick(row).hidden = false;
  for (const id of ['choices', 'feed', 'embed-choices', 'embed-copy']) get(id).hidden = false;
  const past = rows.filter(isPast).length;
  get('past').hidden = !past;
  get('past').querySelector('span').textContent = `Show the ${past === 1 ? 'date that has' : `${past} dates that have`} passed`;

  const embed = () => {
    const some = ticked().length && ticked().length < kinds.length;
    // After a #, which a browser keeps to itself.
    const choices = [
      nation.value && `nation=${nation.value}`,
      some && `kinds=${ticked().map(({ value }) => value).join(',')}`,
      get('show').value !== '5' && `show=${get('show').value}`,
    ].filter(Boolean).join('&');
    const preview = get('preview');
    const src = preview.getAttribute('src').split('#')[0] + (choices && '#' + choices);
    const height = 90 + get('show').value * 88;
    if (preview.getAttribute('src') !== src) preview.src = src;
    preview.height = height;
    get('snippet').value = get('snippet').defaultValue
      .replace(/(\/embed)[^"]*/, (_, end) => end + (choices && '#' + choices.replace(/&/g, '&amp;')))
      .replace(/height="\d+"/, `height="${height}"`);
  };

  const count = () => {
    const picked = chosen();
    const shown = rows.filter((row) => !row.hidden).length;
    const dates = (number) => `${number} date${number === 1 ? '' : 's'}`;
    get('picked').textContent = picked.length ? `${dates(picked.length)} picked${place() && ` for ${place()}`}${picked.length < shown ? `, with ${shown - picked.length} unticked` : ''}.`
      : shown ? 'You’ve unticked every date. Tick at least one below.'
      : ticked().length ? 'No dates left for that choice. Try another kind of day.' : 'Tick at least one kind of day.';
    for (const button of all('[data-make]')) button.disabled = !picked.length;
    get('empty').hidden = !!shown;
    for (const row of rows) row.classList.toggle('off', !tick(row).checked);
    for (const month of all('.in-month')) {
      const seen = Array.from(month.querySelectorAll('li:not([hidden])'));
      month.hidden = !seen.length;
      month.classList.toggle('off', !seen.some((row) => tick(row).checked));
    }
    get('paper-title').textContent = `UK dates${place() && ` for ${place()}`}`;
    get('paper-kinds').textContent = ticked().length < kinds.length ? ticked().map(label).join(', ') : '';
  };

  const show = () => {
    const wanted = ticked().map(({ value }) => value);
    const current = rows.filter((row) => inNation(row) && (get('show-past').checked || !isPast(row)));
    for (const row of rows) row.hidden = !current.includes(row) || !row.dataset.kinds.split(' ').some((kind) => wanted.includes(kind));
    for (const kind of kinds) {
      kind.nextElementSibling.querySelector('small').textContent = current.filter((row) => row.dataset.kinds.split(' ').includes(kind.value)).length;
    }
    count();
    embed();
  };

  const save = (text, type, ending) => {
    const file = document.createElement('a');
    file.download = `${parts.name}${nation.value && '-' + nation.value}.${ending}`;
    file.href = URL.createObjectURL(new Blob([text], { type }));
    file.click();
    setTimeout(() => URL.revokeObjectURL(file.href), 60000);
  };
  const join = ({ top, days, end = '' }) => top + chosen().map((row) => days[rows.indexOf(row)]).join('') + end;

  // The whole year on one sheet: a line for each date, in columns that share the page.
  const year = () => {
    const sheet = get('year-page');
    sheet.textContent = '';
    sheet.className = chosen().length > 110 ? 'small-print' : chosen().length > 60 ? 'medium-print' : '';
    for (const month of all('.in-month')) {
      const picked = chosen().filter((row) => month.contains(row));
      if (!picked.length) continue;
      add(sheet, 'h3', month.querySelector('h3').textContent);
      for (const row of picked) {
        const line = add(sheet, 'p', '');
        add(line, 'span', row.dataset.short);
        line.append(' ', row.querySelector('b').textContent);
        const where = row.querySelector('.where:not(.quiet)');
        // "Spring bank holiday" already says it.
        if (where && !(where.textContent === 'Bank holiday' && /bank holiday/.test(line.textContent))) line.append(` (${where.textContent})`);
      }
    }
  };

  const make = {
    ics: () => save(join(parts.ics).replace(/^(X-WR-CALNAME:.*)\r$/m, `$1${place() && ` (${place()})`}\r`), 'text/calendar', 'ics'),
    csv: () => save(join(parts.csv), 'text/csv', 'csv'),
    list: () => window.print(),
    year: () => {
      year();
      document.body.classList.add('one-page');
      window.print();
    },
  };
  for (const button of all('[data-make]')) button.onclick = make[button.dataset.make];
  window.addEventListener('afterprint', () => document.body.classList.remove('one-page'));

  const copy = async (field, status) => {
    field.select();
    try {
      await navigator.clipboard.writeText(field.value);
      status.textContent = 'Copied.';
    } catch {
      status.textContent = 'It’s selected, so copy it with your keyboard or a long press.';
    }
  };
  get('copy-code').onclick = () => copy(get('snippet'), get('copied-code'));
  get('copy-address').onclick = () => copy(get('address'), get('copied-address'));
  const feed = () => {
    get('address').value = get('address').defaultValue.replace(/[^/]+$/, get('which').value);
    get('open').href = get('address').value.replace(/^https/, 'webcal');
    get('copied-address').textContent = '';
  };

  get('which').onchange = feed;
  get('choices').addEventListener('change', () => {
    get('copied-code').textContent = '';
    show();
  });
  get('show').onchange = show;
  get('show-past').onchange = show;
  get('list').addEventListener('change', count);
  for (const [id, checked] of [['all', true], ['none', false]]) {
    get(id).onclick = () => {
      for (const kind of kinds) kind.checked = checked;
      show();
    };
  }
  feed();
  show(); // also what the browser filled in again after a reload
})();
