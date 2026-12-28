// OURS (2026-12-24): "Forgot password" says "we have sent you an email" only
// once the server took the request.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { CONNECTION_LOST, resetNotSent, SERVER_UNAVAILABLE, TOO_MANY_RESETS } from './connection.lost';

const answer = (status: number, body?: object) =>
  Promise.resolve(new Response(body ? JSON.stringify(body) : '<h1>Back soon</h1>', { status }));

it('says what went wrong instead', async () => {
  expect(await resetNotSent(answer(201))).toBeNull();
  expect(await resetNotSent(answer(503))).toBe(SERVER_UNAVAILABLE);
  expect(await resetNotSent(answer(503, { message: 'Service Unavailable', statusCode: 503 }))).toBe(SERVER_UNAVAILABLE);
  const ours = { message: 'We can’t send emails right now.', error: 'Service Unavailable', statusCode: 503 };
  expect(await resetNotSent(answer(503, ours))).toBe(ours.message);
  // no words to show still means it wasn't sent, and never leaves the form waiting
  for (const message of ['', ' ']) expect(await resetNotSent(answer(503, { ...ours, message }))).toBe(SERVER_UNAVAILABLE);
  expect(await resetNotSent(Promise.resolve(new Response('null', { status: 503 })))).toBe(SERVER_UNAVAILABLE);
  expect(await resetNotSent(answer(429))).toBe(TOO_MANY_RESETS);
  expect(await resetNotSent(Promise.reject(new TypeError('Failed to fetch')))).toBe(CONNECTION_LOST);
});

it('is what the form shows', () => {
  const form = readFileSync(join(__dirname, '../../components/auth/forgot.tsx'), 'utf8');
  expect(form).toContain("await resetNotSent(fetchData('/auth/forgot'");
  expect(form).toContain('setState(!refusal)');
});
