import { describe, expect, it } from 'vitest';
import { hasWebAddress, refuseWebAddress, WEB_ADDRESS_MESSAGE } from './visitor.comment';

describe('web addresses in a visitor’s comment', () => {
  it.each([
    'see https://example.com/page', 'example.com', 'Look at EXAMPLE.CO.UK please', 'bit.ly/abc', 'www example', 'hxxps example',
    'me@example.com', 'example.shop.Thanks', 'shop.example.xyz', 'http://192.0.2.1', 'go to 192.0.2.1 now',
    'example dot com', 'example DOT co DOT uk', 'example d0t c0m', 'exampledotcom', 'example (dot) com', 'example[.]com', 'example {dot} zz',
    'example . com', 'example .com', 'example. com', 'example.\ncom', 'example,com', 'example_com', 'example..com',
    'e x a m p l e . c o m', 'example dot c o m', 'e x a m p l e dot com',
    'example。com', 'example．com', 'example·com', 'example\u200b.\u200bcom', 'example.\u00adcom', 'exam\u0301ple.com', '𝐞𝐱𝐚𝐦𝐩𝐥𝐞.𝐜𝐨𝐦',
    'joe@gmail', 'joe @ gmail', 'joe at gmail', 'example dot shop', 'example .shop', 'example. co uk', 'example d-o-t com', 'example "dot" com', 'example.c.o.m',
    '777.bet', '123.uk', 'example⋅com', 'example・com', 'example.net-', 'Go to 192.0.2.1.',
    'example.соm', 'example.сом', 'пример.рф', 'xn--e1afmkfd.xn--p1ai',
  ])('refuses %j', (text) => {
    expect(hasWebAddress(text)).toBe(true);
  });

  it.each([
    'Looks great, thank you!', 'Can the price be £12.50, not £1,200.00?', 'It’s £5.33 each. Is that right?', 'We open 9.00-17.30.', 'From 10.30am to 5.30pm',
    'Open 9.am', 'Please say £20.No more', 'e.g. a bigger photo, i.e. the van', 'Call on 020 7946 0958', 'Sale ends 27.12.2026', '2.1k followers, 3.5km away',
    'Good. It needs a date. Is Sunday OK? No. To me it’s fine.', 'Smith & Co. are great', 'St. Ives. Me too.', 'J. K. Smith', 'The U.K. and the U.S.A.',
    'The polka dot dress. Put the dot in the middle, dot is too big', 'Hmm... it’s ok…to me', 'Use @joes_plumbing and #newkitchen', 'A B C D', '1 2 3',
    'Net price is £40. Net of VAT', 'Great. UK customers will love it. Info below. Online too', 'photo1.jpg is blurry', 'Привет. Как дела? Это хорошо.', '你好。很好', 'Très bien. Merci !',
    'Nice ... info please', 'Love it ... site looks good too', 'Looks good … app link is wrong', 'Hmm ... UK customers only?', 'Nice . Shop hours are wrong',
    'Yes,net price', '£40,net of VAT', 'gross,net and VAT', 'Is £20.Now on sale', 'Meet at 9', 'Tag @joes_plumbing', '£30.One per person',
    'Company news. Common sense. Organise it. Coming soon', 'Half (½) price', 'v1.2 is better', 'It’s 50% off, community first',
  ])('lets %j through', (text) => {
    expect(hasWebAddress(text)).toBe(false);
  });

  it('checks the name as well, and the two together', () => {
    const refused = (body: { content: string; displayName?: string }) => {
      try {
        refuseWebAddress(body);
        return undefined;
      } catch (e) {
        return (e as Error).message;
      }
    };
    expect(refused({ content: 'Hello', displayName: 'example.com' })).toBe(WEB_ADDRESS_MESSAGE);
    expect(refused({ content: 'com is where', displayName: 'example dot' })).toBe(WEB_ADDRESS_MESSAGE);
    expect(refused({ content: 'It’s good. Thanks', displayName: 'Sam B.' })).toBeUndefined();
  });

  it('is quick with the longest text allowed', () => {
    for (const text of ['a.'.repeat(1000), 'a '.repeat(1000), '. '.repeat(1000), 'dot '.repeat(500), '1.'.repeat(1000), 'a-'.repeat(1000)]) {
      const from = performance.now();
      hasWebAddress(text);
      expect(performance.now() - from).toBeLessThan(500);
    }
  });
});
