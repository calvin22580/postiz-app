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
  let at = 0; // the business picked, or next to show
  let shown = 0; // the one on the page, or -1 for a guide's month
  let picking = false;
  let runs = 0;
  let timer;
  let left;
  let swap;

  const load = trade => trade.posts.map(post => {
    const image = new Image();
    image.src = post.photo;
    return image.decode?.().catch(() => {});
  });

  const press = () => chips.forEach((chip, i) => chip.setAttribute('aria-pressed', i === at));

  function fill(box, post) {
    const photo = box.querySelector('.photo');
    // Clear the last business's picture first, in case the new one is slow to come.
    photo.removeAttribute('src');
    if (post.photo) photo.src = post.photo;
    photo.alt = post.alt;
    box.querySelector('.copy').textContent = post.copy;
  }

  function open(post, copy) {
    fill(opened, { ...post, copy });
    opened.querySelector('.photo').hidden = !post.photo;
    opened.querySelector('.slot').textContent = post.when;
    const icon = opened.querySelector('.when img');
    icon.src = '/platforms/' + post.channel + '.png';
    icon.alt = Array.from(get('channel').options).find(({ value }) => value === post.channel).text;
  }

  function draw() {
    const { word, business, guide, posts } = all[at];
    get('word').textContent = word;
    get('guide').href = guide || '/social-media-for/';
    get('guide').textContent = guide ? 'Read the guide for ' + word : 'See our guides by trade';
    open(posts[1], posts[1].words);
    for (const mock of mocks) {
      fill(mock, posts[0]);
      mock.querySelector('.business').textContent = business;
      mock.querySelector('.initial').textContent = business.replace('Example ', '')[0].toUpperCase();
    }
  }

  function settle() {
    fading.forEach(part => part.classList.remove('fading'));
    get('try').inert = false;
  }

  async function show(index, picked) {
    const run = ++runs;
    at = index;
    picking = picked;
    if (at >= SHORT) showAll();
    press();
    const row = get('pick');
    row.scrollTo?.({ left: chips[at].offsetLeft - row.offsetLeft - 20, behavior: calm.matches ? 'auto' : 'smooth' });
    // The month is about to be replaced, so nobody should start editing it.
    get('try').inert = picked;
    clearTimeout(swap);
    const pictures = load(all[at]);
    if (!calm.matches) {
      fading.forEach(part => part.classList.add('fading'));
      pictures.push(new Promise(done => { swap = setTimeout(done, 200); }));
    }
    await Promise.race([Promise.all(pictures), new Promise(done => { setTimeout(done, 1500); })]);
    if (run !== runs) return;
    draw();
    shown = at;
    // demo.js puts the same business's month in the calendar.
    dispatchEvent(new CustomEvent('trade', { detail: { slug: all[at].slug, picked } }));
    settle();
  }

  function play(turns) {
    clearInterval(timer);
    left = turns;
    timer = setInterval(() => {
      if (document.hidden || opened.getBoundingClientRect().bottom < 0) return;
      left -= 1;
      if (left) load(all[(at + 2) % all.length]);
      show((at + 1) % all.length, false);
      if (!left) rest();
    }, 3600);
    get('pause').textContent = 'Pause examples';
  }

  function rest() {
    clearInterval(timer);
    timer = undefined;
    get('pause').textContent = 'Play examples';
  }

  // Also calls off a change that is still on its way, unless the visitor asked for it.
  function stop() {
    rest();
    if (at === shown || picking) return;
    runs += 1;
    at = shown;
    press();
    settle();
  }

  chips.forEach((chip, i) => { chip.onclick = () => { stop(); show(i, true); }; });
  get('pause').onclick = () => (timer ? stop() : play(all.length));
  get('try').addEventListener('click', stop);
  // Nothing should move under a finger, a pointer or the keyboard.
  const hero = document.querySelector('.hero');
  for (const type of ['pointerdown', 'focusin']) {
    hero.addEventListener(type, ({ target }) => { if (target !== get('pause')) stop(); });
  }
  for (const part of [get('pick'), get('try'), document.querySelector('.opened')]) part.addEventListener('pointerenter', stop);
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

  // demo.js opened the month of a guide that isn't one of the businesses here.
  addEventListener('month', ({ detail: { key, posts } }) => {
    const post = posts.find(({ art }) => art) || posts[0];
    const day = get('day').options[post.day].text;
    if (at === shown) at = -1;
    shown = -1;
    press();
    get('word').textContent = 'your business';
    open({ ...post, photo: post.art, alt: '', when: day + ' ' + post.time }, post.copy);
    const channel = Array.from(get('channel').options).some(({ value }) => value === key);
    get('guide').href = (channel ? '/channels/' : '/social-media-for/') + key + '/';
    get('guide').textContent = 'Back to the guide';
  });

  // A guide's link opens its own example week, so leave that one in place.
  const linked = all.findIndex(({ slug }) => slug === key);
  if (linked > 0) {
    at = linked;
    shown = linked;
    if (at >= SHORT) showAll();
    press();
    draw();
  }
  if (key || calm.matches) stop();
  else play(5);
})();
