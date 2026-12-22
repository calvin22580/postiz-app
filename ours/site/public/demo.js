// OURS (2026-12-16): only the in-memory copy of this fictional calendar changes.
(() => {
  const get = id => document.getElementById(id);
  const dialog = get('writer');
  if (!dialog.showModal) return;

  const weeks = JSON.parse(get('examples').content.textContent);
  const key = new URLSearchParams(location.search).get('example');
  let sample = weeks[Object.hasOwn(weeks, key) ? key : 'restaurants-and-cafes'];
  const calendar = get('calendar');
  const row = calendar.querySelector('article');
  const days = Array.from(get('day').options, option => option.text);
  const channels = Object.fromEntries(Array.from(get('channel').options, option => [option.value, option.text]));
  const buttons = Array.from(get('week').querySelectorAll('button'));
  const caption = get('caption');
  let posts;
  let editing;
  let edited = false;

  function render(message, selected) {
    calendar.replaceChildren();
    buttons.forEach((button, day) => {
      const count = posts.filter(post => post.day === day).length;
      button.querySelector('b').textContent = count || '+';
      button.classList.toggle('occupied', count > 0);
      button.setAttribute('aria-label', days[day] + ', ' + count + (count === 1 ? ' post' : ' posts') + '. Add a post');
    });
    posts.sort((a, b) => a.day - b.day || a.time.localeCompare(b.time));
    for (const post of posts) {
      const card = row.cloneNode(true);
      const [slot, network] = card.querySelectorAll('span');
      const thumbnail = card.querySelector('.thumbnail');
      const edit = card.querySelector('button');
      card.style.setProperty('--day', post.day + 1);
      if (post.art) thumbnail.src = post.art;
      else thumbnail.remove();
      slot.textContent = days[post.day].slice(0, 3) + ' · ' + post.time;
      card.querySelector('h4 img').src = '/platforms/' + post.channel + '.png';
      network.textContent = channels[post.channel];
      card.querySelector('p').textContent = post.copy;
      edit.hidden = false;
      edit.setAttribute('aria-label', 'Edit ' + days[post.day] + ' ' + post.time + ' ' + network.textContent + ' post');
      edit.onclick = () => openEditor(post, post.day);
      calendar.append(card);
      if (post === selected) {
        card.classList.add('changed');
        edit.focus();
      }
    }
    if (!posts.length) calendar.textContent = 'Your week is empty. Pick a day to add a post.';
    get('feedback').textContent = message;
  }

  function openEditor(post, day) {
    editing = post;
    get('edit-title').textContent = post ? 'Edit post' : 'Add a post';
    get('remove').hidden = !post;
    caption.value = post?.copy ?? '';
    caption.removeAttribute('aria-invalid');
    get('error').textContent = '';
    get('channel').value = post?.channel ?? sample.posts[0].channel;
    get('channel').onchange();
    get('day').value = day;
    get('time').value = post?.time ?? '09:00';
    dialog.showModal();
    dialog.scrollTop = 0;
    caption.focus();
  }

  function reset(message) {
    edited = false;
    posts = sample.posts.slice();
    get('business').textContent = sample.name;
    render(message);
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
    const day = Number(get('day').value);
    const time = get('time').value;
    const channel = get('channel').value;
    const post = { ...editing, day, time, channel, copy };
    if (editing) posts.splice(posts.indexOf(editing), 1);
    posts.push(post);
    edited = true;
    dialog.close();
    render('Demo only · ' + channels[channel] + ' post scheduled for ' + days[day] + ' at ' + time + '.', post);
  };
  get('cancel').onclick = () => dialog.close();
  get('remove').onclick = () => {
    posts.splice(posts.indexOf(editing), 1);
    edited = true;
    dialog.close();
    render('Post removed from the demo.');
    get('add').focus();
  };
  buttons.forEach((button, day) => { button.onclick = () => openEditor(null, day); });
  get('add').onclick = () => openEditor(null, 0);
  get('reset').onclick = () => reset('Example week restored.');
  // trade.js shows another trade's week. Edits are only replaced when the visitor picked it.
  addEventListener('trade', ({ detail }) => {
    if (edited && !detail.picked) return;
    sample = weeks[detail.slug];
    reset('');
  });
  for (const id of ['week', 'add', 'reset', 'instructions']) get(id).hidden = false;
  reset('');
})();
