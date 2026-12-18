// OURS (2026-12-17): exercise the transport without a network connection.
import { EventEmitter } from 'node:events';
import { it, expect, vi } from 'vitest';
import { sendPageRequest } from './facebook.feed';

const request = vi.hoisted(() => vi.fn());
vi.mock('node:https', async (importOriginal) => ({
  ...(await importOriginal<typeof import('node:https')>()),
  request,
}));

it.each([200, 307, 400, 421, 429, 500, 503, 0])(
  'one Page request for HTTP status %i (0 = reset)',
  async (statusCode) => {
    const body = JSON.stringify({
      message: 'Sample £',
      text_format_preset_id: '12',
      published: true,
    });
    const reply = { id: '123_456', permalink_url: 'https://www.facebook.com/123/posts/456' };
    const end = vi.fn();
    request.mockReset().mockImplementation((_options, callback) => {
      const req = Object.assign(new EventEmitter(), { end });
      end.mockImplementation(() => {
        if (statusCode === 0) return req.emit('error', new Error('lost acknowledgement'));
        const res = Object.assign(new EventEmitter(), { statusCode, complete: true });
        callback(res);
        res.emit('data', Buffer.from(JSON.stringify(reply)));
        res.emit('end');
      });
      return req;
    });
    const result = sendPageRequest('123', 'fictional', body);
    if (statusCode === 200) await expect(result).resolves.toEqual(reply);
    else await expect(result).rejects.toThrow();
    expect(request).toHaveBeenCalledTimes(1);
    expect(request.mock.calls[0][0]).toMatchObject({
      method: 'POST',
      hostname: 'graph.facebook.com',
      agent: false,
      path: expect.stringMatching(/^\/v[\d.]+\/123\/feed\?fields=id,permalink_url$/),
      headers: { 'Content-Length': Buffer.byteLength(body) },
    });
    expect(end).toHaveBeenCalledExactlyOnceWith(body);
  }
);

it('uses a single unpublished photo request and refuses to follow a redirect', async () => {
  const body = JSON.stringify({ url: 'https://images.example.invalid/photo.jpg', published: false });
  request.mockReset().mockImplementation((_options, callback) => {
    const req = new EventEmitter();
    return Object.assign(req, { end: () => {
      const res = Object.assign(new EventEmitter(), { statusCode: 307, complete: true });
      callback(res);
      res.emit('end');
    } });
  });
  await expect(sendPageRequest('123', 'fictional', body, true)).rejects.toThrow();
  expect(request).toHaveBeenCalledTimes(1);
  expect(request.mock.calls[0][0]).toMatchObject({
    path: expect.stringMatching(/^\/v[\d.]+\/123\/photos$/), method: 'POST', agent: false,
  });
});
