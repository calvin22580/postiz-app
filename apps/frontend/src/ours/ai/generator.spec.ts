// @vitest-environment jsdom
// OURS: upstream's post generator button is drawn only when the layout says
// the API can answer it (`aiHelper`). Upstream's component is replaced by a
// stand-in here so the test needs no editor, network or OpenAI.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { cleanup, render, screen } from '@testing-library/react';

const fetched = vi.hoisted(() => vi.fn());
vi.mock('@gitroom/frontend/components/launches/generator/generator', () => {
  fetched();
  return { GeneratorComponent: () => createElement('button', null, 'Generate Posts') };
});

import { VariableContextComponent } from '@gitroom/react/helpers/variable.context';
import { OursGeneratorComponent } from '@gitroom/frontend/ours/ai/generator';

const show = (aiHelper?: boolean) =>
  render(
    createElement(
      VariableContextComponent,
      { aiHelper } as never,
      createElement(OursGeneratorComponent)
    )
  );

afterEach(cleanup);

describe('OursGeneratorComponent', () => {
  it('leaves the post generator out, and never fetches it, without an OpenAI key', async () => {
    for (const aiHelper of [false, undefined]) {
      expect(show(aiHelper).container.innerHTML).toBe('');
      cleanup();
    }
    expect(fetched).not.toHaveBeenCalled();
  });

  it('shows the post generator when the API has an OpenAI key', async () => {
    show(true);
    expect((await screen.findByRole('button')).textContent).toBe('Generate Posts');
  });
});
