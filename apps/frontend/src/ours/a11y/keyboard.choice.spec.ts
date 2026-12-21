// @vitest-environment jsdom
// OURS (2026-12-21): channel circles and custom checkboxes work from the keyboard.
import { createElement as h } from 'react';
import { FormProvider, useForm } from 'react-hook-form';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { keyboardButton, keyboardChoice } from './keyboard.choice';

vi.mock('@gitroom/frontend/components/launches/helpers/use.existing.data', () => ({
  useExistingData: () => ({}),
}));

import { useLaunchStore } from '@gitroom/frontend/components/new-launch/store';
import {
  IntegrationListRow,
  PicksSocialsComponent,
} from '@gitroom/frontend/components/new-launch/picks.socials.component';
import { Checkbox } from '@gitroom/react/form/checkbox';

afterEach(cleanup);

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

  it('skips a locked choice and ignores its keys', () => {
    const onClick = vi.fn();
    render(h(Choice, { checked: false, onClick, disabled: true }));
    const box = screen.getByRole('checkbox', { name: 'Corner Café' });
    expect(box.tabIndex).toBe(-1);
    expect(box.getAttribute('aria-disabled')).toBe('true');
    fireEvent.keyDown(box, { key: ' ' });
    expect(onClick).not.toHaveBeenCalled();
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
});

const channel = (id: string, name: string) => ({
  id, name, identifier: 'facebook', picture: '', disabled: false,
  inBetweenSteps: false, refreshNeeded: false,
}) as any;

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

  it('uses the visible label as its name when it has one', () => {
    const onChange = vi.fn();
    render(h(Checkbox, { disableForm: true, checked: false, label: 'Made with AI', onChange }));
    fireEvent.keyDown(screen.getByRole('checkbox', { name: 'Made with AI' }), { key: ' ' });
    expect(onChange).toHaveBeenCalledWith({ target: { name: undefined, value: true } });
  });
});
