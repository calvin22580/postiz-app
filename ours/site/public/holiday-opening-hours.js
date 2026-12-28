// OURS (2026-12-28): makes a notice for the door, a post, a story and the words to
// go with them from the hours a visitor types on /guides/holiday-opening-hours/.
// The dates come with the page and everything is drawn in the browser, so nothing
// typed is sent to us or kept. Without this file the page still has its templates.
(() => {
  const get = (id) => document.getElementById(id);
  const all = (selector) => Array.from(document.querySelectorAll(selector));
  const chosen = (name) => document.querySelector(`input[name=${name}]:checked`).value;
  const make = (tag, props = {}, ...children) => {
    const node = Object.assign(document.createElement(tag), props);
    node.append(...children);
    return node;
  };
  const { periods } = JSON.parse(get('figures').textContent);
  const OTHER = 'other';
  const MOST_DAYS = 14; // more than this can't be read from the pavement

  // Days, written as 2027-03-26 all the way through.
  const date = (iso) => new Date(iso + 'T00:00:00Z');
  const move = (iso, days) => new Date(date(iso).getTime() + days * 864e5).toISOString().slice(0, 10);
  // Each way of writing a date is made once: drawing asks for thousands, and new ones fill the memory.
  const formats = {};
  const spell = (iso, options) => (formats[JSON.stringify(options)] ||= new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', ...options })).format(date(iso)).replace(',', '');
  const FULL = { weekday: 'long', day: 'numeric', month: 'long' };
  const now = new Date();
  const today = [now.getFullYear(), now.getMonth() + 1, now.getDate()].map((n) => String(n).padStart(2, '0')).join('-');

  const rows = new Map(); // what the visitor set for a day, kept while they look at another holiday
  let removed = new Set();
  let added = new Set();
  let shown = [];

  const upcoming = () => periods
    .map((period) => ({ ...period, days: (period.days[chosen('nation')] || []).filter(([iso]) => iso >= today) }))
    .filter(({ days }) => days.length);
  const period = () => upcoming().find(({ id }) => id === get('holiday').value);

  const nameOf = (iso) => upcoming().flatMap(({ days }) => days).find(([day]) => day === iso);

  // The days of the holiday picked: [day, what it's called, whether it starts as closed].
  // Dates of their own all start as closed, but keep the name of any holiday among them.
  const gone = () => get('last').value < today;
  const base = () => {
    const found = period();
    if (found) return found.days;
    const [first, last] = [get('first').value, get('last').value];
    const length = first && last ? (date(last) - date(first)) / 864e5 + 1 : 0;
    return length >= 1 && length <= MOST_DAYS && !gone() ? Array.from({ length }, (_, i) => dayOf(move(first, i))) : [];
  };
  const dayOf = (iso) => {
    const [, name = '', shut = false] = nameOf(iso) || [];
    return [iso, name, shut || get('holiday').value === OTHER];
  };

  const usual = (iso) => document.querySelector(`input[name=usual][value="${date(iso).getUTCDay()}"]`).checked;
  // The first day after the notice that's part of the usual week, or just the next day if none is ticked.
  const backOn = () => {
    const week = Array.from({ length: 7 }, (_, i) => move(shown[shown.length - 1][0], i + 1));
    return week.find(usual) || week[0];
  };

  // The hours to start a day with: closed on a holiday, or else the usual week.
  const guess = ([iso, , shut]) => ({
    status: shut || !usual(iso) ? 'closed' : 'open',
    from: get('opens').value, to: get('closes').value, again: false, from2: '14:00', to2: get('closes').value,
  });

  const time = (value) => {
    if (chosen('clock') === '24') return value;
    if (value === '00:00') return 'midnight';
    if (value === '12:00') return 'midday';
    const [hour, minutes] = value.split(':').map(Number);
    return `${hour % 12 || 12}${minutes ? ':' + String(minutes).padStart(2, '0') : ''}${hour < 12 ? 'am' : 'pm'}`;
  };
  const range = (from, to) => (from === to ? 'Open 24 hours' : `${time(from)} to ${time(to)}`);
  const hoursOf = (row) => (row.status === 'closed' ? ['Closed'] : row.status === 'appointment' ? ['By appointment']
    : [range(row.from, row.to), ...(row.again ? [range(row.from2, row.to2)] : [])]);

  const problemWith = (row) => {
    if (row.status !== 'open') return '';
    if (!row.from || (!row.to && !row.again)) return 'Add an opening and a closing time.';
    if (!row.again) return '';
    if (row.to <= row.from) return 'Type when the break starts in the first Close at box.';
    if (!row.from2 || !row.to2) return 'Add both times for after the break, or remove it.';
    if (row.from2 <= row.to) return 'The time you open again must be after you close for the break.';
    if (row.from2 === row.to2) return 'Those times after the break are the same.';
    return row.to2 < row.from2 && row.to2 > row.from ? 'These hours run into the next day’s opening. Check the last closing time.' : '';
  };

  // Days in a row with the same hours share a line. Named days keep a line each
  // until there are too many lines to read.
  const grouped = () => {
    const join = (named) => shown.reduce((groups, [iso, name]) => {
      const hours = hoursOf(rows.get(iso));
      const last = groups[groups.length - 1];
      if (last && move(last.to, 1) === iso && last.hours.join() === hours.join() && (named || !(name || last.names.length))) {
        last.to = iso;
        if (name) last.names.push(name);
      } else groups.push({ from: iso, to: iso, names: name ? [name] : [], hours });
      return groups;
    }, []);
    const groups = join(false);
    return (groups.length > 6 ? join(true) : groups).map((group) => {
      const name = names(group.names);
      return { ...group, name: name && group.from !== group.to ? `Including ${name === 'Bank holiday' ? 'the bank holiday' : name}` : name };
    });
  };
  const names = (list) => {
    const special = list.filter((name) => name !== 'Bank holiday');
    return (special.length ? special : list.slice(0, 1).map((name) => (list.length > 1 ? 'bank holidays' : name))).join(' and ');
  };
  // "Friday 26 March", "Tue 29 and Wed 30 December", "Fri 31 Dec to Mon 3 Jan".
  const label = ({ from, to }, long) => {
    if (from === to) return spell(from, FULL);
    const weekday = long ? 'long' : 'short';
    const sameMonth = from.slice(0, 7) === to.slice(0, 7);
    const month = long || sameMonth ? 'long' : 'short';
    return `${spell(from, { weekday, day: 'numeric', ...(sameMonth ? {} : { month }) })} ${move(from, 1) === to ? 'and' : 'to'} ${spell(to, { weekday, day: 'numeric', month })}`;
  };

  const said = () => ({
    business: get('business').value.trim(),
    heading: get('heading').value.trim() || get('heading').placeholder,
    groups: grouped(),
    back: get('normal').checked ? spell(backOn(), FULL) : '',
    message: get('message').value.trim(),
    contact: get('contact').value.trim(),
  });

  /* The pictures. Every size below is a share of the width, so one drawing suits all three. */
  const SANS = '"Instrument Sans", Arial, sans-serif';
  const KINDS = {
    notice: { width: 2480, height: 3508, top: 230, bottom: 230, side: 210, button: 'door notice' }, // A4 at 300 dots an inch
    post: { width: 1080, height: 1350, top: 96, bottom: 96, side: 96, button: 'post picture' },
    // Our safe zone for a story is 250 at the top and 340 at the bottom.
    story: { width: 1080, height: 1920, top: 270, bottom: 360, side: 96, button: 'story picture' },
  };
  const STYLES = {
    plain: { font: ['700', SANS], size: 11, line: 1.06, rule: 0.2 },
    bold: { font: ['400', `"Dela Gothic One", "Arial Black", ${SANS}`], size: 9.4, line: 1.14, rule: 0.4 },
    friendly: { font: ['700', `"Caveat", ${SANS}`], size: 14.5, line: 0.92, rule: 0.2, centred: true },
  };
  const COLOURS = { navy: ['#16294D', '#fff'], green: ['#143D2F', '#fff'], plum: ['#4A1D43', '#fff'], white: ['#fff', '#121212'] };

  const wrap = (pen, text, width) => {
    const lines = [''];
    for (const word of text.split(/\s+/)) {
      const longer = lines[lines.length - 1] ? `${lines[lines.length - 1]} ${word}` : word;
      if (pen.measureText(longer).width <= width) { lines[lines.length - 1] = longer; continue; }
      if (lines[lines.length - 1]) lines.push('');
      // A word too long for the line is cut where it has to be.
      for (const letter of word) {
        if (lines[lines.length - 1] && pen.measureText(lines[lines.length - 1] + letter).width > width) lines.push('');
        lines[lines.length - 1] += letter;
      }
    }
    return lines;
  };
  // A block of words at the biggest size that keeps to so many lines without cutting a word.
  const block = (pen, text, [weight, family], width, size, most, leading) => {
    let at = size;
    for (;;) {
      pen.font = `${weight} ${at}px ${family}`;
      const lines = wrap(pen, text, width);
      const longest = Math.max(...text.split(/\s+/).map((word) => pen.measureText(word).width));
      if ((lines.length <= most && longest <= width) || at < size * 0.45) {
        // Even the lines out, so the last one isn't a single short word.
        let even = lines;
        for (let narrow = width * 0.96; lines.length > 1 && narrow >= longest; narrow *= 0.96) {
          const tried = wrap(pen, text, narrow);
          if (tried.length > lines.length) break;
          even = tried;
        }
        return { lines: even, font: pen.font, size: at, leading, height: lines.length * at * leading };
      }
      at *= 0.96;
    }
  };

  const draw = (kind) => {
    const canvas = get('picture');
    const { width, height, top, bottom, side } = KINDS[kind];
    const style = STYLES[chosen('style')];
    const [paper, ink] = kind === 'notice' ? ['#fff', '#121212'] : COLOURS[chosen('colour')];
    canvas.width = width;
    canvas.height = height;
    const pen = canvas.getContext('2d');
    const u = width / 100;
    const wide = width - side * 2;
    const tall = height - top - bottom;
    const { business, heading, groups, back, message, contact } = said();
    const few = groups.length < 3;
    const measure = (font, text) => { pen.font = font; return pen.measureText(text).width; };
    const day = (size) => `600 ${size}px ${SANS}`;
    const hour = (size) => `700 ${size}px ${SANS}`;
    const note = (size) => `400 ${size * 0.7}px ${SANS}`;

    // How tall each line of the hours is at a size, and whether they all fit across.
    const hoursIn = (group, inline) => (inline ? [group.hours.join(', ')] : group.hours);
    const across = (size, beside, inline) => groups.every((group) => {
      const left = measure(day(size), label(group)) + (beside && group.name ? size * 0.4 + measure(note(size), group.name) : 0);
      const under = beside || !group.name ? 0 : measure(note(size), group.name);
      return few ? Math.max(left, under) <= wide && group.hours.every((hours) => measure(hour(size * 1.8), hours) <= wide)
        : Math.max(left, under) + size + Math.max(...hoursIn(group, inline).map((hours) => measure(hour(size), hours))) <= wide;
    });
    const tallness = (size, beside, inline) => groups.map((group) => {
      const words = size * 1.2 + (group.name && !beside ? size * 0.92 : 0);
      return few ? words + group.hours.length * size * 2.1 : Math.max(words, hoursIn(group, inline).length * size * 1.2);
    });
    const sum = (list) => list.reduce((total, value) => total + value, 0);

    // Shrink the words above and below only when the hours need the room.
    let best;
    for (const share of [1, 0.86, 0.74, 0.62, 0.52]) {
      const above = [
        ...(business ? [block(pen, business, ['600', SANS], wide, 4.4 * u * share, 2, 1.2)] : []),
        block(pen, heading, style.font, wide, style.size * u * share, 3, style.line),
      ];
      const below = [
        ...(back ? [block(pen, `Normal hours from ${back}`, ['600', SANS], wide, 3.8 * u * share, 2, 1.3)] : []),
        ...(message ? [block(pen, message, ['400', SANS], wide, 3.6 * u * share, 3, 1.3)] : []),
        ...(contact ? [block(pen, contact, ['600', SANS], wide, 3.6 * u * share, 3, 1.3)] : []),
      ];
      const gap = 3.4 * u * share;
      const room = tall - sum(above.map((part) => part.height)) - sum(below.map((part) => part.height)) - gap * (above.length + below.length + 1);
      for (const [beside, inline] of few ? [[false, false]] : [[false, false], [true, false], [false, true], [true, true]]) {
        let size = (few ? 6.6 : 5) * u;
        while (size > 1.4 * u && (!across(size, beside, inline) || sum(tallness(size, beside, inline)) + groups.length * size * 0.8 > room)) size *= 0.97;
        if (!best || size > best.size * 1.05) best = { size, beside, inline, above, below, gap, room };
      }
      if (best.size >= 3.3 * u) break;
    }
    const { size, beside, inline, above, below, gap, room } = best;

    pen.fillStyle = paper;
    pen.fillRect(0, 0, width, height);
    pen.fillStyle = pen.strokeStyle = ink;
    pen.textBaseline = 'alphabetic';
    if (style.centred && kind !== 'story') {
      const edge = 4.2 * u; // inside the strip Instagram crops from each side on a profile
      pen.lineWidth = 0.35 * u;
      pen.strokeRect(edge, edge, width - edge * 2, height - edge * 2);
    }
    const write = (text, x, y, font, align = 'left') => {
      pen.font = font;
      pen.textAlign = align;
      pen.fillText(text.replace(/(\d) (?=[A-Z])/g, '$1\u00a0'), x, y); // our lettering sets "1 January" too close
    };
    const rule = (y, thick) => pen.fillRect(side, y - thick / 2, wide, thick);
    let y = top;
    const put = (part) => {
      for (const line of part.lines) {
        write(line, style.centred ? width / 2 : side, y + part.size * (part.leading / 2 + 0.34), part.font, style.centred ? 'center' : 'left');
        y += part.size * part.leading;
      }
      y += gap;
    };
    above.forEach(put);

    const heights = tallness(size, beside, inline);
    const spare = room - sum(heights);
    const pad = Math.min(spare / groups.length, size * (few ? 2.2 : 1.5));
    y += (spare - pad * groups.length) * (few ? 0.4 : 0.25);
    if (!few || !style.centred) rule(y, style.rule * 2 * u);
    groups.forEach((group, i) => {
      const start = y + pad / 2;
      const middle = style.centred && few;
      const x = middle ? width / 2 : side;
      const align = middle ? 'center' : 'left';
      write(label(group), x, start + size * 0.94, day(size), align);
      if (group.name) {
        if (beside) write(group.name, side + measure(day(size), label(group)) + size * 0.4, start + size * 0.94, note(size));
        else write(group.name, x, start + size * 1.86, note(size), align);
      }
      const words = size * 1.2 + (group.name && !beside ? size * 0.92 : 0);
      hoursIn(group, inline).forEach((hours, n) => {
        if (few) write(hours, x, start + words + size * (2.1 * n + 1.72), hour(size * 1.8), align);
        else write(hours, width - side, start + size * (1.2 * n + 0.94), hour(size), 'right');
      });
      y += heights[i] + pad;
      if (i < groups.length - 1) rule(y, style.rule * u);
      else if (below.length && !(few && style.centred)) rule(y, style.rule * 2 * u);
    });

    y = height - bottom - sum(below.map((part) => part.height)) - gap * (below.length - 1);
    below.forEach(put);
    return size / u;
  };

  /* The words. */
  const sentence = (text) => (/[.!?…]$/.test(text) ? text : text + '.');
  const small = (text) => text.replace(/^(Bank holiday|Including|Closed|By|Open)/, (word) => word.toLowerCase());
  const spoken = (list, open = '') => (/^\d|^mid/.test(list[0]) ? open : '') + small(list.join(' and '));
  const words = () => {
    const { business, heading, groups, back, message, contact } = said();
    const lines = groups.map((group) => `${label(group, true)}${group.name && ` (${small(group.name)})`}: ${spoken(group.hours)}`);
    const again = back && `Normal hours from ${back}.`;
    const paragraphs = (...parts) => parts.filter(Boolean).join('\n\n');
    const calls = groups.map((group) => {
      const when = move(group.from, 1) >= group.to ? `On ${label(group, true)}` : `From ${label(group, true)}`;
      const name = group.name ? `, ${group.name === 'Bank holiday' ? 'the bank holiday' : small(group.name)},` : group.from === group.to ? '' : ',';
      const what = group.hours[0] === 'By appointment' ? 'open by appointment only' : spoken(group.hours, 'open from ').replace(/ and /, ', and from ');
      return `${when}${name} we’re ${what}.`;
    });
    return {
      post: paragraphs(`${business && business + ': '}${heading}`, lines.join('\n'), again, message, contact),
      website: [`${heading}.`, ...lines.map(sentence), again, contact && sentence(contact)].filter(Boolean).join(' '),
      voicemail: paragraphs(
        business ? `Hello, you’ve reached ${sentence(business)} Our opening hours have changed for a short time.` : 'Hello, and thank you for calling. Our opening hours have changed for a short time.',
        calls.join('\n'),
        back && `Our normal hours start again on ${back}.`,
        contact && sentence(contact),
        'Please leave your name, your number and a short message after the tone.',
      ),
      alt: [`Opening hours notice${business && ' for ' + business}.`, sentence(heading), ...lines.map(sentence), again, message && sentence(message), contact && sentence(contact)].filter(Boolean).join(' '),
    };
  };

  let timer;
  // Everything that follows from the hours. The rows themselves stay put, so typing isn't interrupted.
  const show = () => {
    const problems = shown.filter(([iso]) => problemWith(rows.get(iso)));
    const ready = shown.length > 0 && !problems.length;
    for (const id of ['print', 'download']) get(id).disabled = !ready;
    for (const button of all('[data-words]')) button.disabled = !ready;
    get('picture').hidden = !ready;
    const kind = chosen('kind');
    get('download').textContent = `Download the ${KINDS[kind].button}`;
    let message = shown.length ? `Check the hours for ${problems.map(([iso]) => spell(iso, FULL)).join(' and ')}.` : 'There are no days to show yet. Choose a holiday, your dates or a day to add.';
    if (ready) {
      const size = draw(kind);
      const texts = words();
      for (const id of Object.keys(texts)) get(id + '-words').value = texts[id];
      get('picture').setAttribute('aria-label', texts.alt);
      const closed = shown.filter(([iso]) => rows.get(iso).status === 'closed').length;
      message = `Your ${KINDS[kind].button} is ready. It covers ${shown.length} day${shown.length > 1 ? 's' : ''}, ${closed === shown.length ? 'all closed' : closed ? `${closed} of them closed` : 'none of them closed'}.${size < 2.8 ? ' The words are small. Give more days the same hours, or remove some, to make them bigger.' : ''}`;
    } else for (const area of all('#copies textarea')) area.value = '';
    // The rules for large shops, only when they're about one of the days that's open.
    // Christmas Day goes by its date, as the names we hold stop after the last holiday we list.
    const nation = chosen('nation');
    const open = shown.filter(([iso]) => rows.get(iso).status !== 'closed');
    const easter = nation !== 'sc' && open.some(([, name]) => name === 'Easter Sunday');
    const barred = easter ? 'Easter Sunday' : open.some(([iso]) => iso.endsWith('-12-25')) ? 'Christmas Day' : '';
    const sunday = nation !== 'sc' && open.some(([iso, name]) => name !== 'Easter Sunday' && !iso.endsWith('-12-25') && !date(iso).getUTCDay());
    const large = [
      barred && `Most that size must close on ${barred}.`,
      sunday && `On ${easter ? 'other ' : ''}Sundays, most that size can open only ${nation === 'ni' ? 'between 1pm and 6pm' : 'for 6 hours in a row between 10am and 6pm'}${easter ? '' : ', and not at all on Easter Sunday'}.`,
    ].filter(Boolean);
    get('large').hidden = !large.length;
    get('large').textContent = large.length ? `Is your shop over 280 square metres? ${large.join(' ')} See “Two things to check” below.` : '';
    // Wait for a pause, so a screen reader isn't told about every key.
    clearTimeout(timer);
    timer = setTimeout(() => { get('result').textContent = message; }, 600);
  };

  const row = ([iso, name]) => {
    const state = rows.get(iso);
    const said = spell(iso, FULL);
    const field = (key, text) => make('label', {}, text, Object.assign(make('input', { type: 'time', name: key }), {
      oninput() { change(key, this.value); },
    }));
    const status = make('select', { onchange() { change('status', this.value); } }, ...[['open', 'Open'], ['closed', 'Closed'], ['appointment', 'By appointment']].map(([value, text]) => make('option', { value, textContent: text })));
    const first = make('div', { className: 'times' }, field('from', 'Open at'), field('to', 'Close at'));
    const second = make('div', { className: 'times' }, field('from2', 'Open again at'), field('to2', 'Close at'));
    const pause = make('button', { type: 'button', className: 'link', onclick() {
      // Lunch from 1pm to 2pm to begin with, or a gap to fill in when the day doesn't cover it.
      // Either way the closing time moves to the second pair, and taking the break out brings it back.
      if (state.again) state.to = state.to2 || state.to;
      else if (state.from < '13:00' && (state.to > '14:00' || state.to <= state.from)) Object.assign(state, { to: '13:00', from2: '14:00', to2: state.to });
      else Object.assign(state, { to: '', from2: '', to2: state.to });
      change('again', !state.again);
    } });
    const hint = make('p', { className: 'hint', id: 'hint-' + iso });
    const leave = make('button', { type: 'button', className: 'link', textContent: 'Remove day', onclick() {
      const at = shown.findIndex(([day]) => day === iso);
      if (!added.delete(iso)) removed.add(iso);
      list();
      // Keep the keyboard where it was.
      (get('days').children[Math.min(at, shown.length - 1)]?.querySelector('select') || get(get('restore').hidden ? 'before' : 'restore')).focus();
    } });
    leave.setAttribute('aria-label', `Remove ${said}`);
    const fields = make('fieldset', { className: 'day' }, make('legend', {}, said, ...(name ? [make('small', { textContent: name })] : [])), make('label', { className: 'status' }, make('span', { textContent: 'Open or closed' }), status), leave, first, second, pause, hint);
    const change = (key, value) => {
      state[key] = value;
      state.edited = true;
      update();
      show();
    };
    const update = () => {
      const open = state.status === 'open';
      status.value = state.status;
      first.hidden = pause.hidden = !open;
      second.hidden = !open || !state.again;
      pause.textContent = state.again ? 'Remove the break' : 'Add a break';
      pause.setAttribute('aria-label', `${pause.textContent} on ${said}`);
      const problem = problemWith(state);
      const [last, start] = state.again ? [state.to2, state.from2] : [state.to, state.from];
      hint.textContent = problem || (!open ? '' : start === last ? 'The same time twice means open 24 hours.' : last < start && last !== '00:00' ? `Closes at ${time(last)} the next day.` : '');
      hint.classList.toggle('wrong', Boolean(problem));
      for (const input of fields.querySelectorAll('input')) {
        if (input.value !== state[input.name]) input.value = state[input.name];
        input.setAttribute('aria-describedby', hint.id);
        input.setAttribute('aria-invalid', String(Boolean(problem)));
      }
    };
    update();
    return fields;
  };

  // The days and their rows, drawn again whenever a day comes or goes.
  const list = () => {
    const other = get('holiday').value === OTHER;
    const days = base();
    shown = [...days.filter(([iso]) => !removed.has(iso)), ...Array.from(added, dayOf)].sort(([a], [b]) => (a < b ? -1 : 1));
    for (const day of shown) if (!rows.get(day[0])?.edited) rows.set(day[0], guess(day));
    get('days').replaceChildren(...shown.map(row));
    get('restore').hidden = !removed.size;
    for (const id of ['before', 'after']) get(id).disabled = !days.length || shown.length >= MOST_DAYS;
    get('before').disabled ||= (shown[0] || days[0] || [today])[0] <= today;
    get('other').hidden = !other;
    get('council').hidden = chosen('nation') !== 'sc';
    get('guess').textContent = other ? 'We’ve started every day as closed. Change any that are wrong.' : 'We’ve guessed these from your usual week, with bank holidays closed. Change any that are wrong.';
    get('heading').placeholder = other ? 'Changed opening hours' : period().heading;
    get('other-problem').textContent = !other || days.length ? '' : !get('first').value || !get('last').value ? 'Choose your first and last day.'
      : get('last').value < get('first').value ? 'The last day is before the first.' : gone() ? 'Those dates have gone. Choose today or later.' : `Choose ${MOST_DAYS} days or fewer, so people can read the notice from the pavement.`;
    show();
  };

  const holidays = () => {
    const options = upcoming();
    const was = get('holiday').value;
    get('holiday').replaceChildren(...options.map(({ id, name, days }) => {
      const [from, to] = [days[0][0], days[days.length - 1][0]];
      return make('option', { value: id, textContent: `${name}, ${from === to ? spell(from, { day: 'numeric', month: 'long', year: 'numeric' }) : `${spell(from, { day: 'numeric', month: 'long' })} to ${spell(to, { day: 'numeric', month: 'long', year: 'numeric' })}`}` });
    }), make('option', { value: OTHER, textContent: 'Other dates' }));
    // The same holiday if this nation has it, or else the next one.
    get('holiday').value = options.some(({ id }) => id === was) || was === OTHER ? was : (options[0] || { id: OTHER }).id;
    list();
  };
  const fresh = () => { removed = new Set(); added = new Set(); };

  get('maker').hidden = get('words').hidden = false;
  get('first').value = move(today, 1);
  get('last').value = move(today, 7);
  get('first').min = get('last').min = today;

  for (const input of all('input[name=nation]')) input.onchange = () => { fresh(); holidays(); };
  get('holiday').onchange = () => { fresh(); list(); };
  for (const id of ['first', 'last']) get(id).onchange = () => { fresh(); list(); };
  for (const input of all('input[name=usual], #opens, #closes, input[name=clock]')) input.onchange = list;
  for (const id of ['business', 'heading', 'message', 'contact']) get(id).oninput = show;
  for (const input of all('#normal, input[name=kind], input[name=style], input[name=colour]')) input.onchange = show;
  get('before').onclick = () => {
    const iso = move((shown[0] || base()[0])[0], -1);
    if (!removed.delete(iso)) added.add(iso);
    list();
  };
  get('after').onclick = () => {
    const days = shown.length ? shown : base();
    const iso = move(days[days.length - 1][0], 1);
    if (!removed.delete(iso)) added.add(iso);
    list();
  };
  get('restore').onclick = () => { removed = new Set(); list(); get('days').querySelector('select')?.focus(); };

  get('download').onclick = () => {
    const file = document.createElement('a');
    const { heading } = said();
    file.download = `${heading.toLowerCase().replace(/[’']/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'opening-hours'}-${chosen('kind')}.png`;
    file.href = get('picture').toDataURL('image/png');
    file.click();
  };
  get('print').onclick = () => {
    draw('notice');
    document.documentElement.classList.add('notice-only');
    window.print();
  };
  window.addEventListener('afterprint', () => {
    document.documentElement.classList.remove('notice-only');
    show();
  });
  for (const button of all('[data-words]')) {
    button.onclick = async () => {
      const area = get(button.dataset.words);
      const status = button.nextElementSibling;
      status.textContent = '';
      try {
        await navigator.clipboard.writeText(area.value);
        status.textContent = 'Copied.';
      } catch {
        area.focus();
        area.select();
        status.textContent = 'Copy the selected text using your device’s Copy command.';
      }
    };
  }

  holidays();
  // Coming back to the page, the browser fills the form in again after this has run,
  // so read it afresh. Leave the days alone if somebody is already typing in them.
  window.addEventListener('pageshow', () => { if (!get('days').contains(document.activeElement)) holidays(); });
  // Draw again once our own lettering has arrived.
  const LETTERING = ['400 20px "Instrument Sans"', '700 20px "Instrument Sans"', '400 20px "Dela Gothic One"', '700 20px "Caveat"'];
  if (document.fonts) Promise.all(LETTERING.map((font) => document.fonts.load(font))).then(show, () => {});
})();
