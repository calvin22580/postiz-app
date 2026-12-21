// OURS (2026-12-21): a calendar card keeps a gap between lines, so separate
// lines of a post never join into a different number or word.
import { expect, it } from 'vitest';
import { calendarCardText } from './calendar.card.text';

it('keeps a space between paragraphs', () => {
  expect(calendarCardText('<p>Collect from unit 2</p><p>10 mugs left</p>')).toBe(
    'Collect from unit 2 10 mugs left'
  );
});

it('keeps a space at a line break inside a paragraph', () => {
  expect(calendarCardText('<p>Collect from unit 2<br>10 mugs left</p>')).toBe(
    'Collect from unit 2 10 mugs left'
  );
});

it('keeps a space between headings, list items and paragraphs', () => {
  expect(
    calendarCardText('<h2>Open 9</h2><ul><li><p>10 sizes</p></li><li><p>2 colours</p></li></ul><p>Call 01632</p>')
  ).toBe('Open 9 10 sizes 2 colours Call 01632');
});

it('keeps words inside a paragraph together and decodes characters', () => {
  expect(calendarCardText('<p>Tea &amp; <strong>cake</strong>&nbsp;£3</p>')).toBe('Tea & cake £3');
});

it('leaves plain text and empty content alone', () => {
  expect(calendarCardText('Just a line')).toBe('Just a line');
  expect(calendarCardText('<p></p>')).toBe('');
  expect(calendarCardText(undefined as unknown as string)).toBe('');
});
