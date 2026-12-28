// @vitest-environment jsdom
// OURS: upstream's chat assistant is fetched only when the API has an OpenAI
// key. The CopilotKit packages are stand-ins here that say when they are loaded.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createElement as h, type FC, type ReactNode, useState } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';

const { loaded, action, readable } = vi.hoisted(() => ({
  loaded: vi.fn(),
  action: vi.fn(),
  readable: vi.fn(),
}));
vi.mock('@copilotkit/react-core', () => {
  loaded('core');
  return {
    CopilotKit: ({ children }: { children: ReactNode }) => h('section', null, children),
    useCopilotAction: action,
    useCopilotReadable: readable,
  };
});
vi.mock('@copilotkit/react-ui', () => {
  loaded('ui');
  return { CopilotPopup: () => h('aside', null, 'chat') };
});
vi.mock('@copilotkit/react-textarea', () => {
  loaded('textarea');
  return { CopilotTextarea: () => h('div', null, 'suggesting box') };
});

import { VariableContextComponent } from '@gitroom/react/helpers/variable.context';
import {
  CopilotKit,
  CopilotTextarea,
  useCopilotAction,
  useCopilotReadable,
} from '@gitroom/frontend/ours/ai/copilot';

const Editor: FC = () => {
  useCopilotReadable({ description: 'the post', value: 'Hello' });
  useCopilotAction({ name: 'setPost', handler: async () => undefined });
  const [text, setText] = useState('Hello');
  return h(CopilotTextarea, {
    value: text,
    onChange: (event) => setText(event.target.value),
    'aria-label': 'Post content',
    className: 'min-h-40',
    autosuggestionsConfig: { textareaPurpose: 'posts', chatApiConfigs: {} },
  });
};

const show = (aiHelper: boolean) =>
  render(
    h(VariableContextComponent, { aiHelper } as never, h(CopilotKit, { runtimeUrl: '/copilot/chat', children: h(Editor) }))
  );

afterEach(cleanup);

describe('the chat assistant', () => {
  it('is never fetched without an OpenAI key, and the text box still works', () => {
    show(false);
    const box = screen.getByRole('textbox', { name: 'Post content' }) as HTMLTextAreaElement;
    expect(box.value).toBe('Hello');
    fireEvent.change(box, { target: { value: 'Hello again' } });
    expect(box.value).toBe('Hello again');
    expect(box.className).toContain('min-h-40');
    expect(loaded).not.toHaveBeenCalled();
    expect(action).not.toHaveBeenCalled();
  });

  it('is upstream’s own with a key, before anything that uses it is drawn', async () => {
    show(true);
    await screen.findByText('suggesting box');
    expect(document.querySelector('section')).not.toBeNull();
    expect(readable).toHaveBeenCalledWith({ description: 'the post', value: 'Hello' });
    expect(action).toHaveBeenCalledWith(expect.objectContaining({ name: 'setPost' }));
  });
});
