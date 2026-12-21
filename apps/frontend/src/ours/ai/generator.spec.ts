// OURS: upstream's post generator button is drawn only when the layout says
// the API can answer it (`aiHelper`). Upstream's component is replaced by a
// stand-in here so the test needs no editor, network or OpenAI.
import { describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

vi.mock('@gitroom/frontend/components/launches/generator/generator', () => ({
  GeneratorComponent: () => createElement('button', null, 'Generate Posts'),
}));

import { VariableContextComponent } from '@gitroom/react/helpers/variable.context';
import { OursGeneratorComponent } from '@gitroom/frontend/ours/ai/generator';

const render = (aiHelper?: boolean) =>
  renderToStaticMarkup(
    createElement(
      VariableContextComponent,
      { aiHelper } as never,
      createElement(OursGeneratorComponent)
    )
  );

describe('OursGeneratorComponent', () => {
  it('shows the post generator only when the API has an OpenAI key', () => {
    expect(render(true)).toBe('<button>Generate Posts</button>');
    expect(render(false)).toBe('');
    expect(render(undefined)).toBe('');
  });
});
