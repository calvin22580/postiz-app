// @vitest-environment jsdom
// OURS (2026-12-16): exercise the actual create/edit form's save callback.
import { createElement } from 'react';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { AddOrEditWebhook } from '@gitroom/frontend/components/autopost/autopost';
import { VariableContextComponent } from '@gitroom/react/helpers/variable.context';

const fixture = vi.hoisted(() => ({
  fetch: vi.fn(), show: vi.fn(), closeAll: vi.fn(), reload: vi.fn(),
  save: undefined as unknown as (values: object) => Promise<void>,
  form: undefined as unknown as { values: Record<string, unknown> },
}));
vi.mock('@gitroom/helpers/utils/custom.fetch', () => ({ useFetch: () => fixture.fetch }));
vi.mock('@gitroom/frontend/components/layout/new-modal', () => ({ useModals: () => fixture }));
vi.mock('@gitroom/react/toaster/toaster', () => ({ useToaster: () => fixture }));
vi.mock('@gitroom/react/translation/get.transation.service.client', () => ({
  useT: () => (_key: string, fallback: string) => fallback,
}));
vi.mock('swr', () => ({ default: () => ({}) }));
vi.mock('react-hook-form', () => ({
  FormProvider: ({ children }: { children: unknown }) => children,
  useForm: (options: typeof fixture.form) => (fixture.form = options, {
    handleSubmit: (save: typeof fixture.save) => { fixture.save = save; },
    register: vi.fn(), watch: vi.fn(), formState: {},
  }),
}));
vi.mock('@gitroom/react/form/button', () => ({ Button: 'button' }));
vi.mock('@gitroom/react/form/input', () => ({ Input: 'input' }));
vi.mock('@gitroom/react/form/select', () => ({ Select: 'select' }));
vi.mock('@gitroom/react/form/slider', () => ({ Slider: 'input' }));
vi.mock('@gitroom/react/helpers/delete.dialog', () => ({ deleteDialog: vi.fn() }));
vi.mock('@gitroom/frontend/components/launches/helpers/pick.platform.component', () => ({ PickPlatforms: 'div' }));
vi.mock('@copilotkit/react-textarea', () => ({ CopilotTextarea: 'textarea' }));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

async function save(status: number, editing = false, headers = {}) {
  if (status) fixture.fetch.mockResolvedValueOnce(new Response(null, { status, headers }));
  else fixture.fetch.mockRejectedValueOnce(new TypeError('Offline'));
  render(createElement(AddOrEditWebhook, { reload: fixture.reload, data: editing ? { id: 'post' } : undefined }));
  await fixture.save({ title: 'Test' });
  expect(fixture.fetch).toHaveBeenCalledWith(editing ? '/autopost/post' : '/autopost',
    expect.objectContaining({ method: editing ? 'PUT' : 'POST' }));
}

it.each([400, 403, 500, 0])('warns once and keeps the form open on failure %i', async status => {
  await save(status, status === 500);
  expect(fixture.show.mock.calls).toEqual([[expect.stringMatching(/save/i), 'warning']]);
  expect(fixture.closeAll).not.toHaveBeenCalled();
  expect(fixture.reload).not.toHaveBeenCalled();
});

it.each([401, 402, 406, 403])('leaves global feedback alone for %i', async status => {
  await save(status, true, status === 403 ? { reload: 'true' } : {});
  expect(fixture.show).not.toHaveBeenCalled();
  expect(fixture.closeAll).not.toHaveBeenCalled();
  expect(fixture.reload).not.toHaveBeenCalled();
});

it.each([true, false])('keeps success feedback and refresh for editing=%s', async editing => {
  await save(200, editing);
  expect(fixture.show.mock.calls).toEqual([[expect.any(String), 'success']]);
  expect(fixture.closeAll).toHaveBeenCalledOnce();
  expect(fixture.reload).toHaveBeenCalledOnce();
});

// OURS (2026-12-21): the API refuses an autopost with AI options without
// OPENAI_API_KEY, so a new one starts with "Autogenerate content" at No.
it.each([[true, true], [false, false], [undefined, false]])(
  'starts a new autopost with generated content %s -> %s',
  (aiHelper, expected) => {
    render(createElement(VariableContextComponent, { aiHelper } as never,
      createElement(AddOrEditWebhook, { reload: fixture.reload })));
    expect(fixture.form.values.generateContent).toBe(expected);
    expect(fixture.form.values.addPicture).toBe(false);
  }
);

it('keeps a saved autopost\'s own choice', () => {
  render(createElement(AddOrEditWebhook, { reload: fixture.reload, data: { id: 'post', generateContent: true } }));
  expect(fixture.form.values.generateContent).toBe(true);
});

// OURS (2026-12-21): without OPENAI_API_KEY the form leaves out both AI
// choices and says why, unless a saved autopost already has one at Yes.
const labels = () => Array.from(document.querySelectorAll('select')).map(s => s.getAttribute('label'));
it.each([
  [true, undefined, ['Autogenerate content', 'Generate Picture?'], false],
  [false, undefined, [], true],
  [undefined, undefined, [], true],
  [false, { id: 'post', generateContent: true }, ['Autogenerate content'], false],
  [false, { id: 'post', generateContent: false, addPicture: true }, ['Generate Picture?'], true],
])('AI choices with aiHelper=%s and saved %j', (aiHelper, data, shown, note) => {
  render(createElement(VariableContextComponent, { aiHelper } as never,
    createElement(AddOrEditWebhook, { reload: fixture.reload, data })));
  expect(labels().filter(l => /Autogenerate|Picture/.test(l || ''))).toEqual(shown);
  expect(!!screen.queryByTestId('ours-ai-helper-off')).toBe(note);
});
