// OURS (2026-12-24): digests skip someone who can't open the business.
import 'reflect-metadata';
import { expect, it, vi } from 'vitest';

vi.mock('nestjs-temporal-core', () => ({ Activity: () => () => {}, ActivityMethod: () => () => {} }));
vi.mock('@gitroom/nestjs-libraries/services/email.service', () => ({ EmailService: class {} }));
vi.mock('@gitroom/nestjs-libraries/database/prisma/organizations/organization.service', () => ({ OrganizationService: class {} }));
vi.mock('@gitroom/nestjs-libraries/database/prisma/users/users.service', () => ({ UsersService: class {} }));

import { EmailActivity } from '../activities/email.activity';

const activity = (team: unknown) => new EmailActivity({} as never, { getTeam: async () => team } as never, {} as never);

it('leaves out disabled members and keeps the rest as they were', async () => {
  const owner = { disabled: false, user: { id: 'owner', sendStreakEmails: false } };
  const team = { id: 'org', users: [owner, { disabled: true, user: { id: 'paused' } }] };
  expect(await activity(team).getUserOrgs('org')).toEqual({ id: 'org', users: [owner] });
  expect(await activity(null).getUserOrgs('org')).toBeNull();
});
