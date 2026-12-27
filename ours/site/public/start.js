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

  words.oninput = () => words.removeAttribute('aria-invalid');
  get('put').onclick = () => {
    const copy = words.value.trim();
    if (!copy) {
      words.setAttribute('aria-invalid', 'true');
      said.textContent = 'Add some text for your post.';
      words.focus();
      return;
    }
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
    // The next one goes on the next free day.
    const free = rows.findIndex((row, at) => at > day && !row.children.length);
    if (free > 0) days[free].checked = true;
  };

  // The film plays once when it comes into view, unless the visitor's device asks for less motion.
  const film = document.querySelector('video');
  if (film && window.IntersectionObserver && !matchMedia('(prefers-reduced-motion:reduce)').matches) {
    const seen = new IntersectionObserver(([{ isIntersecting }]) => {
      if (!isIntersecting) return;
      seen.disconnect();
      film.play().catch(() => {});
    }, { threshold: .5 });
    seen.observe(film);
  }
})();
