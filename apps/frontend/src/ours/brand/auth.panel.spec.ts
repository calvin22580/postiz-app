// OURS (2026-12-16): Check scheduling and invitation guidance.
// OURS: the sign-in screens keep their About and legal links on phones, and
// say how to get in while sign-up is closed (QA pass 10/12/2026).
import { describe, expect, it } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  OursAuthLinks,
  OursAuthPanel,
  OursRegistrationClosed,
} from '@gitroom/frontend/ours/brand/auth.panel';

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
    expect(html).toContain('>support@kanosena.com<');
    expect(html).toContain('request an invitation');
    expect(html).not.toMatch(/sample|public website/);
    expect(html).toContain('Leave out customer details');
    expect(html).not.toMatch(/<form|[?&]body=|\/auth\/register|checkout/i);
  });
});

describe('OursAuthPanel', () => {
  it('explains that the business chooses what to share and when', () => {
    const html = renderToStaticMarkup(createElement(OursAuthPanel));
    expect(html).toContain('Your schedule.');
    expect(html).toMatch(/Calendar.*Add Channel.*supported account you manage.*Create Post.*Schedule/);
    expect(html).not.toMatch(/we handle the rest|we post it for you/i);
  });
});
