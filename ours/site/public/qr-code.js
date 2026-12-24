// OURS (2026-12-24): draws a QR code and a sign to print from a link the visitor
// types on /guides/facebook-and-instagram-qr-codes/. It all happens in the
// browser, so the link is never sent to us and the code can't expire.
// qrcode-generator.js beside it is version 2.0.4 of that npm package, unchanged.
(() => {
  const get = (id) => document.getElementById(id);
  const link = get('link');
  const canvas = get('code');
  const buttons = document.querySelectorAll('.checker button');
  const EDGE = 4; // the blank squares a scanner needs around the code

  document.querySelector('.controls').hidden = false;

  const read = () => {
    const typed = link.value.trim();
    if (!typed) return null;
    try {
      const url = new URL(/^[a-z][a-z\d+.-]*:/i.test(typed) ? typed : 'https://' + typed);
      return /^https?:$/.test(url.protocol) && url.hostname.includes('.') && !url.username ? url.href : null;
    } catch {
      return null;
    }
  };

  const draw = () => {
    const url = read();
    let code = null;
    if (url) {
      try {
        code = qrcode(0, 'M');
        code.addData(url);
        code.make();
        if (code.getModuleCount() > 77) code = null; // too fine to scan from a small sign
      } catch {
        code = null; // more than a QR code can hold
      }
    }
    canvas.hidden = !code;
    get('sample').hidden = !!code;
    for (const button of buttons) button.disabled = !code;
    get('goes').textContent = code ? url : '';
    get('made').textContent = code ? 'Your code is ready. Scan it with your phone before you print it.'
      : url ? 'That link is too long for a code people can scan. Use a shorter one.'
      : link.value.trim() ? 'That doesn’t look like a web address yet.' : '';
    if (!code) return;
    const squares = code.getModuleCount();
    const size = Math.ceil(1000 / (squares + EDGE * 2));
    canvas.width = canvas.height = size * (squares + EDGE * 2);
    const pen = canvas.getContext('2d');
    pen.fillStyle = '#fff';
    pen.fillRect(0, 0, canvas.width, canvas.height);
    pen.fillStyle = '#000';
    for (let row = 0; row < squares; row++) {
      for (let column = 0; column < squares; column++) {
        if (code.isDark(row, column)) pen.fillRect((column + EDGE) * size, (row + EDGE) * size, size, size);
      }
    }
  };

  link.oninput = draw;
  for (const [field, words] of [['words', 'says'], ['business', 'whose']]) {
    get(field).oninput = () => { get(words).textContent = get(field).value; };
    get(words).textContent = get(field).value;
  }
  get('download').onclick = () => {
    const file = document.createElement('a');
    file.download = 'qr-code.png';
    file.href = canvas.toDataURL('image/png');
    file.click();
  };
  get('print').onclick = () => window.print();
  draw(); // a link the browser filled in again after a reload
})();
