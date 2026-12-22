// OURS: DEV (dev.to) channel whose connect form says where to get the key.
// DEV needs no developer app or review: the owner pastes an API key from their
// own account. Upstream's form only says "API key". Everything else (login,
// articles, tags, organisations) is upstream's DevToProvider, unchanged.
// Registered in place of upstream's provider by one marked line in
// integrations/integration.manager.ts.
import { DevToProvider } from '@gitroom/nestjs-libraries/integrations/social/dev.to.provider';

export class OursDevToProvider extends DevToProvider {
  override async customFields() {
    return (await super.customFields()).map((field) => ({
      ...field,
      hint: 'In DEV, go to Settings, Extensions, DEV Community API Keys, and generate one for us. You can revoke it there at any time to stop us posting.',
    }));
  }
}
