// OURS (2026-12-27): upstream's streak workflows, run as they are, send no
// email, whatever each person's saved choice; digests still go out.
import 'reflect-metadata';
import { beforeEach, expect, it, vi } from 'vitest';
import { EmailActivity } from '../activities/email.activity';
import { streakWorkflow, streakWorkflowV2 } from '../workflows/streak.workflow';
import { digestEmailWorkflow } from '../workflows/digest.email.workflow';
import { digestEmailWorkflowV2 } from '../workflows/digest.email.workflow.v2';

const run = vi.hoisted(() => ({ activity: {} as object }));
vi.mock('@temporalio/workflow', () => ({
  defineSignal: vi.fn(), setHandler: vi.fn(), condition: vi.fn(), continueAsNew: vi.fn(), makeContinueAsNewFunc: vi.fn(),
  patched: () => true, sleep: vi.fn(),
  proxyActivities: () => new Proxy({}, { get: (_, key) => (...args: unknown[]) => Reflect.get(run.activity, key).apply(run.activity, args) }),
}));
vi.mock('@gitroom/orchestrator/signals/email.signal', () => ({ emailSignal: {} }));
vi.mock('nestjs-temporal-core', () => ({ Activity: () => () => {}, ActivityMethod: () => () => {} }));
vi.mock('@gitroom/nestjs-libraries/services/email.service', () => ({ EmailService: class {} }));
vi.mock('@gitroom/nestjs-libraries/database/prisma/organizations/organization.service', () => ({ OrganizationService: class {} }));
vi.mock('@gitroom/nestjs-libraries/database/prisma/users/users.service', () => ({ UsersService: class {} }));

const person = (id: string, choices: object) => ({ role: 'ADMIN', disabled: false, user: { id, email: `${id}@example.com`, ...choices } });
const team = {
  users: [
    person('all', { sendSuccessEmails: true, sendFailureEmails: true, sendStreakEmails: true }),
    person('failures', { sendSuccessEmails: false, sendFailureEmails: true, sendStreakEmails: false }),
  ],
};
const sendEmail = vi.fn();
const setStreak = vi.fn();
const organizations = { getTeam: async () => team, setStreak, getLastPublishDate: async () => Date.now() - 2 * 86400000 };

beforeEach(() => {
  vi.clearAllMocks();
  run.activity = new EmailActivity({ sendEmail } as never, organizations as never, { claimReviewAskEmail: async () => '' } as never);
});

it.each([
  ['streakWorkflow', () => streakWorkflow({ organizationId: 'org' })],
  ['streakWorkflowV2', () => streakWorkflowV2({ organizationId: 'org', lastPost: Date.now() - 86400000 })],
])('%s ends a streak without an email', async (_, streak) => {
  await streak();
  expect(setStreak).toHaveBeenLastCalledWith('org', 'end');
  expect(sendEmail).not.toHaveBeenCalled();
});

it.each([['digestEmailWorkflow', digestEmailWorkflow], ['digestEmailWorkflowV2', digestEmailWorkflowV2]])('%s still follows each person’s choices', async (_, digest) => {
  await digest({ organizationId: 'org', queue: [{ title: 'Sent', message: 'sent', type: 'success' }, { title: 'Failed', message: 'failed', type: 'fail' }] as never });
  expect(sendEmail.mock.calls.map(([to, , html]) => [to, html])).toEqual([['all@example.com', 'sent<br/>failed'], ['failures@example.com', 'failed']]);
});

it('changes nothing else about the team it hands back', async () => {
  const { users } = (await (run.activity as EmailActivity).getUserOrgs('org'))!;
  expect(users).toEqual(team.users.map((member) => ({ ...member, user: { ...member.user, sendStreakEmails: false } })));
});
