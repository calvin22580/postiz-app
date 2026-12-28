// OURS: the fingerprint (SHA-256, in hex) stored with an uploaded file. Upstream
// works it out in JavaScript, which froze a phone for about six seconds on a
// 60 MB video before the upload began. The browser's own takes a tenth of that
// and leaves the page free.
export const fileHashOf = async (bytes: ArrayBuffer) =>
  Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), (byte) =>
    byte.toString(16).padStart(2, '0')
  ).join('');
