// OURS (2026-12-16): only the in-memory copy of this fictional calendar changes.
(() => {
  const get = id => document.getElementById(id);
  const dialog = get('writer');
  if (!dialog.showModal) return;

  const weeks = JSON.parse(get('examples').content.textContent);
  const key = new URLSearchParams(location.search).get('example');
  let sample = weeks[Object.hasOwn(weeks, key) ? key : 'restaurants-and-cafes'];
  const calendar = get('calendar');
  const later = get('later').querySelectorAll(':scope > div');
  const row = calendar.querySelector('article');
  const days = Array.from(get('day').options, option => option.text);
  const boxes = Array.from(get('channels').querySelectorAll('input'));
  const channels = Object.fromEntries(boxes.map(box => [box.value, box.parentNode.textContent.trim()]));
  const buttons = Array.from(get('week').querySelectorAll('button'));
  const caption = get('caption');
  let posts;
  let editing;
  let edited = false;
  let moved = false;
  const kept = new Map(); // edited months and the last post changed, for when somebody comes back to one
  let guide; // the month of a guide that isn't one of the homepage's businesses

  function render(message, selected) {
    calendar.replaceChildren();
    later.forEach(week => week.replaceChildren());
    buttons.forEach((button, day) => {
      const count = posts.filter(post => post.day === day).length;
      button.querySelector('b').textContent = count || '+';
      button.classList.toggle('occupied', count > 0);
      button.setAttribute('aria-label', days[day].slice(0, 3) + ' ' + count + (count === 1 ? ' post' : ' posts') + '. Add a post on ' + days[day]);
    });
    posts.sort((a, b) => (a.week || 0) - (b.week || 0) || a.day - b.day || a.time.localeCompare(b.time));
    for (const post of posts) {
      const card = row.cloneNode(true);
      const [slot, network] = card.querySelectorAll('span');
      const thumbnail = card.querySelector('.thumbnail');
      const edit = card.querySelector('button');
      card.style.setProperty('--day', post.day + 1);
      if (post.art) thumbnail.src = post.art;
      else thumbnail.remove();
      card.classList.toggle('words', !post.art);
      slot.firstChild.textContent = days[post.day].slice(0, 3) + ' · ';
      slot.lastChild.textContent = post.time;
      card.querySelector('h3 img').src = '/platforms/large/' + post.channel + '.png';
      network.textContent = channels[post.channel];
      const rest = document.createElement('span');
      rest.textContent = post.copy.slice(post.cut ?? post.copy.length);
      card.querySelector('p').replaceChildren(post.copy.slice(0, post.cut), rest);
      edit.hidden = false;
      edit.setAttribute('aria-label', 'Edit ' + (post.week ? 'week ' + (post.week + 1) + ' ' : '') + days[post.day] + ' ' + post.time + ' ' + network.textContent + ' post');
      edit.onclick = () => openEditor(post, post.day);
      (post.week ? later[post.week - 1] : calendar).append(card);
      if (post === selected) {
        card.classList.add('changed');
        edit.focus();
      }
    }
    if (!calendar.children.length) {
      const empty = document.createElement('p');
      empty.textContent = 'This week is empty. Pick a day to add a post.';
      calendar.append(empty);
    }
    get('reset').hidden = !edited;
    // Some examples only have a first week.
    const whole = get('whole');
    if (whole) whole.hidden = !posts.some(({ week }) => week);
    const said = document.createElement('span');
    said.textContent = message;
    get('feedback').replaceChildren(...(message ? [said] : []));
  }

  function openEditor(post, day, week = 0) {
    editing = post;
    get('edit-title').textContent = post ? 'Edit post' : 'Add a post';
    get('remove').hidden = !post;
    get('schedule').textContent = post ? 'Save in demo' : 'Schedule in demo';
    caption.value = post?.copy ?? '';
    caption.removeAttribute('aria-invalid');
    get('no-text').textContent = '';
    for (const box of boxes) box.checked = box.value === (post?.channel ?? sample.posts[0].channel);
    get('channels').onchange();
    get('in-week').value = post?.week ?? week;
    get('day').value = day;
    get('time').value = post?.time ?? '09:00';
    dialog.showModal();
    dialog.scrollTop = 0;
    caption.focus();
  }

  // A small screen starts with the first week (home.css).
  function unfold() {
    get('later').classList.remove('folded');
    get('whole')?.remove();
  }

  // trade.js shows one of the example's own posts beside the calendar.
  const restore = () => dispatchEvent(new CustomEvent(sample === guide ? 'month' : 'restored', { detail: { key, posts: sample.posts } }));

  function show(message) {
    edited = kept.has(sample);
    posts = kept.get(sample)?.posts ?? sample.posts.slice();
    get('business').textContent = sample.name;
    render(message);
    if (sample === guide) restore();
    if (edited) preview();
  }

  // The post beside an edited month is the last one changed, or one that is left.
  function preview() {
    const detail = kept.get(sample).latest ?? posts[0];
    dispatchEvent(new CustomEvent(detail ? 'posted' : 'emptied', { detail }));
  }

  function keep(latest) {
    edited = true;
    kept.set(sample, { posts, latest });
    preview();
  }

  caption.oninput = () => {
    caption.removeAttribute('aria-invalid');
    get('no-text').textContent = '';
  };
  get('channels').onchange = () => {
    get('error').textContent = '';
    get('media').hidden = !boxes.some(box => box.checked && box.value === 'instagram');
  };
  get('schedule').onclick = () => {
    const copy = caption.value.trim();
    if (!copy) {
      caption.setAttribute('aria-invalid', 'true');
      get('no-text').textContent = 'Add some text for your post.';
      caption.focus();
      return;
    }
    const ticked = boxes.filter(box => box.checked).map(box => box.value);
    if (!ticked.length) {
      get('error').textContent = 'Tick at least one account.';
      boxes[0].focus();
      get('error').scrollIntoView({ block: 'nearest' });
      return;
    }
    if (!get('time').reportValidity()) return;
    const week = Number(get('in-week').value);
    const day = Number(get('day').value);
    const time = get('time').value;
    // Each account gets a post of its own, as it does in Kanosena.
    const added = ticked.map(channel => ({ ...editing, week, day, time, channel, copy, cut: copy === editing?.copy ? editing.cut : undefined }));
    posts = posts.filter(old => old !== editing).concat(added);
    keep(added[0]);
    dialog.close();
    if (week) unfold();
    const names = ticked.map(channel => channels[channel]);
    const last = names.pop();
    render('Demo only · ' + (names.length ? names.join(', ') + ' and ' + last + ' posts' : last + ' post') + ' scheduled for ' + days[day] + (week ? ' in week ' + (week + 1) : '') + ' at ' + time + '.', added[0]);
  };
  get('cancel').onclick = () => dialog.close();
  get('remove').onclick = () => {
    posts = posts.filter(post => post !== editing);
    keep();
    dialog.close();
    render('Post removed from the demo.');
    get('add').focus();
  };
  // An empty day opens the same box as the button at the top of its column.
  [calendar, ...later].forEach((week, at) => {
    week.addEventListener('click', ({ target, clientX }) => {
      const { left, width } = week.getBoundingClientRect();
      if (target === week && getComputedStyle(week).display === 'grid') openEditor(null, Math.min(6, Math.floor((clientX - left) / width * 7)), at);
    });
  });
  buttons.forEach((button, day) => { button.onclick = () => openEditor(null, day); });
  get('add').onclick = () => openEditor(null, 0);
  get('later').classList.add('folded');
  get('whole').onclick = () => {
    unfold();
    get('later').querySelector('button').focus();
  };
  get('reset').onclick = () => {
    kept.delete(sample);
    if (guide && !moved) sample = guide;
    show('Example month restored.');
    if (sample !== guide) restore();
    get('add').focus();
  };
  // trade.js shows another trade's week. An open post is only replaced when the visitor picked it.
  addEventListener('trade', ({ detail }) => {
    if (dialog.open && !detail.picked) return;
    moved = true;
    sample = weeks[detail.slug];
    show('');
  });
  for (const id of ['week', 'add', 'instructions', 'how-to']) get(id).hidden = false;
  show('');

  if (key && !Object.hasOwn(weeks, key)) {
    fetch('/examples.json').then(response => response.json()).then(months => {
      if (moved || !Object.hasOwn(months, key)) return;
      // an open post or an edit stays; "Reset month" then shows the guide's month
      const busy = edited || dialog.open;
      guide = months[key];
      const open = () => {
        sample = guide;
        show('');
      };
      if (!busy) open();
      else dialog.addEventListener('close', () => {
        if (edited || moved || sample === guide) return;
        open();
        get('add').focus(); // the post it was opened from has gone
      }, { once: true });
    }).catch(() => {});
  }
})();
