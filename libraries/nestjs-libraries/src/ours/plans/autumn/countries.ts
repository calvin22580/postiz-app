// OURS (2026-12-23): where a customer says they are, asked before Standard
// starts (ours/docs/autumn-billing.md, "Customers abroad"). No imports: the
// plan screen uses this list too.

// ISO 3166-1 alpha-2: every country and territory with its own code.
export const COUNTRIES = (
  'AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ ' +
  'CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR ' +
  'GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO JP ' +
  'KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ ' +
  'NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW ' +
  'SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ ' +
  'UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS YE YT ZA ZM ZW'
).split(' ');

// The UK and the Crown Dependencies: nothing extra to do.
export const HOME = ['GB', 'GG', 'IM', 'JE'];

// The 27 members of the EU, where its VAT is due.
export const EU_VAT = 'AT BE BG CY CZ DE DK EE ES FI FR GR HR HU IE IT LT LU LV MT NL PL PT RO SE SI SK'.split(' ');

// Everywhere the EU's data protection law applies: the members, the parts of
// them with a code of their own (outside its VAT area), and Iceland,
// Liechtenstein and Norway.
export const EEA = [...EU_VAT, ...'AX GF GP MF MQ RE YT IS LI NO'.split(' ')];

// Places we don't sell to at all: broad sanctions, and Stripe won't take
// payments from most of them.
const NEVER = ['BY', 'CU', 'IR', 'KP', 'RU', 'SY'];

// Where Standard can't be started. The EU and EEA stay closed until
// OURS_SELL_IN_EEA is "true": that needs an EU data representative first.
export const closedCountries = (env: { OURS_SELL_IN_EEA?: string } = process.env as { OURS_SELL_IN_EEA?: string }) =>
  env.OURS_SELL_IN_EEA === 'true' ? NEVER : [...EEA, ...NEVER];
