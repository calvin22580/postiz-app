// OURS (2026-12-28): an advert for one trade opens its page on that trade's
// example: /start/facebook/?for=salons (the words are in pages/photo-story.mjs).
{
  const pick = [...document.querySelectorAll('[name=job]')].find((job) => job.value === new URLSearchParams(location.search).get('for'));
  if (pick) {
    pick.checked = true;
    pick.dispatchEvent(new Event('change'));
    // its own row only: the page must not move
    const row = pick.closest('.picks');
    row.scrollLeft = pick.parentElement.offsetLeft - row.offsetLeft - 12;
  }
}
