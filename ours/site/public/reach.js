// OURS (2026-12-25): the homepage sum of how often, times how many accounts.
// The page already shows five posts a week on five accounts without this script.
(() => {
  const section = document.getElementById('reach');
  const grid = section.querySelector('.grid');
  const rows = Array.from(grid.querySelectorAll('div'));
  const further = document.getElementById('further'); // only there with the bigger plans
  const picked = name => Number(section.querySelector(`[name=${name}]:checked`).value);

  function draw() {
    const written = picked('pace') * 4;
    const places = picked('places');
    document.getElementById('written').textContent = written;
    document.getElementById('shown').textContent = (written * places).toLocaleString('en-GB');
    grid.dataset.pace = picked('pace');
    rows.forEach((row, i) => row.classList.toggle('off', i >= places));
    if (!further) return;
    further.hidden = places <= rows.length;
    further.textContent = `and ${places - rows.length} more accounts`;
  }

  section.addEventListener('change', draw);
  // Coming back to the page, a browser brings back the last choice after this script has run.
  addEventListener('pageshow', draw);
})();
