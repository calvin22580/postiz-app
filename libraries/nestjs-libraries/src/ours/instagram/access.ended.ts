// OURS (2026-12-24): Instagram access that is over. Upstream read all but one of
// these answers (code 190) as missing permissions, so every post failed while the
// channel looked healthy. Reported like this, the channel asks to be reconnected
// and the owner is told, as with Facebook.
// https://developers.facebook.com/docs/graph-api/guides/error-handling/
// No subcode, 458 app removed, 460 password changed, 463 expired, 467 no longer
// valid. Not 459, 464 or 492: a new sign-in here doesn't put those right.
const ENDED = ['458', '460', '463', '467'];

export function accessEnded(body: string) {
  // the quotes are escaped in an error that was written out as text twice
  if (!/"code\\*":\s*190\b/.test(body)) return;
  const subcode = body.match(/error_subcode\\*":\s*(\d+)/)?.[1];
  if (subcode && !ENDED.includes(subcode)) return;
  return {
    type: 'refresh-token' as const,
    value: 'Instagram access has expired or been removed, please reconnect this channel',
  };
}
