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
  const channels = Object.fromEntries(Array.from(get('channel').options, option => [option.value, option.text]));
  const buttons = Array.from(get('week').querySelectorAll('button'));
  const caption = get('caption');
  let posts;
  let editing;
  let edited = false;
  let moved = false;
  const kept = new Map(); // edited months, for when somebody comes back to one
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
      card.querySelector('h3 img').src = '/platforms/' + post.channel + '.png';
      network.textContent = channels[post.channel];
      card.querySelector('p').textContent = post.copy;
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
    // The examples would only move on without the visitor's own month.
    get('pause').hidden = edited;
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
    caption.value = post?.copy ?? '';
    caption.removeAttribute('aria-invalid');
    get('error').textContent = '';
    get('channel').value = post?.channel ?? sample.posts[0].channel;
    get('channel').onchange();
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
    posts = kept.get(sample) ?? sample.posts.slice();
    get('business').textContent = sample.name;
    render(message);
    if (sample === guide) restore();
  }

  function keep() {
    edited = true;
    kept.set(sample, posts);
  }

  caption.oninput = () => {
    caption.removeAttribute('aria-invalid');
    get('error').textContent = '';
  };
  get('channel').onchange = () => {
    get('media').hidden = get('channel').value !== 'instagram';
  };
  get('schedule').onclick = () => {
    const copy = caption.value.trim();
    if (!copy) {
      caption.setAttribute('aria-invalid', 'true');
      get('error').textContent = 'Add some text for your post.';
      caption.focus();
      return;
    }
    if (!get('time').reportValidity()) return;
    const week = Number(get('in-week').value);
    const day = Number(get('day').value);
    const time = get('time').value;
    const channel = get('channel').value;
    const post = { ...editing, week, day, time, channel, copy };
    posts = posts.filter(old => old !== editing);
    posts.push(post);
    keep();
    dialog.close();
    if (week) unfold();
    dispatchEvent(new CustomEvent('posted', { detail: post }));
    render('Demo only · ' + channels[channel] + ' post scheduled for ' + days[day] + (week ? ' in week ' + (week + 1) : '') + ' at ' + time + '.', post);
  };
  get('cancel').onclick = () => dialog.close();
  get('remove').onclick = () => {
    posts = posts.filter(post => post !== editing);
    keep();
    dialog.close();
    render('Post removed from the demo.');
    // The preview moves on to a post that is still there.
    if (posts.length) dispatchEvent(new CustomEvent('posted', { detail: posts[0] }));
    else dispatchEvent(new CustomEvent('emptied'));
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
    show('Example month restored.');
    if (sample !== guide) restore();
    get('add').focus();
  };
  // trade.js shows another trade's week. An open post or an edit is only replaced when the visitor picked it.
  addEventListener('trade', ({ detail }) => {
    if ((edited || dialog.open) && !detail.picked) return;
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
      sample = guide = months[key];
      if (!busy) show('');
    }).catch(() => {});
  }
})();
