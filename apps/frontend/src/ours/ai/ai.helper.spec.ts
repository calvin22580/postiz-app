// OURS: upstream's OpenAI helpers are drawn only when the layout says the API
// can answer them (`aiHelper`). A layout that doesn't pass it hides them.
import { describe, expect, it } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { VariableContextComponent } from '@gitroom/react/helpers/variable.context';
import { OursIfAiHelper } from '@gitroom/frontend/ours/ai/ai.helper';

const render = (aiHelper?: boolean, props: { orIf?: boolean; fallback?: string } | null = null) =>
  renderToStaticMarkup(
    createElement(
      VariableContextComponent,
      { aiHelper } as never,
      createElement(OursIfAiHelper, props, createElement('button', null, 'Generate AI Image'))
    )
  );

describe('OursIfAiHelper', () => {
  it('shows the helper only when the API has an OpenAI key', () => {
    expect(render(true)).toBe('<button>Generate AI Image</button>');
    expect(render(false)).toBe('');
    expect(render(undefined)).toBe('');
  });

  it('keeps a choice already saved as Yes and draws the fallback otherwise', () => {
    expect(render(false, { orIf: true })).toBe('<button>Generate AI Image</button>');
    expect(render(false, { orIf: false, fallback: 'Not available' })).toBe('Not available');
    expect(render(true, { fallback: 'Not available' })).toBe('<button>Generate AI Image</button>');
  });
});
