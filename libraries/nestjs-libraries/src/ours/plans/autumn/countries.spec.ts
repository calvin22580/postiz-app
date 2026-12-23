// OURS (2026-12-23): where Standard is sold.
import { describe, expect, it } from 'vitest';
import { closedCountries, COUNTRIES, EEA, EU_VAT, HOME } from './countries';

describe('countries', () => {
  it('lists every country code once, each with a name', () => {
    expect(COUNTRIES).toHaveLength(249);
    expect(new Set(COUNTRIES).size).toBe(249);
    const name = new Intl.DisplayNames('en-GB', { type: 'region' });
    for (const code of COUNTRIES) expect(name.of(code)).not.toBe(code);
    for (const code of [...EEA, ...HOME, ...closedCountries({})]) expect(COUNTRIES).toContain(code);
  });

  it('keeps the EU and EEA closed until the setting is on, and never closes the UK', () => {
    for (const code of ['IE', 'DE', 'NO', 'IS', 'LI', 'RE']) {
      expect(closedCountries({})).toContain(code);
      expect(closedCountries({ OURS_SELL_IN_EEA: 'yes' })).toContain(code);
      expect(closedCountries({ OURS_SELL_IN_EEA: 'true' })).not.toContain(code);
    }
    for (const code of [...HOME, 'US', 'CH', 'AU']) expect(closedCountries({})).not.toContain(code);
    expect(closedCountries({ OURS_SELL_IN_EEA: 'true' })).toEqual(['BY', 'CU', 'IR', 'KP', 'RU', 'SY']);
  });

  it('counts only the 27 members for the EU’s VAT', () => {
    expect(EU_VAT).toHaveLength(27);
    expect(new Set(EEA).size).toBe(37);
    for (const code of ['NO', 'IS', 'LI', 'RE', 'AX']) expect(EU_VAT).not.toContain(code);
  });
});
