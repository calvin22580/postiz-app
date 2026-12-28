// OURS (2026-12-24): lays a safe zone template over a picture the visitor picks
// on /guides/instagram-safe-zones/. The picture is read in the browser and never
// leaves the device. Without this file the page still shows the template.
(() => {
  const get = (id) => document.getElementById(id);
  const input = get('picture');
  const yours = get('yours');
  const zones = document.querySelectorAll('[data-zone]');
  const say = (text) => { get('shape').textContent = text; };

  document.querySelector('.controls').hidden = false;

  input.onchange = () => {
    const [file] = input.files;
    yours.hidden = true;
    say('');
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => { yours.src = reader.result; };
    reader.onerror = () => say('That file couldn’t be read. Try a JPG or PNG.');
    reader.readAsDataURL(file);
  };
  yours.onload = () => {
    yours.hidden = false;
    yours.alt = 'Your picture';
    const { naturalWidth: width, naturalHeight: height } = yours;
    // A picture of any other shape is cropped to fill the screen, as the preview does.
    const right = Math.abs(width / height - 9 / 16) < 0.002;
    say(`${width} × ${height} pixels. ${right ? 'That’s the right shape.' : 'It isn’t 9:16. We’ve cropped it to fill the screen here, but Instagram may show it differently.'}`);
  };
  yours.onerror = () => {
    yours.hidden = true;
    say('That file couldn’t be opened as a picture. Try a JPG or PNG.');
  };
  for (const choice of document.querySelectorAll('input[name=zone]')) {
    choice.onchange = () => { for (const zone of zones) zone.hidden = zone.dataset.zone !== choice.value; };
  }
})();
