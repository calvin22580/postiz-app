// OURS (2026-12-28): the free tools under /guides/ that make something a small
// business can use straight away. One file for each in pages/tools/, listed here
// in the order the hub shows them. Each one works in the visitor's browser: what
// they type is never sent to us or saved.
import * as datesCalendar from './tools/make-a-dates-calendar.mjs';
import * as openingHours from './tools/holiday-opening-hours.mjs';
import * as giveawayRules from './tools/giveaway-rules.mjs';

const all = [openingHours, giveawayRules, datesCalendar];

export const freeTools = all.map(({ guide }) => guide);
// The scripts and styles in public/ that a tool's page loads after pages.css.
export const toolFiles = (path) => all.find(({ guide }) => guide.path === path)?.files;
export const toolPages = (esc, paths) => all.map(({ page }) => page(esc, paths));
// Anything else a tool publishes beside its page, as [file, content].
export const toolExtras = (esc) => all.flatMap(({ extras }) => extras?.(esc) ?? []);
