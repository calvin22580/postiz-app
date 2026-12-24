// OURS (2026-12-22): the headline, example posts, previews and calendar follow one business.
// The page already shows the first one without this script.
(() => {
  const get = id => document.getElementById(id);
  const all = JSON.parse(get('trade-posts').content.textContent);
  const chips = Array.from(get('pick').children);
  const opened = document.querySelector('.opened article');
  const mocks = Array.from(document.querySelectorAll('.mock'));
  const fading = [document.querySelector('.trade'), get('calendar'), get('later'), opened, document.querySelector('.previews')];
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  const key = new URLSearchParams(location.search).get('example');
  // home.css hides the chips after this many.
  const SHORT = 9;
  let at = 0;
  let timer;
  let left;
  let swap;

  const load = trade => trade.posts.map(post => {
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
    fill(opened, posts[1]);
    opened.querySelector('.slot').textContent = posts[1].when;
    for (const mock of mocks) {
      fill(mock, posts[0]);
      mock.querySelector('.business').textContent = business;
      mock.querySelector('.initial').textContent = business.replace('Example ', '')[0].toUpperCase();
    }
  }

  async function show(index, picked) {
    at = index;
    chips.forEach((chip, i) => chip.setAttribute('aria-pressed', i === at));
    const row = get('pick');
    row.scrollTo?.({ left: chips[at].offsetLeft - row.offsetLeft - 20, behavior: calm.matches ? 'auto' : 'smooth' });
    clearTimeout(swap);
    const pictures = load(all[at]);
    if (!calm.matches) {
      fading.forEach(part => part.classList.add('fading'));
      pictures.push(new Promise(done => { swap = setTimeout(done, 200); }));
    }
    await Promise.race([Promise.all(pictures), new Promise(done => { setTimeout(done, 1500); })]);
    if (index !== at) return;
    draw();
    // demo.js puts the same business's month in the calendar.
    dispatchEvent(new CustomEvent('trade', { detail: { slug: all[at].slug, picked } }));
    fading.forEach(part => part.classList.remove('fading'));
  }

  function play(turns) {
    clearInterval(timer);
    left = turns;
    timer = setInterval(() => {
      if (document.hidden || opened.getBoundingClientRect().bottom < 0) return;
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
  // A wide screen starts with the first few businesses, and the rest behind More.
  function showAll() {
    get('pick').classList.add('all');
    get('more').hidden = true;
  }
  get('more').onclick = () => {
    showAll();
    chips[SHORT].focus();
  };
  get('pick').hidden = false;
  get('more').hidden = false;
  get('pause').hidden = false;

  // A guide's link opens its own example week, so leave that one in place.
  const linked = all.findIndex(({ slug }) => slug === key);
  if (linked > 0) {
    at = linked;
    if (at >= SHORT) showAll();
    chips.forEach((chip, i) => chip.setAttribute('aria-pressed', i === at));
    draw();
  }
  if (key || calm.matches) stop();
  else play(5);
})();
