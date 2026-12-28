import { expect, it } from 'vitest';
import { socialIntegrationList } from '@gitroom/nestjs-libraries/integrations/integration.manager';
import { platformName } from './send.outcome';

// The list in send.outcome.ts is a copy, because a workflow can't load the
// providers. A provider's own name also says which kind of account it is.
const ownName = (name: string) => name.split('\n')[0].replace(/ (Page|Business)$/, '');

it('calls every platform what its provider calls it', () => {
  // listmonk isn't upstream's ListMonk, and our Sandbox says more after its name
  const others = socialIntegrationList.filter(({ identifier }) => !['listmonk', 'sandbox'].includes(identifier));
  expect(others.map(({ identifier }) => platformName(identifier))).toEqual(others.map(({ name }) => ownName(name)));
});

it('never shows an owner an internal name', () => {
  expect(['linkedin-page', 'instagram-standalone', 'gmb', 'facebook', 'x', undefined].map(platformName))
    .toEqual(['LinkedIn', 'Instagram', 'Google Business Profile', 'Facebook', 'X', '']);
});
