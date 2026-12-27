// OURS (2026-12-27): tells people by email when something about their account
// changes: a new password, a channel connected or disconnected, an AI
// assistant let in, the account deleted. A new password also disconnects
// their assistants and replaces the API key of each business they own.
//
// It runs after upstream's own routes have done their work
// (backend/ours/account-notices), so nothing here may fail or hold up the
// request: every problem ends up in the log, without an address in it.
import { Injectable, Logger } from '@nestjs/common';
import { EmailService } from '@gitroom/nestjs-libraries/services/email.service';
import { IntegrationManager } from '@gitroom/nestjs-libraries/integrations/integration.manager';
import { OrganizationService } from '@gitroom/nestjs-libraries/database/prisma/organizations/organization.service';
import {
  accountDeletedEmail, AccountEmail, assistantConnectedEmail, channelConnectedEmail, channelRemovedEmail, passwordChangedEmail,
} from './account.notices.emails';
import { AccountNoticesRepository } from './account.notices.repository';

// While a new business sets itself up, each channel it connects isn't news.
export const SETTLING_DAYS = 7;
const DAY = 24 * 60 * 60 * 1000;

type Channel = { id: string; name: string; platform: string };

@Injectable()
export class AccountNoticesService {
  private readonly _logger = new Logger(AccountNoticesService.name);

  constructor(
    private _repository: AccountNoticesRepository,
    private _organisations: OrganizationService,
    private _providers: IntegrationManager,
    private _mail: EmailService
  ) {}

  // The channels a business has now, or null when they couldn't be read (then
  // nothing is said about them). One waiting for a Page to be chosen isn't a
  // channel yet. Upstream also marks a working channel that way when its login
  // fails; that one has its Page's id, not the login's.
  async channels(orgId: string): Promise<Channel[] | null> {
    try {
      return (await this._repository.channels(orgId))
        .filter((row) => !row.inBetweenSteps || row.internalId !== row.rootInternalId)
        .map((row) => ({
          id: row.id,
          name: row.customName || row.name,
          platform: this._providers.getSocialIntegration(row.providerIdentifier)?.name || row.providerIdentifier,
        }));
    } catch {
      return null;
    }
  }

  async channelsChanged(orgId: string, before: Channel[] | null) {
    const at = new Date();
    const after = before && (await this.channels(orgId));
    if (!before || !after) return;
    const added = after.filter(({ id }) => !before.some((channel) => channel.id === id));
    const removed = before.filter(({ id }) => !after.some((channel) => channel.id === id));
    if (!added.length && !removed.length) return;
    await this.quietly(async () => {
      const [business, owners] = await Promise.all([this._repository.business(orgId), this._repository.owners(orgId)]);
      if (!business) return;
      const settled = +at - +business.createdAt > SETTLING_DAYS * DAY;
      for (const { user } of owners) {
        if (added.length && settled) await this.send(user.email, channelConnectedEmail(business.name, added, at));
        if (removed.length) await this.send(user.email, channelRemovedEmail(business.name, removed, at));
      }
    });
  }

  // Waited for before the reset is answered: whoever changed the password
  // because someone got in is safe once it says so.
  async passwordChanged(userId: string) {
    const at = new Date();
    let assistants = 0;
    // apart, so one that fails doesn't stop the others
    await this.quietly(async () => { assistants = await this._repository.disconnectApps(userId); });
    await this.quietly(async () => {
      for (const { organizationId } of await this._repository.owned(userId)) {
        await this._organisations.updateApiKey(organizationId);
      }
    });
    await this.quietly(async () => {
      const account = await this._repository.account(userId);
      if (account) void this.send(account.email, passwordChangedEmail(at, assistants));
    });
  }

  async assistantConnected(email: string, orgId: string, clientId: string) {
    const at = new Date();
    await this.quietly(async () => {
      const [business, app] = await Promise.all([this._repository.business(orgId), this._repository.app(clientId)]);
      if (business) await this.send(email, assistantConnectedEmail(business.name, app?.name || '', at));
    });
  }

  async accountDeleted(email: string) {
    await this.send(email, accountDeletedEmail(new Date()));
  }

  private async quietly(work: () => Promise<void>) {
    try {
      await work();
    } catch {
      this._logger.warn('A change to an account could not be followed up.');
    }
  }

  private async send(to: string, { subject, html }: AccountEmail) {
    const sent = this._mail.hasProvider() && (await this._mail.sendEmailSync(to, subject, html, undefined, true).catch(() => false));
    if (!sent) this._logger.warn('One email about a change to an account could not be sent.');
  }
}
