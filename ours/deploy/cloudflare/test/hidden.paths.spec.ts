// OURS: the API reference is not served to visitors, read the way the
// container's nginx reads a path.
import { describe, expect, it } from 'vitest';
import { containerPath, containerUrl, isHiddenPath, normalisePath, notFound } from '../src/hidden.paths';

const at = (path: string, method = 'GET') => new Request(`https://app.kanosena.com${path}`, { method });

describe('hidden paths', () => {
  it('hides the API reference in every spelling nginx and Express would answer', () => {
    for (const path of [
      '/api/docs', '/api/docs/', '/api/docs-json', '/api/docs-yaml', '/api/docs/swagger-ui.css', '/api/docs?x=1',
      '/api/DOCS', '/api/Docs-Json', '/api/%64ocs', '/%61pi/docs', '/api//docs', '//api/docs', '/api/%2fdocs', '/api%2fdocs',
      // dot segments hidden behind an encoded slash, which the URL parser leaves alone
      '/api/.%2fdocs', '/api/.%2fdocs-json', '/api/x/..%2fdocs', '/api/x%2f..%2fdocs', '/api/..%2fapi/docs',
      '/x/..%2fapi/docs', '/_next/static/..%2f..%2fapi/docs',
      // bytes that are not UTF-8
      '/api/%ff%2f..%2fdocs', '/api/%64ocs%2f%ff%2f..', '/api/%64ocs-json%2f%ff%2f..',
      // an encoded # or ? is part of the path for nginx
      '/api/%23%2f..%2fdocs', '/api/%3f%2f..%2fdocs',
    ]) {
      expect(isHiddenPath(at(path)), path).toBe(true);
    }
  });

  it('hides the health counts our alerts read', () => {
    for (const path of ['/api/ours/health', '/api/ours/health/', '/api/ours/health?since=x', '/api/OURS//Health', '/api/x/..%2fours/health'])
      expect(isHiddenPath(at(path)), path).toBe(true);
    expect(isHiddenPath(at('/api/ours/plan'))).toBe(false);
  });

  it('hides it for every method', () => {
    for (const method of ['HEAD', 'OPTIONS', 'POST']) expect(isHiddenPath(at('/api/docs', method)), method).toBe(true);
  });

  it('leaves everything else alone', () => {
    for (const path of [
      '/', '/api/user/self', '/api/public/v1/posts', '/docs', '/launches', '/api/%zz', '/_next/static/chunks/a.js',
      '/api/connector', '/api/oauth/register', '/api/documents', '/api/docsearch',
      '/.well-known/oauth-authorization-server', '/.well-known/oauth-protected-resource/api/connector',
      '/.well-known/openai-apps-challenge',
    ]) {
      expect(isHiddenPath(at(path)), path).toBe(false);
    }
  });

  it('answers a plain, uncached not found', async () => {
    const res = notFound();
    expect(res.status).toBe(404);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    expect(res.headers.get('Content-Type')).toBe('text/plain; charset=utf-8');
    expect(await res.text()).toBe('Not found');
  });
});

describe('normalisePath', () => {
  it('decodes every byte, merges slashes and resolves dot segments', () => {
    expect(normalisePath('/a//b/./c/../d')).toBe('/a/b/d');
    expect(normalisePath('/a%2Fb%2f..%2Fc')).toBe('/a/c');
    expect(normalisePath('/../../a')).toBe('/a');
  });
});

describe('containerPath', () => {
  it('moves the discovery documents and domain check under /api', () => {
    expect(containerPath('/.well-known/oauth-authorization-server')).toBe('/api/.well-known/oauth-authorization-server');
    expect(containerPath('/.well-known/oauth-protected-resource/api/connector'))
      .toBe('/api/.well-known/oauth-protected-resource/api/connector');
    expect(containerPath('/.well-known/openai-apps-challenge')).toBe('/api/.well-known/openai-apps-challenge');
  });

  it('gives an owner’s counted link its short address, and nothing else under it', () => {
    expect(containerPath('/go/abc2345')).toBe('/api/ours/go/abc2345');
    expect(containerPath('/go/abc2345/')).toBe('/api/ours/go/abc2345/');
    for (const path of ['/go', '/go/', '/go/abc/x', '/go/abc//', '/go/..', '/go/%2e%2e', '/go/a%2fb', '/gone/abc2345']) {
      expect(containerPath(path), path).toBe(path);
    }
  });

  it('leaves every other path, and any path with dot segments, as it is', () => {
    expect(containerPath('/launches')).toBe('/launches');
    expect(containerPath('/.well-known/openai-apps-challenge/x')).toBe('/.well-known/openai-apps-challenge/x');
    expect(containerPath('/.well-known/oauth-authorization-server/..%2f..%2fuser/self'))
      .toBe('/.well-known/oauth-authorization-server/..%2f..%2fuser/self');
    expect(containerPath('/.well-known/oauth-protected-resource/.%2fx')).toBe('/.well-known/oauth-protected-resource/.%2fx');
  });

  it('so a step out of the discovery documents reaches the site root, never the API reference', () => {
    for (const path of ['/.well-known/oauth-authorization-server/..%2f..%2fdocs', '/.well-known/oauth-protected-resource/..%2f..%2fdocs-json']) {
      expect(normalisePath(containerPath(path)), path).not.toMatch(/^\/api\//);
    }
    // and one written to land under /api is hidden as usual
    expect(isHiddenPath(at('/.well-known/oauth-authorization-server/..%2f..%2fapi/docs'))).toBe(true);
  });
});

describe('containerUrl', () => {
  const url = (path: string) => containerUrl(new URL(`https://app.kanosena.com${path}`));

  it('keeps a path that starts with "//" as a path, on our own host', () => {
    for (const path of ['//x/api/docs', '///x/api/docs', '/\\x/api/docs', '//']) {
      const target = url(path);
      expect(target.host, path).toBe('app.kanosena.com');
      expect(target.pathname.startsWith('//'), path).toBe(true);
      expect(normalisePath(target.pathname).startsWith('/api/'), path).toBe(false);
    }
  });

  it('moves the discovery documents under /api and keeps the query', () => {
    expect(url('/.well-known/oauth-authorization-server?a=1').href)
      .toBe('http://app.kanosena.com/api/.well-known/oauth-authorization-server?a=1');
    expect(url('/launches?week=1').href).toBe('http://app.kanosena.com/launches?week=1');
  });
});
