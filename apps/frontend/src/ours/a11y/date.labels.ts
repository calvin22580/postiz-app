// OURS (2026-12-21): names for the controls of upstream's date and time picker
// (components/launches/helpers/date.picker.tsx), which uses Mantine 5's
// Calendar and TimeInput (QA R05-002). Without them the month arrows are
// unnamed buttons and the time fields are named after their placeholders.
// Both are documented props of @mantine/dates 5.10, given as aria-labels.
type T = (key: string, fallback: string) => string;

// spread on <Calendar />: the arrows either side of the month and year
export const calendarLabels = (t: T) => ({
  previousMonthLabel: t('previous_month', 'Previous month'),
  nextMonthLabel: t('next_month', 'Next month'),
  previousYearLabel: t('previous_year', 'Previous year'),
  nextYearLabel: t('next_year', 'Next year'),
  previousDecadeLabel: t('previous_decade', 'Previous decade'),
  nextDecadeLabel: t('next_decade', 'Next decade'),
});

// spread on <TimeInput />: its hour, minute and am/pm fields
export const timeLabels = (t: T) => ({
  hoursLabel: t('hour', 'Hour'),
  minutesLabel: t('minutes', 'Minutes'),
  amPmLabel: t('am_pm', 'AM or PM'),
});
