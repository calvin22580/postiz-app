// OURS (2026-12-15): preview eligibility is independent of connector settings.
import { expect, it } from 'vitest';
import { assistantReviewLink, reviewHandle } from './connector.review';
import { canSharePreview, previewThread } from './preview.policy';

const post = (id: string, parentPostId: string | null = null, creationMethod = 'WEB', state = 'DRAFT') =>
  ({ id, parentPostId, creationMethod, state, integration: { providerIdentifier: 'example' } });

it.each(['DRAFT', 'QUEUE', 'ERROR', 'PUBLISHED'])('closes %s assistant previews including direct links to editor replies', state => {
  const root = post('draft', null, 'MCP', state);
  const rows = [root, post('editor', root.id, 'WEB', state), post('reply', 'editor', 'MCP', 'PUBLISHED')];
  expect(canSharePreview(root)).toBe(false);
  for (const row of rows) expect(previewThread(rows, row.id)).toEqual([]);
});

it('preserves ordinary previews, stops before assistant content and ignores unrelated roots', () => {
  const root = post('root');
  const reply = post('ordinary', root.id);
  const rows = [root, post('sibling', null, 'MCP'), post('private-branch', root.id, 'MCP'), reply, post('hidden', reply.id, 'MCP'), post('tail', 'hidden')];
  expect(canSharePreview(root)).toBe(true);
  expect(previewThread(rows, root.id)).toEqual([root, reply]);
  expect(previewThread(rows, reply.id)).toEqual([reply]);
  expect(previewThread(rows, 'tail')).toEqual([]);
  expect(previewThread(rows, 'sibling')).toEqual([]);
  expect(previewThread(rows, 'private-branch')).toEqual([]);
  expect(previewThread([...rows].reverse(), root.id)).toEqual([root, reply]);
});

it('keeps ordinary published material shareable up to a published assistant reply', () => {
  const root = post('published', null, 'WEB', 'PUBLISHED');
  const reply = post('sent', root.id, 'WEB', 'PUBLISHED');
  const rows = [root, reply, post('assistant', reply.id, 'MCP', 'PUBLISHED')];
  expect(canSharePreview(root)).toBe(true);
  expect(previewThread(rows, root.id)).toEqual([root, reply]);
  expect(previewThread(rows, reply.id)).toEqual([reply]);
  expect(previewThread(rows, 'assistant')).toEqual([]);
});

it('distinguishes simulated releases from ordinary Sandbox shares', () => {
  const simulated = { ...post('simulation', null, 'MCP', 'PUBLISHED'), integration: { providerIdentifier: 'sandbox' } };
  expect(canSharePreview(simulated)).toBe(false);
  expect(previewThread([simulated], simulated.id)).toEqual([]);
  expect(canSharePreview({ ...simulated, creationMethod: 'WEB' })).toBe(true);
});

it('fails closed on missing or circular ancestry', () => {
  expect(previewThread([post('reply', 'missing')], 'reply')).toEqual([]);
  expect(previewThread([post('first', 'second'), post('second', 'first')], 'first')).toEqual([]);
});

it('uses the exact signed-in review reference when available, otherwise the calendar', () => {
  const env = { OURS_MCP_CONNECTOR: 'true', FRONTEND_URL: '' } as NodeJS.ProcessEnv;
  expect(assistantReviewLink('draft', true, env)).toBe('/connect-claude#draft=' + reviewHandle('draft'));
  expect(assistantReviewLink('draft', false, env)).toBe('/launches');
  expect(assistantReviewLink('draft', true, { ...env, OURS_MCP_CONNECTOR: 'false' })).toBe('/launches');
});
