// OURS: the API reference is not served to visitors.
import { describe, expect, it } from 'vitest';
import { isHiddenPath, notFound } from '../src/hidden.paths';

const at = (path: string) => new Request(`https://app.kanosena.com${path}`);

describe('hidden paths', () => {
  it('hides the API reference in every spelling the app would answer', () => {
    for (const path of [
      '/api/docs', '/api/docs/', '/api/docs-json', '/api/docs-yaml', '/api/docs/swagger-ui.css',
      '/api/DOCS', '/api/Docs-Json', '/api/%64ocs', '/api//docs', '//api/docs', '/api/x/../docs', '/api/docs?x=1',
    ]) {
      expect(isHiddenPath(at(path)), path).toBe(true);
    }
  });

  it('leaves everything else alone', () => {
    for (const path of ['/', '/api/user/self', '/api/public/v1/posts', '/docs', '/launches', '/api/%zz', '/_next/static/chunks/a.js']) {
      expect(isHiddenPath(at(path)), path).toBe(false);
    }
  });

  it('answers a plain, uncached not found', async () => {
    const res = notFound();
    expect(res.status).toBe(404);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    expect(await res.text()).toBe('Not found');
  });
});
