// OURS: the Sandbox label shows wherever a Sandbox post does (QA pass
// 10/12/2026: the week and month cells and a new post's preview had none),
// and on the channel lists after a rename (Codex QA round 1, R01-003).
import { describe, expect, it } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  SandboxCalendarMarker,
  SandboxChannelMarker,
  SandboxEditorMarker,
} from '@gitroom/frontend/ours/sandbox/sandbox.markers';

const html = (el: ReturnType<typeof createElement>) => renderToStaticMarkup(el);

describe('SandboxCalendarMarker', () => {
  it('labels Sandbox posts in every calendar view', () => {
    expect(html(createElement(SandboxCalendarMarker, { identifier: 'sandbox', display: 'day' }))).toContain(
      'Test only, never publishes'
    );
    for (const display of ['week', 'month']) {
      const cell = html(createElement(SandboxCalendarMarker, { identifier: 'sandbox', display }));
      expect(cell).toContain('Sandbox');
      expect(cell).toContain('title="Sandbox: test only, never publishes"');
    }
  });

  it('shows nothing for other channels', () => {
    expect(html(createElement(SandboxCalendarMarker, { identifier: 'facebook', display: 'week' }))).toBe('');
  });
});

describe('SandboxChannelMarker', () => {
  it('labels a Sandbox channel whatever it is called', () => {
    const marker = html(createElement(SandboxChannelMarker, { identifier: 'sandbox' }));
    expect(marker).toContain('Test only');
    expect(marker).toContain('title="Sandbox: test only, never publishes"');
    expect(marker).toContain('aria-label="Sandbox: test only, never publishes"');
  });

  it('shows nothing for other channels', () => {
    expect(html(createElement(SandboxChannelMarker, { identifier: 'facebook' }))).toBe('');
    expect(html(createElement(SandboxChannelMarker, {}))).toBe('');
  });
});

describe('SandboxEditorMarker', () => {
  it('shows nothing without a Sandbox channel', () => {
    expect(html(createElement(SandboxEditorMarker, { identifiers: ['facebook', 'instagram'] }))).toBe('');
    expect(html(createElement(SandboxEditorMarker, { identifiers: [] }))).toBe('');
  });

  it('gives the full notice when every chosen channel is a Sandbox one', () => {
    expect(html(createElement(SandboxEditorMarker, { identifiers: ['sandbox'] }))).toContain(
      'never sent to any real social media platform'
    );
  });

  it('says what happens to each when channels are mixed', () => {
    const mixed = html(createElement(SandboxEditorMarker, { identifiers: ['sandbox', 'facebook'] }));
    expect(mixed).toContain('What goes to your Sandbox channel is a test and is never published.');
    expect(mixed).toContain('Your other channels publish as normal.');
  });
});
