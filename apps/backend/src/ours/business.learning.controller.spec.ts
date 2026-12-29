// OURS: under "What we've learned", every way the owner tells us they are
// closed has the month already written checked, once it is saved. No database,
// AI or network.
import { describe, expect, it, vi } from 'vitest';
import type { Organization } from '@prisma/client';
import { BusinessLearningController } from '@gitroom/backend/ours/business.learning.controller';

vi.mock('@gitroom/nestjs-libraries/ours/learning/business.fact.service', () => ({ BusinessFactService: class {} }));
vi.mock('@gitroom/nestjs-libraries/ours/learning/business.learning.service', () => ({ BusinessLearningService: class {} }));
vi.mock('@gitroom/nestjs-libraries/ours/month/month.service', () => ({ MonthService: class {} }));

const org = { id: 'business-a' } as Organization;
const make = (overview: Record<string, unknown> = { on: true, facts: [] }) => {
  const steps: string[] = [];
  const step = (name: string, answer?: unknown) => vi.fn(async () => { steps.push(name); return answer; });
  const learning = { overview: step('overview', overview) };
  const facts = { confirm: step('confirm', { insteadOf: ['Cut £25'] }), add: step('add', { id: 'f1', insteadOf: [] }), change: step('change', { insteadOf: ['Cut £30'] }) };
  const month = { checkClosures: step('check'), closureCheck: step('closureCheck', { status: 'changed', posts: 2 }) };
  return { controller: new BusinessLearningController(learning as never, facts as never, month as never), steps, facts, month };
};

describe('/ours/learning', () => {
  it('checks the month after a fact is confirmed, added or changed', async () => {
    const { controller, steps, facts, month } = make();
    // each says which of their answers it takes the place of
    expect(await controller.confirm(org, { ids: ['f1'] })).toEqual({ insteadOf: ['Cut £25'] });
    expect(await controller.addFact(org, { category: 'closed', value: 'Closed for a funeral', trueFrom: '2027-01-13', trueUntil: '2027-01-14' } as never)).toEqual({ id: 'f1', insteadOf: [] });
    expect(await controller.changeFact(org, 'f1', { value: 'Closed on Friday', trueFrom: '2027-01-15', trueUntil: '2027-01-15' } as never)).toEqual({ insteadOf: ['Cut £30'] });
    expect(steps).toEqual(['confirm', 'check', 'add', 'check', 'change', 'check']);
    expect(month.checkClosures.mock.calls).toEqual([['business-a'], ['business-a'], ['business-a']]);
    expect(facts.add).toHaveBeenCalledWith('business-a', 'closed', 'Closed for a funeral', '2027-01-14', '2027-01-13', undefined);
    expect(facts.change).toHaveBeenCalledWith('business-a', 'f1', 'Closed on Friday', '2027-01-15', undefined, '2027-01-15', undefined);
  });

  it('leaves the month alone when the fact can’t be saved', async () => {
    const { controller, facts, month } = make();
    facts.confirm.mockRejectedValueOnce(new Error('no such fact'));
    await expect(controller.confirm(org, { ids: ['f9'] })).rejects.toThrow('no such fact');
    expect(month.checkClosures).not.toHaveBeenCalled();
  });

  it('says what came of the check, only while learning is on', async () => {
    expect(await make().controller.getOverview(org)).toEqual({ on: true, facts: [], month: { status: 'changed', posts: 2 } });
    const off = make({ on: false });
    expect(await off.controller.getOverview(org)).toEqual({ on: false });
    expect(off.month.closureCheck).not.toHaveBeenCalled();
  });
});
