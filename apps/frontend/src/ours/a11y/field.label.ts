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

export const useFieldLabel = (label: unknown, own: Own = {}) =>
  fieldLabelProps(useId(), label, own);

// OURS (2026-12-24): the error under upstream's Input is announced when it
// appears and read with the field it belongs to (QA R22-001). Sign-up and
// sign-in show their refusals there ("Invalid user name or password" under
// Email), and focus often stays on the button, so the message is read out
// when it appears.
// The field is marked invalid and described by the message only while one
// shows; a screen's own aria-describedby or aria-invalid still wins.
export const fieldErrorProps = (id: string, error: unknown) => {
  const shown = typeof error === 'string' ? error.trim() !== '' : !!error;
  return {
    // spread on the div that shows the error: a live region from the start,
    // so its text is read out when it appears (an empty line under every
    // field, so no role="alert" that other alerts on the page are mistaken for)
    message: { id, 'aria-live': 'polite' as const },
    // spread on the input, before the screen's own props
    field: shown
      ? { 'aria-invalid': true as const, 'aria-describedby': id }
      : {},
  };
};

export const useFieldError = (error: unknown) =>
  fieldErrorProps(useId(), error);
