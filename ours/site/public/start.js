// OURS (2026-12-27): the page our ChatGPT advert opens. A visitor pastes a post
// and sees it in a week. Their words are never stored and never leave the page.
(() => {
  const get = id => document.getElementById(id);
  const words = get('words');
  const said = get('said');
  const rows = [...get('week').children].map(row => row.querySelector('ul'));
  const days = [...document.querySelectorAll('[name=day]')];
  const names = days.map(day => day.parentNode.querySelector('.full').textContent);
  const card = get('week').querySelector('ul li');

  const refuse = message => {
    words.setAttribute('aria-invalid', 'true');
    said.textContent = message;
    words.focus();
  };
  // A whole week from a chat has lines that start with a day or a number. So can
  // one post, such as opening hours, so we only ask, and a second press adds it.
  const several = copy => copy.split('\n')
    .filter(line => /^\W*(?:(?:mon|tue|tues|wed|wednes|thu|thurs|fri|sat|satur|sun)(?:day)?\b|(?:day|post|caption)\s*\d|\d\W*[.):])/i.test(line)).length > 1;
  let asked = '';

  words.oninput = () => {
    if (words.hasAttribute('aria-invalid')) said.textContent = '';
    words.removeAttribute('aria-invalid');
  };
  get('put').onclick = () => {
    const copy = words.value.trim();
    if (!copy) return refuse('Add some text for your post.');
    if (copy.length > 2200) return refuse('That’s over 2,200 characters, the most Instagram takes. Try a shorter one.');
    if (several(copy) && copy !== asked) {
      asked = copy;
      return refuse('That looks like more than one post. Try the first one here. In Kanosena you can paste the whole list. If it is one post, press the button again.');
    }
    words.oninput();
    if (!get('time').reportValidity()) return;
    const day = days.findIndex(({ checked }) => checked);
    const time = get('time').value;
    const post = card.cloneNode(true);
    post.className = 'yours';
    post.querySelector('.photo').remove();
    const slot = post.querySelector('span');
    slot.firstChild.data = time + ' ';
    slot.nextSibling.data = ' ' + copy;
    post.dataset.time = time;
    const next = [...rows[day].children].find(other => (other.dataset.time ?? other.querySelector('span').textContent.trim()) > time);
    rows[day].insertBefore(post, next ?? null);
    said.textContent = 'Added to ' + names[day] + ' at ' + time + '. In Kanosena you’d add a photo, then choose Schedule.';
    get('next').hidden = false;
    post.scrollIntoView?.({ block: 'nearest' });
    words.value = '';
    get('put').textContent = 'Add another';
    // The next one goes on the next free day, or the next day once they all have a post.
    const order = rows.map((_, at) => (day + 1 + at) % 7);
    days[order.find(at => !rows[at].children.length) ?? order[0]].checked = true;
  };
  words.closest('.words').hidden = false;
})();
