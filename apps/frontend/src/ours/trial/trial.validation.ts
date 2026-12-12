// OURS: validation and response classification for self-service trial sign-up.
// Captures only business name, email address and new password; never reads
// query parameters, cookies or tracking fields.

export const COMPANY_MIN_LENGTH = 3;
export const COMPANY_MAX_LENGTH = 128;
export const PASSWORD_MIN_LENGTH = 12;
export const PASSWORD_MAX_LENGTH = 64;
export const EMAIL_MAX_LENGTH = 254;

export type TrialFormValues = {
  company: string;
  email: string;
  password: string;
};

export type TrialFieldName = keyof TrialFormValues;
export type TrialFieldErrors = Partial<Record<TrialFieldName, string>>;

export type TrialValidationResult =
  | { ok: true; payload: TrialFormValues }
  | { ok: false; errors: TrialFieldErrors };

export type TrialErrorKind =
  | 'network'
  | 'validation'
  | 'unavailable'
  | 'throttled'
  | 'unexpected';

export type TrialSubmitOutcome =
  | { kind: 'activate' }
  | { kind: Exclude<TrialErrorKind, 'network'>; message: string };

export const TRIAL_ERROR_MESSAGES: Record<TrialErrorKind, string> = {
  network:
    'We couldn’t connect right now. Check your internet connection and try again.',
  validation:
    'Please check your details and try again. Use a business name of 3 to 128 characters, a valid email address, and a password of 12 to 64 characters.',
  unavailable:
    'Free trial sign-up isn’t available right now. Please try again later, or sign in if you already have an account.',
  throttled:
    'Too many sign-up attempts from this connection. Please wait a few minutes and try again.',
  unexpected:
    'We couldn’t confirm your trial sign-up because of an unexpected response. Please try again in a moment, or sign in if you already have an account.',
};

const LOCAL_PART_RE = /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+$/;
const DOMAIN_LABEL_RE = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?$/;
const TLD_RE = /^(?:[A-Za-z]{2,}|xn--[A-Za-z0-9-]{2,})$/i;

export function isValidEmail(raw: string): boolean {
  const value = raw.trim();
  if (!value || value.length > EMAIL_MAX_LENGTH || /\s/.test(value)) {
    return false;
  }
  const atIndex = value.indexOf('@');
  if (atIndex <= 0 || atIndex !== value.lastIndexOf('@')) {
    return false;
  }
  const local = value.slice(0, atIndex);
  const domain = value.slice(atIndex + 1);
  if (
    local.length > 64 ||
    local.startsWith('.') ||
    local.endsWith('.') ||
    local.includes('..') ||
    !LOCAL_PART_RE.test(local)
  ) {
    return false;
  }
  if (!domain || domain.length > 253 || !domain.includes('.')) {
    return false;
  }
  const labels = domain.split('.');
  if (labels.some((label) => !DOMAIN_LABEL_RE.test(label))) {
    return false;
  }
  return TLD_RE.test(labels[labels.length - 1]);
}

export function validateTrialForm(
  values: TrialFormValues
): TrialValidationResult {
  const errors: TrialFieldErrors = {};
  const company = values.company.trim();
  const email = values.email.trim();
  const password = values.password;

  if (!company) {
    errors.company = 'Enter your business name.';
  } else if (company.length < COMPANY_MIN_LENGTH) {
    errors.company = `Business name must be at least ${COMPANY_MIN_LENGTH} characters.`;
  } else if (company.length > COMPANY_MAX_LENGTH) {
    errors.company = `Business name must be ${COMPANY_MAX_LENGTH} characters or fewer.`;
  }

  if (!email) {
    errors.email = 'Enter your email address.';
  } else if (!isValidEmail(email)) {
    errors.email = 'Enter a valid email address.';
  }

  if (!password) {
    errors.password = 'Create a password.';
  } else if (password.length < PASSWORD_MIN_LENGTH) {
    errors.password = `Password must be at least ${PASSWORD_MIN_LENGTH} characters.`;
  } else if (password.length > PASSWORD_MAX_LENGTH) {
    errors.password = `Password must be ${PASSWORD_MAX_LENGTH} characters or fewer.`;
  }

  if (errors.company || errors.email || errors.password) {
    return { ok: false, errors };
  }

  return {
    ok: true,
    payload: {
      company,
      email,
      password,
    },
  };
}

async function readJsonObject(
  response: Pick<Response, 'json'>
): Promise<Record<string, unknown> | null> {
  try {
    const parsed: unknown = await response.json();
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
    return null;
  } catch {
    return null;
  }
}

export async function classifyTrialResponse(
  response: Pick<Response, 'ok' | 'status' | 'json'>
): Promise<TrialSubmitOutcome> {
  if (response.ok) {
    const body = await readJsonObject(response);
    if (body?.activate === true) {
      return { kind: 'activate' };
    }
    return { kind: 'unexpected', message: TRIAL_ERROR_MESSAGES.unexpected };
  }

  if (response.status === 400) {
    return { kind: 'validation', message: TRIAL_ERROR_MESSAGES.validation };
  }

  if (response.status === 404 || response.status === 503) {
    return { kind: 'unavailable', message: TRIAL_ERROR_MESSAGES.unavailable };
  }

  if (response.status === 429) {
    return { kind: 'throttled', message: TRIAL_ERROR_MESSAGES.throttled };
  }

  return { kind: 'unexpected', message: TRIAL_ERROR_MESSAGES.unexpected };
}
