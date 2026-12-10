// OURS: the sign-in screens keep their About and legal links on phones, and
// say how to get in while sign-up is closed (QA pass 10/12/2026).
import { describe, expect, it } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { OursAuthLinks, OursRegistrationClosed } from '@gitroom/frontend/ours/brand/auth.panel';

describe('OursAuthLinks', () => {
  it('links About, the legal pages and the source code', () => {
    const nav = renderToStaticMarkup(createElement(OursAuthLinks, { className: 'lg:hidden' }));
    for (const href of ['/about.html', '/privacy.html', '/terms.html', '/data-deletion.html']) {
      expect(nav).toContain(`href="${href}"`);
    }
    expect(nav).toContain('Source code');
    expect(nav).toContain('lg:hidden');
  });
});

describe('OursRegistrationClosed', () => {
  it('explains early access and links to an email asking for it', () => {
    const html = renderToStaticMarkup(createElement(OursRegistrationClosed));
    expect(html).toContain('early access');
    expect(html).toContain('href="mailto:support@kanosena.com?subject=Early%20access%20to%20Kanosena"');
    expect(html).toContain('Ask for early access');
  });
});
