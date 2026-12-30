// OURS (2026-12-28): the small list other websites show in a frame, from
// /guides/make-a-dates-calendar/. The end of the address says what to show:
//   #nation=scotland&kinds=environment,food-and-drink&show=5
// A browser never sends the part after the #, so we don't get the choices.
// Anything it doesn't know is left out. It reads the clock and nothing else.
(() => {
  document.documentElement.className = 'wait'; // no flash of the whole year
  const show = () => {
    const asked = new URLSearchParams(location.hash.slice(1));
    const rows = Array.from(document.querySelectorAll('li'));
    const words = (text) => (text || '').split(/[ ,]+/).filter(Boolean);
    const known = (name, wanted) => wanted.filter((word) => rows.some((row) => words(row.dataset[name]).includes(word)));
    const kinds = known('kinds', words(asked.get('kinds')));
    const [nation] = known('nations', words(asked.get('nation')));
    const most = Math.min(Math.max(parseInt(asked.get('show'), 10) || 5, 1), 20);
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/London' }).format(new Date());
    const next = rows.filter(({ dataset }) => dataset.end >= today
      && (!nation || words(dataset.nations).includes(nation))
      && (!kinds.length || words(dataset.kinds).some((kind) => kinds.includes(kind)))).slice(0, most);
    for (const row of rows) row.hidden = !next.includes(row);
    document.querySelector('h1').textContent = 'Upcoming dates';
    document.querySelector('p').hidden = next.length > 0;
    document.documentElement.className = '';
  };
  document.addEventListener('DOMContentLoaded', show);
  window.addEventListener('hashchange', show);
})();
