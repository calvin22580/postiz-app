// @vitest-environment jsdom
// OURS (2026-12-21): HeyGen's "Generate Voice From My Post Text" calls OpenAI,
// which the API refuses without OPENAI_API_KEY, so the button is left out
// unless the layout says the API can answer it (`aiHelper`).
import { createElement } from 'react';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { VariableContextComponent } from '@gitroom/react/helpers/variable.context';

vi.mock('@gitroom/frontend/components/third-parties/third-party.function', () => ({
  useThirdPartyFunction: () => vi.fn(),
  useThirdPartyFunctionSWR: () => ({ data: [] }),
  useThirdPartySubmit: () => vi.fn(),
}));
vi.mock('@gitroom/frontend/components/third-parties/third-party.media', () => ({
  useThirdParty: () => ({ id: 'made-up-id', data: [], onChange: vi.fn(), close: vi.fn() }),
}));
vi.mock('@gitroom/react/form/button', () => ({
  Button: ({ children }: { children: unknown }) => createElement('button', null, children as never),
}));
vi.mock('@gitroom/react/form/textarea', () => ({ Textarea: () => createElement('textarea') }));
vi.mock('@gitroom/react/form/select', () => ({ Select: () => createElement('select') }));
vi.mock('@gitroom/react/helpers/delete.dialog', () => ({ deleteDialog: vi.fn() }));
vi.mock('@gitroom/frontend/components/layout/loading', () => ({ LoadingComponent: () => null }));

import '@gitroom/frontend/components/third-parties/providers/heygen.provider';
import { thirdPartyList } from '@gitroom/frontend/components/third-parties/third-party.wrapper';

const heygen = thirdPartyList.find((p) => p.identifier === 'heygen')!.Component;
const show = (aiHelper?: boolean) =>
  render(createElement(VariableContextComponent, { aiHelper } as never, createElement(heygen)));

afterEach(cleanup);

describe('HeyGen Generate Voice', () => {
  it('is offered only when the API has an OpenAI key', () => {
    show(true);
    expect(screen.queryByText('Generate Voice From My Post Text')).not.toBeNull();
    cleanup();
    show(false);
    expect(screen.queryByText('Generate Voice From My Post Text')).toBeNull();
    // the rest of the form stays
    expect(screen.queryByText('Generate Video')).not.toBeNull();
    cleanup();
    show(undefined);
    expect(screen.queryByText('Generate Voice From My Post Text')).toBeNull();
  });
});
