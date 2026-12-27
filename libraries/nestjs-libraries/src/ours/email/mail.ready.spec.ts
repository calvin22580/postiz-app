// OURS (2026-12-24): whether the email provider is there, checked against real
// SMTP servers on this machine: one that works, one that refuses and one that
// never answers.
import { createServer, type Server, type Socket } from 'node:net';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import nodemailer from 'nodemailer';
import { canSendAgain, forgetMailCheck, mailReady, mailTimeouts } from './mail.ready';

let servers: Server[] = [];
const sockets = new Set<Socket>();
const listen = async (talk: (socket: Socket) => void) => {
  const server = createServer((socket) => {
    sockets.add(socket);
    socket.on('error', () => {});
    talk(socket);
  });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  servers.push(server);
  return (server.address() as { port: number }).port;
};
const smtp = (password = '235 2.7.0 Welcome') => listen((socket) => {
  socket.write('220 ready\r\n');
  socket.on('data', (line) => {
    const command = String(line).slice(0, 4).toUpperCase();
    socket.write(command === 'EHLO' ? '250-hello\r\n250 AUTH PLAIN\r\n' : command === 'AUTH' ? `${password}\r\n` : '221 bye\r\n');
  });
});
const provider = (port: number) => {
  const transporter = nodemailer.createTransport({
    ...mailTimeouts, host: '127.0.0.1', port, secure: false, ignoreTLS: true, auth: { user: 'u', pass: 'p' },
  });
  return { verify: vi.fn(() => transporter.verify()) };
};

// the check has worked once, and its answer is no longer fresh
const worked = async () => {
  await mailReady({ verify: async () => true });
  await vi.waitFor(() => expect(console.log).toHaveBeenCalledTimes(1));
  vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 30_000);
};

beforeEach(() => {
  forgetMailCheck();
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  vi.spyOn(console, 'log').mockImplementation(() => undefined);
});
afterEach(async () => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  sockets.forEach((socket) => socket.destroy());
  sockets.clear();
  await Promise.all(servers.map((server) => new Promise((done) => server.close(done))));
  servers = [];
});

it('is ready when the server lets us sign in, and asks it once for everyone', async () => {
  const mail = provider(await smtp());
  expect(await Promise.all([mailReady(mail), mailReady(mail)])).toEqual([true, true]);
  expect(await mailReady(mail)).toBe(true);
  expect(mail.verify).toHaveBeenCalledTimes(1);
  await vi.waitFor(() => expect(console.log).toHaveBeenCalledTimes(1));
  expect(console.error).not.toHaveBeenCalled();
});

it('refuses nobody, and keeps nobody waiting, while the check has never worked', async () => {
  const mail = provider(await smtp('535 5.7.8 Authentication failed'));
  const now = Date.now();
  for (let time = 1; time <= 3; time++) {
    vi.spyOn(Date, 'now').mockReturnValue(now + time * 15_000);
    expect(await mailReady(mail)).toBe(true);
    await vi.waitFor(() => expect(console.error).toHaveBeenCalledTimes(time));
    expect(await mailReady(mail)).toBe(true);
    expect(mail.verify).toHaveBeenCalledTimes(time);
  }
  let stop = () => {};
  vi.spyOn(Date, 'now').mockReturnValue(now + 4 * 15_000);
  expect(await mailReady({ verify: () => new Promise((_, reject) => { stop = () => reject(new Error('no answer')); }) })).toBe(true);
  stop();
  await vi.waitFor(() => expect(console.error).toHaveBeenCalledTimes(4));
  expect(console.error).toHaveBeenLastCalledWith(expect.stringContaining('nobody is refused'));
  expect(console.log).not.toHaveBeenCalled();
});

it('refuses once the check has worked and then fails, and says in the log when it first worked', async () => {
  const mail = { verify: vi.fn(async () => true) };
  let now = Date.now();
  vi.spyOn(Date, 'now').mockImplementation(() => now);
  const later = async () => { now += 30_000; return mailReady(mail); };
  expect(await mailReady(mail)).toBe(true);
  expect(await later()).toBe(true);
  mail.verify.mockRejectedValueOnce(new Error('refused for me@example.test'));
  expect(await later()).toBe(false);
  expect(await later()).toBe(true);
  expect(vi.mocked(console.log).mock.calls).toEqual([['The email provider answered our check for the first time since the app started.']]);
  expect(vi.mocked(console.error).mock.calls).toEqual([[expect.stringContaining('are refused for now')]]);
});

it('is not ready when the server is away or refuses our password, and says so in the log', async () => {
  await worked();
  const port = await smtp();
  await new Promise((done) => servers.pop()!.close(done));
  expect(await mailReady(provider(port))).toBe(false);
  forgetMailCheck();
  vi.mocked(console.log).mockClear();
  await worked();
  expect(await mailReady(provider(await smtp('535 5.7.8 Authentication failed')))).toBe(false);
  expect(console.error).toHaveBeenCalledTimes(2);
});

it('waits 8 seconds for a server that never answers, then asks again after 15', async () => {
  vi.useFakeTimers();
  await mailReady({ verify: async () => true });
  await vi.advanceTimersByTimeAsync(30_000);
  const verify = vi.fn(() => new Promise(() => {}));
  const answer = mailReady({ verify });
  await vi.advanceTimersByTimeAsync(8_000);
  expect(await answer).toBe(false);
  await vi.advanceTimersByTimeAsync(14_000);
  expect(await mailReady({ verify })).toBe(false);
  expect(verify).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(1_000);
  verify.mockResolvedValue(true);
  expect(await mailReady({ verify })).toBe(true);
});

it('is always ready without a check, such as with no provider at all', async () => {
  expect(await mailReady({})).toBe(true);
});

it('sends again only what was certainly not taken', async () => {
  for (const responseCode of [421, 451, 530, 535]) expect(canSendAgain({ responseCode })).toBe(true);
  for (const responseCode of [550, 552, 554]) expect(canSendAgain({ responseCode })).toBe(false);
  const failure = (port: number) => nodemailer
    .createTransport({ connectionTimeout: 200, greetingTimeout: 200, host: '127.0.0.1', port, ignoreTLS: true })
    .sendMail({ from: 'a@example.test', to: 'b@example.test', text: 'Hi' }).catch((err) => err);
  // nobody there, and a server that never says hello
  expect(canSendAgain(await failure(1))).toBe(true);
  expect(canSendAgain(await failure(await listen(() => {})))).toBe(true);
  // the whole email is handed over and the connection drops before the answer
  const dropped = await listen((socket) => {
    socket.write('220 ready\r\n');
    let body = false;
    socket.on('data', (line) => {
      if (body) return socket.destroy();
      body = String(line).startsWith('DATA');
      socket.write(body ? '354 go on\r\n' : '250 ok\r\n');
    });
  });
  expect(canSendAgain(await failure(dropped))).toBe(false);
  // Resend and SES
  for (const err of [new Error('invalid recipient'), undefined]) expect(canSendAgain(err)).toBe(false);
});
