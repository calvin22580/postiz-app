// @vitest-environment jsdom
// OURS (2026-12-21): channel circles and custom checkboxes work from the keyboard.
import { createElement as h, useState } from 'react';
import { FormProvider, useForm } from 'react-hook-form';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { keyboardButton, keyboardChoice, keyboardPressed } from './keyboard.choice';

// the editor's existing post: empty for a new post, `integration` set when editing
const existing = vi.hoisted(() => ({ data: {} as { integration?: string } }));
vi.mock('@gitroom/frontend/components/launches/helpers/use.existing.data', () => ({
  useExistingData: () => existing.data,
}));
// the organisation's whole channel list, as the Calendar has it (empty until loaded)
const channelList = vi.hoisted(() => ({ data: [] as unknown[] }));
vi.mock('@gitroom/frontend/components/launches/helpers/use.integration.list', () => ({
  useIntegrationList: () => ({ data: channelList.data }),
}));

import { useLaunchStore } from '@gitroom/frontend/components/new-launch/store';
import {
  IntegrationListRow,
  PicksSocialsComponent,
} from '@gitroom/frontend/components/new-launch/picks.socials.component';
import { Checkbox } from '@gitroom/react/form/checkbox';

afterEach(() => {
  cleanup();
  existing.data = {};
  channelList.data = [];
});

describe('keyboardChoice', () => {
  const Choice = (props: { checked: boolean; onClick: () => void; disabled?: boolean }) =>
    h('div', { onClick: props.onClick, ...keyboardChoice(props.checked, { label: 'Corner Café', disabled: props.disabled }) },
      h('button', { type: 'button' }, 'inner'));

  it('is a named, focusable checkbox that Space and Enter click', () => {
    const onClick = vi.fn();
    render(h(Choice, { checked: true, onClick }));
    const box = screen.getByRole('checkbox', { name: 'Corner Café' });
    expect(box.getAttribute('aria-checked')).toBe('true');
    expect(box.tabIndex).toBe(0);
    fireEvent.keyDown(box, { key: ' ' });
    fireEvent.keyDown(box, { key: 'Enter' });
    fireEvent.keyDown(box, { key: 'a' });
    fireEvent.keyDown(box, { key: 'Enter', repeat: true });
    expect(onClick).toHaveBeenCalledTimes(2);
  });

  it('leaves keys pressed in a nested control alone', () => {
    const onClick = vi.fn();
    render(h(Choice, { checked: false, onClick }));
    fireEvent.keyDown(screen.getByText('inner'), { key: 'Enter' });
    expect(onClick).not.toHaveBeenCalled();
  });

  it('skips a locked choice and ignores its keys and clicks', () => {
    const onClick = vi.fn();
    render(h(Choice, { checked: false, onClick, disabled: true }));
    const box = screen.getByRole('checkbox', { name: 'Corner Café' });
    expect(box.tabIndex).toBe(-1);
    expect(box.getAttribute('aria-disabled')).toBe('true');
    fireEvent.keyDown(box, { key: ' ' });
    // a screen reader's click, which pointer-events-none does not stop
    fireEvent.click(box);
    expect(onClick).not.toHaveBeenCalled();
  });

  it("keeps the element's own blur handler", () => {
    const onBlur = vi.fn();
    render(h('div', keyboardChoice(false, { label: 'Corner Café', onBlur })));
    const box = screen.getByRole('checkbox');
    act(() => box.focus());
    act(() => box.blur());
    expect(onBlur).toHaveBeenCalledTimes(1);
    expect(box.style.getPropertyValue('outline')).toBe('');
  });

  it('shows a ring over the global outline reset while focused, and removes it on blur', () => {
    render(h(Choice, { checked: false, onClick: () => {} }));
    const box = screen.getByRole('checkbox');
    act(() => box.focus());
    expect(box.style.getPropertyValue('outline')).toContain('var(--new-btn-text)');
    expect(box.style.getPropertyPriority('outline')).toBe('important');
    act(() => box.blur());
    expect(box.style.getPropertyValue('outline')).toBe('');
  });

  it('gives a div action the button role', () => {
    const onClick = vi.fn();
    render(h('div', { onClick, ...keyboardButton({ label: 'Insert Media' }) }));
    const button = screen.getByRole('button', { name: 'Insert Media' });
    expect(button.hasAttribute('aria-checked')).toBe(false);
    fireEvent.keyDown(button, { key: 'Enter' });
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it('draws the ring inside an element whose parent would cut it off', () => {
    render(h('div', null,
      h('div', keyboardButton({ label: 'Next' })),
      h('div', keyboardButton({ label: 'Previous', inset: true }))));
    const next = screen.getByRole('button', { name: 'Next' });
    const previous = screen.getByRole('button', { name: 'Previous' });
    act(() => next.focus());
    expect(next.style.getPropertyValue('outline-offset')).toBe('2px');
    act(() => previous.focus());
    expect(previous.style.getPropertyValue('outline-offset')).toBe('-2px');
  });

  it('cancels a held Space, so it never scrolls, but clicks only once', () => {
    const onClick = vi.fn();
    render(h(Choice, { checked: false, onClick }));
    const box = screen.getByRole('checkbox');
    expect(fireEvent.keyDown(box, { key: ' ' })).toBe(false);
    // fireEvent returns false when the default (scrolling) was prevented
    expect(fireEvent.keyDown(box, { key: ' ', repeat: true })).toBe(false);
    expect(fireEvent.keyDown(box, { key: ' ', repeat: true })).toBe(false);
    expect(onClick).toHaveBeenCalledTimes(1);
    // keys in a nested control are still left to it
    expect(fireEvent.keyDown(screen.getByText('inner'), { key: ' ', repeat: true })).toBe(true);
  });

  it('shows the ring when a choice focused by a click is then used from the keyboard', () => {
    render(h(Choice, { checked: false, onClick: () => {} }));
    const box = screen.getByRole('checkbox');
    // a click focuses it without :focus-visible, so no ring
    let keyboard = false;
    box.matches = ((selector: string) => selector === ':focus-visible' && keyboard) as typeof box.matches;
    act(() => box.focus());
    expect(box.style.getPropertyValue('outline')).toBe('');
    // a key press makes the browser show focus (:focus-visible now matches)
    keyboard = true;
    fireEvent.keyDown(box, { key: ' ' });
    expect(box.style.getPropertyValue('outline')).toContain('var(--new-btn-text)');
    act(() => box.blur());
    expect(box.style.getPropertyValue('outline')).toBe('');
  });

  it("gives focus back to the menu's button before a menu action's click removes the action", () => {
    const Menu = () => {
      const [open, setOpen] = useState(true);
      return h('div', null,
        h('div', { 'data-testid': 'menu-button', ...keyboardButton({ label: 'Channel actions' }) }),
        open && h('div', {
          onClick: () => setOpen(false),
          ...keyboardButton({ label: 'Copy Channel ID', returnTo: () => screen.getByTestId('menu-button') }),
        }));
    };
    render(h(Menu));
    const action = screen.getByRole('button', { name: 'Copy Channel ID' });
    act(() => action.focus());
    act(() => {
      fireEvent.keyDown(action, { key: 'Enter' });
    });
    expect(screen.queryByRole('button', { name: 'Copy Channel ID' })).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Channel actions' }));
  });

  it('announces one-of-a-set choices as pressed buttons, not checkboxes', () => {
    const onClick = vi.fn();
    render(h('div', { onClick, ...keyboardPressed(true, { label: 'Week' }) }));
    const week = screen.getByRole('button', { name: 'Week', pressed: true });
    expect(week.hasAttribute('aria-checked')).toBe(false);
    expect(screen.queryByRole('checkbox')).toBeNull();
    fireEvent.keyDown(week, { key: ' ' });
    expect(onClick).toHaveBeenCalledTimes(1);
  });
});

const channel = (id: string, name: string) => ({
  id, name, identifier: 'facebook', picture: '', disabled: false,
  inBetweenSteps: false, refreshNeeded: false,
}) as any;

describe('channels of the same name in Create Post (R08-003)', () => {
  beforeEach(() => {
    useLaunchStore.setState({
      integrations: [
        { ...channel('two', 'Fog Blue'), display: 'sandbox' },
        { ...channel('one', 'Fog Blue'), display: 'sandbox' },
      ],
      selectedIntegrations: [],
      locked: false,
    } as any);
  });

  it('names and shows each circle apart, and still picks by id', () => {
    render(h(PicksSocialsComponent, { toolTip: true }));
    const boxes = screen.getAllByRole('checkbox');
    expect(boxes.map((b) => b.getAttribute('aria-label'))).toEqual(['Fog Blue (2)', 'Fog Blue']);
    expect(boxes.map((b) => b.parentElement!.getAttribute('data-tooltip-content'))).toEqual(['Fog Blue (2)', 'Fog Blue']);
    act(() => { fireEvent.keyDown(screen.getByRole('checkbox', { name: 'Fog Blue (2)' }), { key: ' ' }); });
    expect(useLaunchStore.getState().selectedIntegrations.map((p: any) => p.integration.id)).toEqual(['two']);
  });

  it('numbers them over the whole channel list, as the Calendar does, when handed only some', () => {
    // a Day view slot hands the editor only its own channels; 'aaa' isn't
    // among them but is the Calendar's first "Fog Blue"
    channelList.data = [
      { ...channel('two', 'Fog Blue'), display: 'sandbox' },
      { ...channel('aaa', 'Fog Blue'), display: 'sandbox' },
      { ...channel('one', 'Fog Blue'), display: 'sandbox' },
      // same name on another platform: no clash
      { ...channel('ig', 'Fog Blue'), identifier: 'instagram' },
    ];
    render(h(PicksSocialsComponent, { toolTip: true }));
    expect(screen.getAllByRole('checkbox').map((b) => b.getAttribute('aria-label'))).toEqual(['Fog Blue (3)', 'Fog Blue (2)']);
  });

  it('names and shows each phone row apart', () => {
    render(h(PicksSocialsComponent, { list: true }));
    expect(screen.getByRole('checkbox', { name: 'Fog Blue (2)' }).textContent).toContain('Fog Blue (2)');
    expect(screen.getByRole('checkbox', { name: 'Fog Blue' }).textContent).not.toContain('(2)');
  });
});

describe('channel circles in Create Post', () => {
  beforeEach(() => {
    useLaunchStore.setState({
      integrations: [channel('one', 'Corner Café'), channel('two', 'Corner Café Instagram')],
      selectedIntegrations: [],
      locked: false,
    } as any);
  });

  it('selects and deselects a channel with the keyboard', () => {
    render(h(PicksSocialsComponent, { toolTip: true }));
    const cafe = screen.getByRole('checkbox', { name: 'Corner Café' });
    expect(cafe.tabIndex).toBe(0);
    expect(cafe.getAttribute('aria-checked')).toBe('false');
    act(() => { fireEvent.keyDown(cafe, { key: ' ' }); });
    expect(useLaunchStore.getState().selectedIntegrations.map((p: any) => p.integration.id)).toEqual(['one']);
    expect(screen.getByRole('checkbox', { name: 'Corner Café' }).getAttribute('aria-checked')).toBe('true');
    act(() => { fireEvent.keyDown(screen.getByRole('checkbox', { name: 'Corner Café' }), { key: 'Enter' }); });
    expect(useLaunchStore.getState().selectedIntegrations).toEqual([]);
  });

  it('keeps the mouse working as before', () => {
    render(h(PicksSocialsComponent, {}));
    act(() => { fireEvent.click(screen.getByRole('checkbox', { name: 'Corner Café Instagram' })); });
    expect(useLaunchStore.getState().selectedIntegrations.map((p: any) => p.integration.id)).toEqual(['two']);
  });

  it('takes locked channels out of the tab order', () => {
    useLaunchStore.setState({ locked: true } as any);
    render(h(PicksSocialsComponent, {}));
    const cafe = screen.getByRole('checkbox', { name: 'Corner Café' });
    expect(cafe.tabIndex).toBe(-1);
    fireEvent.keyDown(cafe, { key: ' ' });
    expect(useLaunchStore.getState().selectedIntegrations).toEqual([]);
  });

  it('marks the channel of an existing post as unchangeable and skips it, as the mouse cannot change it', () => {
    existing.data = { integration: 'one' };
    useLaunchStore.setState({ selectedIntegrations: [{ integration: channel('one', 'Corner Café') }] } as any);
    render(h(PicksSocialsComponent, {}));
    const cafe = screen.getByRole('checkbox', { name: 'Corner Café' });
    expect(cafe.tabIndex).toBe(-1);
    expect(cafe.getAttribute('aria-disabled')).toBe('true');
    expect(cafe.getAttribute('aria-checked')).toBe('true');
    act(() => { fireEvent.keyDown(cafe, { key: ' ' }); });
    act(() => { fireEvent.click(cafe); });
    expect(useLaunchStore.getState().selectedIntegrations.map((p: any) => p.integration.id)).toEqual(['one']);
  });

  it('does the same for the phone list rows of an existing post, without dimming them', () => {
    existing.data = { integration: 'one' };
    render(h(PicksSocialsComponent, { list: true }));
    const row = screen.getByRole('checkbox', { name: 'Corner Café' });
    expect(row.tabIndex).toBe(-1);
    expect(row.getAttribute('aria-disabled')).toBe('true');
    expect(row.className).not.toContain('opacity-50');
    act(() => { fireEvent.keyDown(row, { key: 'Enter' }); });
    expect(useLaunchStore.getState().selectedIntegrations).toEqual([]);
  });

  it('keeps the phone list rows of a new post choosable', () => {
    render(h(PicksSocialsComponent, { list: true }));
    const row = screen.getByRole('checkbox', { name: 'Corner Café' });
    expect(row.tabIndex).toBe(0);
    act(() => { fireEvent.keyDown(row, { key: ' ' }); });
    expect(useLaunchStore.getState().selectedIntegrations.map((p: any) => p.integration.id)).toEqual(['one']);
  });

  it('names the phone list rows after the channel', () => {
    const onClick = vi.fn();
    render(h(IntegrationListRow, { integration: channel('one', 'Corner Café'), selected: true, onClick }));
    const row = screen.getByRole('checkbox', { name: 'Corner Café' });
    expect(row.getAttribute('aria-checked')).toBe('true');
    fireEvent.keyDown(row, { key: ' ' });
    expect(onClick).toHaveBeenCalledTimes(1);
  });
});

describe('shared form Checkbox', () => {
  const Form = () => {
    const form = useForm({ values: { sendEmail: true } });
    return h(FormProvider, { ...form, children: h('div', null,
      h(Checkbox, { name: 'sendEmail', 'aria-label': 'Send invitation via email?' }),
      h('output', null, String(form.watch('sendEmail')))) } as any);
  };

  it('ticks and unticks the form value with Space', () => {
    render(h(Form));
    const box = screen.getByRole('checkbox', { name: 'Send invitation via email?' });
    expect(box.tabIndex).toBe(0);
    expect(box.getAttribute('aria-checked')).toBe('true');
    act(() => { fireEvent.keyDown(box, { key: ' ' }); });
    expect(screen.getByText('false')).toBeTruthy();
    expect(screen.getByRole('checkbox').getAttribute('aria-checked')).toBe('false');
    act(() => { fireEvent.keyDown(screen.getByRole('checkbox'), { key: 'Enter' }); });
    expect(screen.getByText('true')).toBeTruthy();
  });

  it('passes blur on to react-hook-form', () => {
    const onBlur = vi.fn();
    const Watched = () => {
      const form = useForm({ values: { sendEmail: true } });
      const register = (name: any, options?: any) => ({ ...form.register(name, options), onBlur });
      return h(FormProvider, { ...form, register, children:
        h(Checkbox, { name: 'sendEmail', 'aria-label': 'Send invitation via email?' }) } as any);
    };
    render(h(Watched));
    const box = screen.getByRole('checkbox');
    act(() => box.focus());
    act(() => box.blur());
    expect(onBlur).toHaveBeenCalledTimes(1);
  });

  // like our TikTok settings, where TikTok switches an interaction off
  it('leaves a disabled box out of the Tab order and ignores keys and clicks', () => {
    const Disabled = () => {
      const form = useForm({ values: { duet: false } });
      return h(FormProvider, { ...form, children: h('div', null,
        h('div', { className: 'pointer-events-none' },
          h(Checkbox, { ...form.register('duet'), label: 'Duet', disabled: true })),
        h('output', null, String(form.watch('duet')))) } as any);
    };
    render(h(Disabled));
    const box = screen.getByRole('checkbox', { name: 'Duet' });
    expect(box.tabIndex).toBe(-1);
    expect(box.getAttribute('aria-disabled')).toBe('true');
    act(() => { fireEvent.keyDown(box, { key: ' ' }); });
    act(() => { fireEvent.click(box); });
    expect(screen.getByText('false')).toBeTruthy();
    expect(box.getAttribute('aria-checked')).toBe('false');
  });

  it('uses the visible label as its name when it has one', () => {
    const onChange = vi.fn();
    render(h(Checkbox, { disableForm: true, checked: false, label: 'Made with AI', onChange }));
    fireEvent.keyDown(screen.getByRole('checkbox', { name: 'Made with AI' }), { key: ' ' });
    expect(onChange).toHaveBeenCalledWith({ target: { name: undefined, value: true } });
  });
});
