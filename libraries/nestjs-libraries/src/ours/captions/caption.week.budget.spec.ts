// OURS (2026-12-14): synthetic usage only. No SDK client, database or network.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Logger } from '@nestjs/common';
import Anthropic from '@anthropic-ai/sdk';
import { Prisma } from '@prisma/client';
import { AiUsageRepository } from '../ai/ai.usage.repository';
import { AiUsageService } from '../ai/ai.usage.service';
import type { UsageTicket } from '../plans/plan.service';
import { CaptionService } from './caption.service';
import { AnthropicCaptionWriter } from './writers/anthropic.caption.writer';
import { AnthropicCaptionChecker } from './checkers/anthropic.caption.checker';

vi.mock('@gitroom/nestjs-libraries/database/prisma/posts/posts.service', () => ({ PostsService: class {} }));
vi.mock('@gitroom/nestjs-libraries/database/prisma/integrations/integration.service', () => ({ IntegrationService: class {} }));
vi.mock('@gitroom/nestjs-libraries/ours/profile/business.profile.service', () => ({ BusinessProfileService: class {} }));
vi.mock('@gitroom/nestjs-libraries/ours/graphics/graphic.service', () => ({ GraphicService: class {} }));

// Exercise the real adapter factories without constructing an SDK client.
// Keep the SDK's error classes for the provider-error tests below.
const makeClient = vi.hoisted(() => vi.fn<() => object>());
vi.mock('@anthropic-ai/sdk', async (importOriginal) => {
  const sdk = await importOriginal<typeof import('@anthropic-ai/sdk')>();
  return { ...sdk, default: new Proxy(sdk.default, { construct: () => makeClient() }) };
});

const org = 'fictional';
const week = { id: 'week', weekStart: '2026-12-21', timezone: 'Europe/London', startedAt: new Date('2026-12-14') };
const facts = [{ id: 'businessName.0', field: 'businessName' as const, value: 'Example Roofing' }];
const writerModel = 'claude-opus-5-5';
const checkerModel = 'claude-sonnet-5-5';
const usage = { input_tokens: 1000, output_tokens: 100, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 };
const plan = { posts: [{ day: 0, theme: 'Hello', captions: [
  { platform: 'facebook', text: 'Hello from Example Roofing', factIds: ['businessName.0'] },
] }] };
const result = { results: [{ key: '0:facebook', verdict: 'pass', claims: [] as never[], text: '' }] };
const response = (model: string, body: unknown) => ({
  model, usage, stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify(body) }],
});

type Row = { id: string; organizationId: string; costUsd: number | null; model?: string };

// Model the PK even when two workers read the same empty aggregate. The fake
// does not serialize the readers or promise PostgreSQL transaction behaviour.
function fixture() {
  const rows: Row[] = [{ id: 'other', organizationId: 'elsewhere', costUsd: null }];
  const prior = (costUsd: number | null) => rows.push({ id: 'prior', organizationId: org, costUsd });
  const findFirst = vi.fn(async () => ({ id: week.id }));
  const aggregate = vi.fn(async ({ where }: { where: { organizationId: string } }) => {
    const scoped = rows.filter((r) => r.organizationId === where.organizationId);
    const costs = scoped.flatMap((r) => r.costUsd == null ? [] : [r.costUsd]);
    return {
      _count: { _all: scoped.length, costUsd: costs.length },
      _min: { costUsd: costs.length ? new Prisma.Decimal(Math.min(...costs)) : null },
      _sum: { costUsd: costs.length ? costs.reduce((sum, c) => sum.plus(c), new Prisma.Decimal(0)) : null },
    };
  });
  const create = vi.fn(async ({ data }: { data: Row }) => {
    if (rows.some((r) => r.id === data.id)) throw new Error('Duplicate claim');
    rows.push({ ...data });
    return { id: data.id };
  });
  const updateMany = vi.fn(async ({ where, data }: { where: Row; data: Partial<Row> }) => {
    const row = rows.find((r) => r.organizationId === where.organizationId && r.id === where.id &&
      r.costUsd === where.costUsd && r.model === where.model);
    if (row) Object.assign(row, data);
    return { count: row ? 1 : 0 };
  });
  const db = { oursAiUsage: { create, aggregate, updateMany }, oursCaptionWeek: { findFirst } };
  const transaction = vi.fn(async (fn: (tx: typeof db) => Promise<unknown>) => fn(db));
  const repo = new AiUsageRepository({ model: db } as never, { model: { $transaction: transaction } } as never);
  const finishWeek = vi.fn(async () => true);
  const failWeek = vi.fn();
  const plans = { claim: vi.fn(), confirm: vi.fn(), giveBack: vi.fn() };
  const fields = {
    businessName: { claims: [{ value: 'Example Roofing' }] },
    whatTheyDo: { claims: [{ value: 'Roof repairs' }] },
  };
  const profiles = { getProfile: async () => ({ profile: { status: 'READY', fields } }) };
  const memory = { learn: vi.fn(), brief: vi.fn(async () => '') };
  const service = new CaptionService(
    { finishWeek, failWeek } as never, profiles as never, new AiUsageService(repo), null, null, null,
    null, plans as never, null, null, memory as never
  );
  const reply = vi.fn(async (model: string): Promise<unknown> =>
    model === writerModel ? response(model, plan) : response(model, result));
  const stream = vi.fn((body: { model: string }, _options: unknown) => ({
    receivedMessages: [{}], finalMessage: () => reply(body.model),
  }));
  const client = { beta: { messages: { stream } } } as never;
  makeClient.mockReset().mockReturnValue(client);
  const writer = new AnthropicCaptionWriter(client, writerModel);
  const checker = new AnthropicCaptionChecker(client, checkerModel);
  const run = (tone = 'warm', write = writer, check = checker) =>
    service.runWriting(org, week, facts, tone, write, null, ['facebook'], check);
  return { run, service, writer, checker, client, rows, prior, reply, stream, create, updateMany,
    repo, transaction, findFirst, finishWeek, failWeek, memory, plans };
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-14T12:00:00Z'));
  vi.stubEnv('OURS_BILLING_MODE', undefined);
  vi.stubEnv('OURS_CAPTION_CHECKER', 'true');
  vi.stubEnv('OURS_AI_MODEL', undefined);
  vi.stubEnv('OURS_AI_CHECKER_MODEL', undefined);
  vi.stubEnv('OURS_CAPTION_WEEK_BUDGET', 'fictional@2026-12-21');
  vi.stubEnv('ANTHROPIC_BASE_URL', undefined);
  vi.stubEnv('ANTHROPIC_CUSTOM_HEADERS', undefined);
  vi.stubEnv('ANTHROPIC_API_KEY', 'fictional');
  vi.stubEnv('ANTHROPIC_AUTH_TOKEN', undefined);
  vi.stubEnv('ANTHROPIC_PROFILE', undefined);
  vi.stubEnv('ANTHROPIC_LOG', undefined);
  vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
  vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
  vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('caption factories and Autumn holds', () => {
  const hold: UsageTicket = { metric: 'captionWeeks', period: null };

  it('uses both default adapters for a guarded week without a third call for learning', async () => {
    const f = fixture();
    await f.service.runWriting(org, week, facts, 'warm', undefined, null, ['facebook']);
    expect(makeClient).toHaveBeenCalledTimes(2);
    expect(f.stream.mock.calls.map(([body]) => body.model)).toEqual([writerModel, checkerModel]);
    expect(f.updateMany).toHaveBeenCalledTimes(2);
    expect(f.memory.learn).not.toHaveBeenCalled();
    expect(f.finishWeek).toHaveBeenCalledOnce();
  });

  it('keeps an explicit null checker disabled even when the factory is enabled', async () => {
    const f = fixture();
    await f.service.runWriting(org, week, facts, 'warm', undefined, null, ['facebook'], null);
    expect(makeClient).toHaveBeenCalledOnce();
    expect(f.stream).not.toHaveBeenCalled();
    expect(f.failWeek).toHaveBeenCalledOnce();
  });

  it.each(['fictional@2026-12-21', '', '  ', 'invalid'])('blocks a budget (%s) in Autumn before a plan or AI claim', async (value) => {
    vi.stubEnv('OURS_BILLING_MODE', 'autumn-sandbox');
    vi.stubEnv('OURS_CAPTION_WEEK_BUDGET', value);
    const f = fixture();
    await expect(f.service.startWriting(org)).rejects.toThrow('Writing is unavailable for this week.');
    expect(f.plans.claim).not.toHaveBeenCalled();
    await f.run();
    expect(f.memory.learn).not.toHaveBeenCalled();
    expect(f.create).not.toHaveBeenCalled();
    expect(f.stream).not.toHaveBeenCalled();
    expect(f.failWeek).toHaveBeenCalledOnce();
  });

  it('refuses a sandbox hold even if the mode changed before the guarded worker ran', async () => {
    const f = fixture();
    await f.service.runWriting(org, week, facts, 'warm', f.writer, null, ['facebook'], f.checker, hold);
    expect(f.create).not.toHaveBeenCalled();
    expect(f.stream).not.toHaveBeenCalled();
    expect(f.plans.giveBack).toHaveBeenCalledWith(org, hold);
    expect(f.plans.confirm).not.toHaveBeenCalled();
    expect(f.failWeek).toHaveBeenCalledOnce();
  });

  it.each(['fictional', '  '])('returns a sandbox hold if the key changes to "%s" after reservation', async (key) => {
    vi.stubEnv('OURS_CAPTION_WEEK_BUDGET', undefined);
    vi.stubEnv('ANTHROPIC_API_KEY', key);
    const f = fixture();
    await f.service.runWriting(org, week, facts, 'warm', undefined, null, ['facebook'], undefined, hold);
    expect(f.stream).not.toHaveBeenCalled();
    expect(f.memory.learn).not.toHaveBeenCalled();
    expect(f.plans.giveBack).toHaveBeenCalledExactlyOnceWith(org, hold);
    expect(f.plans.confirm).not.toHaveBeenCalled();
    expect(f.failWeek).toHaveBeenCalledOnce();
  });

  it.each(['writer', 'checker'])('refuses a paid %s passed to a demo week even without a key', async (step) => {
    vi.stubEnv('OURS_BILLING_MODE', 'autumn-sandbox');
    vi.stubEnv('OURS_CAPTION_WEEK_BUDGET', undefined);
    vi.stubEnv('ANTHROPIC_API_KEY', undefined);
    const f = fixture();
    await f.service.runWriting(org, week, facts, 'warm',
      step === 'writer' ? f.writer : undefined, null, ['facebook'],
      step === 'checker' ? f.checker : null, hold);
    expect(f.stream).not.toHaveBeenCalled();
    expect(f.memory.learn).not.toHaveBeenCalled();
    expect(f.plans.giveBack).toHaveBeenCalledExactlyOnceWith(org, hold);
    expect(f.plans.confirm).not.toHaveBeenCalled();
    expect(f.failWeek).toHaveBeenCalledOnce();
  });

  it('releases a hold and fails the attempt when default checker creation throws', async () => {
    vi.stubEnv('OURS_CAPTION_WEEK_BUDGET', undefined);
    const f = fixture();
    makeClient.mockReturnValueOnce(f.client).mockImplementationOnce(() => { throw new Error('offline'); });
    await f.service.runWriting(org, week, facts, 'warm', undefined, null, ['facebook'], undefined, hold);
    expect(makeClient).toHaveBeenCalledTimes(2);
    expect(f.plans.giveBack).toHaveBeenCalledExactlyOnceWith(org, hold);
    expect(f.plans.confirm).not.toHaveBeenCalled();
    expect(f.stream).not.toHaveBeenCalled();
    expect(f.failWeek).toHaveBeenCalledWith(org, week.id, expect.any(String), week.startedAt);
  });

  it.each([true, false])('settles the Autumn hold only after the demo week save returns %s', async (saved) => {
    vi.stubEnv('OURS_BILLING_MODE', 'autumn-sandbox');
    vi.stubEnv('OURS_CAPTION_WEEK_BUDGET', undefined);
    vi.stubEnv('ANTHROPIC_API_KEY', undefined);
    const f = fixture();
    f.finishWeek.mockResolvedValueOnce(saved);
    const demoFacts = [...facts, { id: 'whatTheyDo.0', field: 'whatTheyDo' as const, value: 'Roof repairs' }];
    await f.service.runWriting(org, week, demoFacts, 'warm', undefined, null, ['facebook'], undefined, hold);
    const { confirm, giveBack } = f.plans;
    expect(saved ? confirm : giveBack).toHaveBeenCalledExactlyOnceWith(org, hold);
    expect(saved ? confirm : giveBack).toHaveBeenCalledAfter(f.finishWeek);
    expect(saved ? giveBack : confirm).not.toHaveBeenCalled();
    expect(f.memory.learn).toHaveBeenCalledWith(org);
    expect(makeClient).not.toHaveBeenCalled();
  });
});

describe('one guarded caption week', () => {
  it('reserves before each stream, settles exactly once and excludes other organisations', async () => {
    const f = fixture();
    f.prior(0.28); // exactly enough for both $1.36 commitments
    await f.run();
    expect(f.finishWeek).toHaveBeenCalledOnce();
    expect(f.memory.learn).not.toHaveBeenCalled();
    expect(f.findFirst).toHaveBeenCalledWith({
      where: { id: week.id, organizationId: org, startedAt: week.startedAt, weekStart: week.weekStart, status: 'WRITING' },
      select: { id: true },
    });
    expect(f.transaction).toHaveBeenCalledWith(expect.any(Function), { isolationLevel: 'Serializable' });
    expect(f.create).toHaveBeenCalledTimes(2);
    expect(f.stream).toHaveBeenCalledTimes(2);
    f.stream.mock.calls.forEach(([body, options], i) => {
      expect(f.create.mock.invocationCallOrder[i]).toBeLessThan(f.stream.mock.invocationCallOrder[i]);
      expect(f.create.mock.calls[i][0].data.costUsd).toBeNull();
      expect(options).toMatchObject({ maxRetries: 0, fetchOptions: { redirect: 'error' } });
      expect(body).toMatchObject({ max_tokens: 16000, service_tier: 'standard_only', system: expect.any(String) });
      expect(body).not.toHaveProperty('fallbacks');
      expect(body).not.toHaveProperty('betas');
    });
    expect(f.rows.slice(2)).toMatchObject([
      { organizationId: org, feature: 'captions', model: writerModel, inputTokens: 1000, outputTokens: 100, costUsd: 0.006 },
      { organizationId: org, feature: 'caption-check', model: checkerModel, costUsd: 0.003 },
    ]);
  });

  it.each(['ANTHROPIC_BASE_URL', 'ANTHROPIC_CUSTOM_HEADERS', 'ANTHROPIC_LOG', 'ANTHROPIC_PROFILE', 'ANTHROPIC_AUTH_TOKEN'])('refuses an SDK override before reservation (%s)', async (key) => {
    vi.stubEnv(key, 'override');
    const f = fixture();
    await f.run();
    expect(f.create).not.toHaveBeenCalled();
    expect(f.stream).not.toHaveBeenCalled();
  });

  it.each([undefined, '', '  '])('refuses to fall back to other SDK credentials (%s)', async (key) => {
    vi.stubEnv('ANTHROPIC_API_KEY', key);
    const f = fixture();
    await f.run();
    expect(f.create).not.toHaveBeenCalled();
    expect(f.stream).not.toHaveBeenCalled();
  });

  it.each(['writer', 'checker'])('keeps provider errors out of the guarded %s log', async (step) => {
    const f = fixture();
    if (step === 'checker') f.reply.mockResolvedValueOnce(response(writerModel, plan));
    f.reply.mockRejectedValueOnce(new Anthropic.APIError(500, undefined, 'private-provider-detail', new Headers()));
    await f.run();
    expect(f.finishWeek).not.toHaveBeenCalled();
    expect(f.rows.at(-1)?.costUsd).toBeNull();
    expect(JSON.stringify(vi.mocked(Logger.prototype.error).mock.calls)).not.toContain('private-provider-detail');
  });

  it.each([-1, 1.1, NaN, Infinity])('rejects an invalid spend allowance %s even with no rows', async (maxPriorMicros) => {
    const f = fixture();
    await expect(f.repo.reserveCaptionCall(org, {
      week, feature: 'captions', model: writerModel, maxPriorMicros,
    })).rejects.toThrow();
    expect(f.create).not.toHaveBeenCalled();
  });

  it('allows one winner on identical reads, then denies a restart or retry', async () => {
    const f = fixture();
    await Promise.all([f.run(), f.run()]);
    await f.run();
    expect(f.stream.mock.calls.map(([b]) => b.model)).toEqual([writerModel, checkerModel]);
    expect(f.finishWeek).toHaveBeenCalledOnce();
    expect(f.failWeek).toHaveBeenCalledTimes(2);
  });

  it.each([2.99, 0.280001, null, -1, NaN])('rejects concurrent writers with prior cost %s', async (cost) => {
    const f = fixture();
    f.prior(cost);
    await Promise.all([f.run(), f.run()]);
    expect(f.create).not.toHaveBeenCalled();
    expect(f.stream).not.toHaveBeenCalled();
  });

  it.each(['', 'false', 'other@2026-12-21', 'fictional@2026-12-28'])('denies scope %s', async (value) => {
    vi.stubEnv('OURS_CAPTION_WEEK_BUDGET', value);
    const f = fixture();
    await f.run();
    expect(f.stream).not.toHaveBeenCalled();
    expect(f.memory.learn).not.toHaveBeenCalled();
  });

  it('denies an unapproved model at either step, missing checker, stale claim or oversized UTF-8 input', async () => {
    const f = fixture();
    await f.run('warm', new AnthropicCaptionWriter(f.client, 'unpriced'));
    await f.run('warm', f.writer, new AnthropicCaptionChecker(f.client, 'unpriced'));
    await f.run('warm', f.writer, null);
    await f.run('£'.repeat(32_000));
    f.findFirst.mockResolvedValueOnce(null);
    await f.run();
    expect(f.stream).not.toHaveBeenCalled();
    expect(f.failWeek).toHaveBeenCalledTimes(5);
  });

  it.each(['calendar', 'billing mode'])('rechecks the %s after waiting for a reservation', async (change) => {
    const f = fixture();
    f.create.mockImplementationOnce(async ({ data }) => {
      if (change === 'calendar') vi.setSystemTime(new Date('2026-12-21T00:00:00Z'));
      else vi.stubEnv('OURS_BILLING_MODE', 'autumn-sandbox');
      return { id: data.id };
    });
    await f.run();
    expect(f.create).toHaveBeenCalledOnce();
    expect(f.stream).not.toHaveBeenCalled();
  });

  it('blocks direct use and rewrites without a weekly reservation', async () => {
    const f = fixture();
    await expect(f.writer.write({ facts, days: ['Monday'], tone: 'warm' })).rejects.toThrow();
    await expect(f.checker.check({ facts, captions: [{ key: 'k', platform: 'facebook', text: 'Hi' }] })).rejects.toThrow();
    await expect(f.service.rewrite(org, 'draft', '', f.writer, f.checker)).rejects.toThrow('unavailable');
    expect(f.stream).not.toHaveBeenCalled();
  });

  it('stops when new, even inexpensive, work appears before checking', async () => {
    const f = fixture();
    f.reply.mockImplementationOnce(async () => {
      f.prior(0.01);
      return response(writerModel, plan);
    });
    await f.run();
    expect(f.stream).toHaveBeenCalledOnce();
    expect(f.finishWeek).not.toHaveBeenCalled();
  });

  it('denies an oversized checker prompt without falling through to unchecked drafts', async () => {
    const f = fixture();
    f.memory.brief.mockResolvedValueOnce('').mockResolvedValueOnce('x'.repeat(64_000));
    await f.run();
    expect(f.stream).toHaveBeenCalledOnce();
    expect(f.finishWeek).not.toHaveBeenCalled();
  });

  it('does not dispatch on a failed claim or proceed after an ambiguous write', async () => {
    const f = fixture();
    f.create.mockRejectedValueOnce(new Error('offline'));
    await f.run();
    expect(f.stream).not.toHaveBeenCalled();
    f.updateMany.mockResolvedValueOnce({ count: 0 });
    await f.run();
    await f.run();
    expect(f.rows[1].costUsd).toBeNull();
    expect(f.stream).toHaveBeenCalledOnce();
  });

  it('retains a missing final message as unknown through a retry', async () => {
    const f = fixture();
    f.reply.mockRejectedValueOnce(new Error('stream interrupted'));
    await f.run();
    await f.run();
    expect(f.stream).toHaveBeenCalledOnce();
    expect(f.rows[1]).toMatchObject({ organizationId: org, feature: 'captions', costUsd: null });
  });

  it('accepts an explicitly null iteration model only with a verified top-level model and matching usage', async () => {
    const f = fixture();
    f.reply.mockResolvedValueOnce({
      ...response(writerModel, plan),
      usage: { ...usage, inference_geo: 'global', iterations: [{ ...usage, type: 'message', model: null, cache_creation: null }] },
    });
    await f.run();
    expect(f.finishWeek).toHaveBeenCalledOnce();
    expect(f.rows[1].costUsd).toBe(0.006);
  });

  it('logs only bounded accounting data for an unverified paid response', async () => {
    const f = fixture();
    f.reply.mockResolvedValueOnce({
      ...response('private-response', { private: 'private-body' }),
      usage: { ...usage, custom: 'private-field' },
    });
    await f.run();
    const logs = JSON.stringify(vi.mocked(Logger.prototype.error).mock.calls);
    expect(logs).toContain('in=1000 out=100 cost=unknown');
    expect(logs).not.toContain('private-');
    expect(f.rows[1].costUsd).toBeNull();
    expect(f.stream).toHaveBeenCalledOnce();
  });

  it.each([
    { model: 'unknown' },
    { container: { id: 'fictional' } },
    { usage: { ...usage, inference_geo: 'us' } },
    { usage: { ...usage, cache_creation: { ephemeral_5m_input_tokens: 2 } } },
    { usage: { ...usage, iterations: [{ ...usage, type: 'message', model: null, cache_creation: { ephemeral_1h_input_tokens: 1 } }] } },
    { usage: { ...usage, iterations: [{ ...usage, type: 'message', model: checkerModel }] } },
    { usage: { ...usage, iterations: [{ ...usage, type: 'message' }] } },
    { model: checkerModel, usage: { ...usage, iterations: [{ ...usage, type: 'message', model: null }] } },
    { usage: null },
    { content: [{ type: 'fallback' }] },
    { usage: { ...usage, speed: 'fast' } },
    { usage: { ...usage, server_tool_use: { web_search_requests: 1 } } },
    { usage: { ...usage, iterations: [{ ...usage, type: 'message', model: writerModel, input_tokens: 1 }] } },
    { usage: { ...usage, output_tokens: 16001 } },
    { usage: { ...usage, output_tokens: 0 } },
    { usage: { ...usage, output_tokens: -1 }, stop_reason: 'refusal' },
    { usage: { ...usage, input_tokens: 96001 } },
    { usage: { ...usage, input_tokens: NaN } },
    { usage: { ...usage, cache_creation_input_tokens: 1 } },
    { usage: { ...usage, iterations: [{ ...usage, type: 'fallback_message', model: writerModel }] } },
    { usage: { ...usage, iterations: Array(2).fill({ ...usage, type: 'message', model: writerModel }) } },
  ])('halts on ambiguous or excessive usage %#', async (change) => {
    const f = fixture();
    f.reply.mockResolvedValueOnce({ ...response(writerModel, plan), ...change });
    await f.run();
    expect(f.rows[1].costUsd).toBeNull();
    expect(f.stream).toHaveBeenCalledOnce();
    expect(f.finishWeek).not.toHaveBeenCalled();
  });

  it('rejects repeated stream messages even when the last message looks valid', async () => {
    const f = fixture();
    f.stream.mockReturnValueOnce({ receivedMessages: [{}, {}], finalMessage: async () => response(writerModel, plan) });
    await f.run();
    expect(f.rows[1].costUsd).toBeNull();
    expect(f.stream).toHaveBeenCalledOnce();
  });

  it('settles valid usage before any parsing failure and denies a second writer', async () => {
    const f = fixture();
    f.reply.mockResolvedValueOnce({
      ...response(writerModel, plan), content: [{ type: 'text', text: '{' }],
      usage: { ...usage, iterations: [{ ...usage, type: 'message', model: writerModel }] },
    });
    await f.run();
    await f.run();
    expect(f.rows[1].costUsd).toBe(0.006);
    expect(f.stream).toHaveBeenCalledOnce();
  });

  it('accounts for input on a zero-output refusal and never dispatches the checker', async () => {
    const f = fixture();
    f.reply.mockResolvedValueOnce({
      model: writerModel, content: [], stop_reason: 'refusal', usage: { ...usage, output_tokens: 0 },
    });
    await f.run();
    expect(f.rows[1]).toMatchObject({ inputTokens: 1000, outputTokens: 0, costUsd: 0.004 });
    expect(f.finishWeek).not.toHaveBeenCalled();
    expect(f.failWeek).toHaveBeenCalledOnce();
    expect(f.stream).toHaveBeenCalledOnce();
    await f.run();
    expect(f.stream).toHaveBeenCalledOnce();
  });

  it('settles a billed refusal and fails the week if the checker fails', async () => {
    const f = fixture();
    f.reply.mockResolvedValueOnce(response(writerModel, plan))
      .mockResolvedValueOnce({ ...response(checkerModel, result), stop_reason: 'refusal' });
    await f.run();
    expect(f.rows[2].costUsd).toBe(0.003);
    expect(f.finishWeek).not.toHaveBeenCalled();
    expect(f.failWeek).toHaveBeenCalledOnce();
  });
});
