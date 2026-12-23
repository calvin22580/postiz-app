// OURS (2026-12-22): the headline, example posts, previews and calendar follow one business.
// The page already shows the first one without this script.
(() => {
  const get = id => document.getElementById(id);
  const all = JSON.parse(get('trade-posts').content.textContent);
  const chips = Array.from(get('pick').children);
  const cards = Array.from(document.querySelectorAll('.stack article'));
  const mocks = Array.from(document.querySelectorAll('.mock'));
  const fading = [document.querySelector('.trade'), document.querySelector('.stack'), document.querySelector('.previews')];
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  const key = new URLSearchParams(location.search).get('example');
  let at = 0;
  let timer;
  let left;
  let swap;

  // A phone shows the middle post only, so leave the other two alone.
  const load = trade => trade.posts.filter((post, i) => cards[i].offsetParent).map(post => {
    const image = new Image();
    image.src = post.photo;
    return image.decode?.().catch(() => {});
  });

  function fill(box, post) {
    const photo = box.querySelector('.photo');
    // Clear the last business's picture first, in case the new one is slow to come.
    photo.removeAttribute('src');
    photo.src = post.photo;
    photo.alt = post.alt;
    box.querySelector('.copy').textContent = post.copy;
  }

  function draw() {
    const { word, business, guide, posts } = all[at];
    get('word').textContent = word;
    get('guide').href = guide || '/social-media-for/';
    get('guide').textContent = guide ? 'Read the guide for ' + word : 'See our guides by trade';
    cards.forEach((card, i) => {
      fill(card, posts[i]);
      card.querySelector('.slot').textContent = posts[i].when;
    });
    for (const mock of mocks) {
      fill(mock, posts[1]);
      mock.querySelector('.business').textContent = business;
      mock.querySelector('.initial').textContent = business.replace('Example ', '')[0].toUpperCase();
    }
  }

  async function show(index, picked) {
    at = index;
    chips.forEach((chip, i) => chip.setAttribute('aria-pressed', i === at));
    const row = get('pick');
    row.scrollTo?.({ left: chips[at].offsetLeft - row.offsetLeft - 20, behavior: calm.matches ? 'auto' : 'smooth' });
    dispatchEvent(new CustomEvent('trade', { detail: { slug: all[at].slug, picked } }));
    clearTimeout(swap);
    const pictures = load(all[at]);
    if (!calm.matches) {
      fading.forEach(part => part.classList.add('fading'));
      pictures.push(new Promise(done => { swap = setTimeout(done, 200); }));
    }
    await Promise.race([Promise.all(pictures), new Promise(done => { setTimeout(done, 1500); })]);
    if (index !== at) return;
    draw();
    fading.forEach(part => part.classList.remove('fading'));
  }

  function play(turns) {
    clearInterval(timer);
    left = turns;
    timer = setInterval(() => {
      if (document.hidden || cards[1].getBoundingClientRect().bottom < 0) return;
      left -= 1;
      if (left) load(all[(at + 2) % all.length]);
      show((at + 1) % all.length, false);
      if (!left) stop();
    }, 3600);
    get('pause').textContent = 'Pause examples';
  }

  function stop() {
    clearInterval(timer);
    timer = undefined;
    get('pause').textContent = 'Play examples';
  }

  chips.forEach((chip, i) => { chip.onclick = () => { stop(); show(i, true); }; });
  get('pause').onclick = () => (timer ? stop() : play(all.length));
  get('try').addEventListener('click', stop);
  // Nothing should move under a finger, a pointer or the keyboard.
  const hero = document.querySelector('.hero');
  for (const type of ['pointerdown', 'focusin']) {
    hero.addEventListener(type, ({ target }) => { if (target !== get('pause')) stop(); });
  }
  for (const part of [get('pick'), get('guide')]) part.addEventListener('pointerenter', stop);
  calm.addEventListener('change', () => { if (calm.matches) stop(); });
  get('pick').hidden = false;
  get('pause').hidden = false;

  // A guide's link opens its own example week, so leave that one in place.
  const linked = all.findIndex(({ slug }) => slug === key);
  if (linked > 0) {
    at = linked;
    chips.forEach((chip, i) => chip.setAttribute('aria-pressed', i === at));
    draw();
  }
  if (key || calm.matches) stop();
  else play(5);
})();
