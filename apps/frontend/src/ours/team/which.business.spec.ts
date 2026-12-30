// @vitest-environment jsdom
import { createElement } from 'react';
import { cleanup, render } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { WhichBusiness } from '@gitroom/frontend/ours/team/which.business';

const fixture = vi.hoisted(() => ({ data: undefined as unknown }));
vi.mock('@gitroom/helpers/utils/custom.fetch', () => ({ useFetch: () => vi.fn() }));
vi.mock('@gitroom/frontend/components/layout/user.context', () => ({ useUser: () => ({ orgId: 'b' }) }));
vi.mock('swr', () => ({ default: () => fixture }));

afterEach(cleanup);

const shown = (data: unknown) => {
  fixture.data = data;
  return render(createElement(WhichBusiness)).container.textContent;
};
const bakery = { id: 'a', name: 'Mill Lane Bakes' };
const plumber = { id: 'b', name: 'Harbour Plumbing' };

it('names the business someone is in when they have more than one', () => {
  expect(shown([bakery, plumber])).toBe('Harbour Plumbing');
});

it.each([['one business', [plumber]], ['nothing yet', undefined], ['an error', { statusCode: 500 }]])('says nothing with %s', (_, data) => {
  expect(shown(data)).toBe('');
});
