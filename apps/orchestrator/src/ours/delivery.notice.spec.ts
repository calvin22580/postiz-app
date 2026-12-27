import { expect, it } from 'vitest';
import { deliveryNotice } from './delivery.notice';

// The upstream workflows' own words, which can't be changed there.
it.each([
  ["We couldn't post to linkedin-page for Shop", "We couldn't post to LinkedIn for Shop"],
  ["We couldn't confirm your post on Linkedin-page", "We couldn't confirm your post on LinkedIn"],
  ['Error posting comments on youtube for Shop', 'Error posting comments on YouTube for Shop'],
  ['An error occurred while posting on gmb: Your gmb photo is too small', 'An error occurred while posting on Google Business Profile: Your gmb photo is too small'],
  ['Your post has been published on Linkedin-page at https://www.linkedin.com/feed/update/1', 'Your post has been published on LinkedIn at https://www.linkedin.com/feed/update/1'],
  ['A note about your post on Tiktok', 'A note about your post on TikTok'],
])('names the platform in “%s”', (from, to) => {
  expect(deliveryNotice(from, from, 'info')).toEqual({ subject: to, message: to });
});

it.each([
  'Your post has been published on Google Business Profile at https://example.com/1',
  'Your post has been published on Dev.to',
  'Your post didn’t go out on LinkedIn (linkedin-page shop)',
  'Look at the channel first.',
])('leaves “%s” as it is', (text) => {
  expect(deliveryNotice(text, text, 'success')).toEqual({ subject: text, message: text });
});
