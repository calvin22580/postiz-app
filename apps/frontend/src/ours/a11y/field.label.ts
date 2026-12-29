// OURS (2026-12-21): ties the visible label of upstream's shared form fields
// (libraries/react-shared-libraries/src/form: Input, Select, Textarea) to the
// field, so a screen reader announces it with the field (QA R05-001).
// Upstream draws the label as a plain div above the field. We give that div an
// id and point the field's aria-labelledby at it, rather than turning it into a
// <label>, so clicking the text does exactly what it did before.
// A field with an empty label, or one given its own aria-label or
// aria-labelledby by the screen that uses it, is left as it is.
import { useId } from 'react';

type Own = {
  'aria-label'?: string;
  'aria-labelledby'?: string;
};

export const fieldLabelProps = (id: string, label: unknown, own: Own = {}) => {
  const named =
    typeof label === 'string' &&
    label.trim() !== '' &&
    !own['aria-label'] &&
    !own['aria-labelledby'];
  return {
    // spread on the div that shows the label
    label: named ? { id } : {},
    // spread on the input, select or textarea, before the screen's own props
    field: named ? { 'aria-labelledby': id } : {},
  };
};

// OURS (2026-12-27): what is wrong with a field, read out as it appears and
// again with the field. Spread `error` on the div that shows it, `field` on the
// input after the label's. The empty line is always there, so it is a live
// region and not an alert: a page's own alert stays the only one.
export const fieldErrorProps = (id: string, wrong: boolean) => ({
  error: { id, 'aria-live': 'assertive' as const },
  field: wrong ? { 'aria-invalid': true, 'aria-describedby': id } : {},
});
export const useFieldError = (wrong: boolean) => fieldErrorProps(useId(), wrong);

export const useFieldLabel = (label: unknown, own: Own = {}) =>
  fieldLabelProps(useId(), label, own);
