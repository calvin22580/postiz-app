// OURS (2026-12-17): one request only. No redirect, retry dispatcher, token
// refresh or second POST without the preset, even after an HTTP error.
import { request } from 'node:https';
import { META_GRAPH_API_VERSION } from '@gitroom/nestjs-libraries/integrations/social/facebook.provider';

export function sendPageRequest(page: string, token: string, body: string, photo = false) {
  return new Promise<unknown>((resolve, reject) => {
    const req = request(
      {
        hostname: 'graph.facebook.com',
        path: `/${META_GRAPH_API_VERSION}/${page}/${photo ? 'photos' : 'feed?fields=id,permalink_url'}`,
        method: 'POST',
        agent: false,
        signal: AbortSignal.timeout(30_000),
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(body),
        },
      },
      (res) => {
        const chunks: Buffer[] = [];
        let bytes = 0;
        res.on('error', reject);
        res.on('data', (chunk: Buffer) => {
          bytes += chunk.length;
          if (bytes > 64 * 1024) {
            res.destroy(new Error('Oversized receipt'));
            return;
          }
          chunks.push(chunk);
        });
        res.on('end', () => {
          if (!res.complete || res.statusCode !== 200) {
            reject(new Error('Unconfirmed response'));
            return;
          }
          try {
            resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
          } catch (err) {
            reject(err);
          }
        });
      }
    );
    req.on('error', reject);
    req.end(body);
  });
}
