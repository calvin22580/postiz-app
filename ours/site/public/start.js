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
  // A whole week from a chat: several parts, each starting with a day or a number.
  const several = copy => copy.length > 2200
    || copy.split(/\n\s*\n/).filter(part => /^\W*(?:(?:mon|tues|wednes|thurs|fri|satur|sun)day\b|(?:day|post)\s*\d|\d\W*[.):])/i.test(part)).length > 1;

  words.oninput = () => {
    if (words.hasAttribute('aria-invalid')) said.textContent = '';
    words.removeAttribute('aria-invalid');
  };
  get('put').onclick = () => {
    const copy = words.value.trim();
    if (!copy) return refuse('Add some text for your post.');
    if (several(copy)) return refuse('That looks like more than one post. You add them one at a time, so try the first.');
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
