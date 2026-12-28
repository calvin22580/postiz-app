// OURS: validation, length checks and response classification for the two-step
// self-service trial sign-up flow:
// 1. POST /auth/trial with exact JSON { email } -> 200 { sent: true }
// 2. POST /auth/trial/complete with exact JSON { email, code, company, password } -> 200 { created: true }
//    (and the form adds { from } while OURS_SIGNUP_SOURCE is on)
// Never reads query parameters, cookies, storage or tracking fields, and never
// echoes raw server error text.

export const TRIAL_CODE_LENGTH = 8;
export const COMPANY_MIN_LENGTH = 3;
export const COMPANY_MAX_LENGTH = 128;
export const PASSWORD_MIN_LENGTH = 12;
export const PASSWORD_MAX_LENGTH = 64;
export const PASSWORD_MAX_BYTES = 72;
export const EMAIL_MAX_LENGTH = 254;

export type TrialStartPayload = {
  email: string;
};

export type TrialCompleteFormValues = {
  email: string;
  code: string;
  company: string;
  password: string;
};

export type TrialStartFieldName = 'email';
export type TrialStartFieldErrors = Partial<Record<TrialStartFieldName, string>>;

export type TrialCompleteFieldName = 'code' | 'company' | 'password';
export type TrialCompleteFieldErrors = Partial<
  Record<TrialCompleteFieldName, string>
>;

export type TrialStartValidationResult =
  | { ok: true; payload: TrialStartPayload }
  | { ok: false; errors: TrialStartFieldErrors };

export type TrialCompleteValidationResult =
  | { ok: true; payload: TrialCompleteFormValues }
  | { ok: false; errors: TrialCompleteFieldErrors };

export type TrialStartErrorKind =
  | 'network'
  | 'validation'
  | 'disabled'
  | 'throttled'
  | 'unavailable'
  | 'unexpected';

export type TrialCompleteErrorKind =
  | 'network'
  | 'validation'
  | 'duplicate'
  | 'disabled'
  | 'throttled'
  | 'unavailable'
  | 'unexpected';

export type TrialStartOutcome =
  | { kind: 'sent' }
  | { kind: 'disabled'; status: 403 | 404; message: string }
  | { kind: Exclude<TrialStartErrorKind, 'network' | 'disabled'>; message: string };

export type TrialCompleteOutcome =
  | { kind: 'created' }
  | { kind: Exclude<TrialCompleteErrorKind, 'network'>; message: string };

export const TRIAL_START_ERROR_MESSAGES: Record<TrialStartErrorKind, string> = {
  network:
    'We couldn’t reach the server, so we’re not sure whether a code was sent. Check your connection, check your inbox in a moment, or try again.',
  validation: 'Please check your email address and try again.',
  disabled:
    'Free trial sign-up isn’t available right now. If you already have an account, you can sign in instead.',
  throttled:
    'Too many requests right now. Please wait a few minutes and try again.',
  unavailable:
    'We couldn’t send a verification code right now because the service is temporarily unavailable. Your email address is still here — please try again in a moment.',
  unexpected:
    'We couldn’t confirm whether a verification code was sent. Please try again in a moment, or sign in if you already have an account.',
};

export const TRIAL_COMPLETE_ERROR_MESSAGES: Record<
  TrialCompleteErrorKind,
  string
> = {
  network:
    'We lost the connection before we could confirm your trial. Your details are still here — try again once you’re back online, or try signing in if your account was already created.',
  validation:
    'That code may be invalid or expired, or one of your details couldn’t be accepted. Check your 8-digit code, name and password, or request a new code and try again.',
  duplicate:
    'An account already exists for this email address. Sign in instead, or reset your password if you’ve forgotten it.',
  disabled:
    'Free trial sign-up isn’t available right now. If you already have an account, you can sign in instead.',
  throttled:
    'Too many requests right now. Please wait a few minutes and try again.',
  unavailable:
    'The service is temporarily unavailable, so we couldn’t finish creating your trial. Your details are still here — please try again in a moment, or try signing in if your account was already created.',
  unexpected:
    'We couldn’t confirm whether your free trial was created. Your details are still here — please try again in a moment, or try signing in if your account was already created.',
};

// OURS (2026-12-28): one address can ask for a few codes in 24 hours, so this
// one doesn't clear in minutes. It never says whether a code was sent.
export const TRIAL_ADDRESS_LIMIT_MESSAGE =
  'We can’t send another code to this address today. If you have a code from the last 10 minutes, you can still use it. If not, please try again this time tomorrow.';

const LOCAL_PART_RE = /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+$/;
const DOMAIN_LABEL_RE = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?$/;
const TLD_RE = /^(?:[A-Za-z]{2,}|xn--[A-Za-z0-9-]{2,})$/i;
const TRIAL_CODE_RE = /^[0-9]{8}$/;

// Matches class-validator / validator.js isLength() character counting:
// discounts UTF-16 surrogate pairs and variation-selector presentation sequences.
export function validatorCharLength(value: string): number {
  const presentationSequences =
    value.match(/[^\uFE0F\uFE0E][\uFE0F\uFE0E]/g) || [];
  const surrogatePairs = value.match(/[\uD800-\uDBFF][\uDC00-\uDFFF]/g) || [];
  return value.length - presentationSequences.length - surrogatePairs.length;
}

export function utf8ByteLength(value: string): number {
  return new TextEncoder().encode(value).length;
}

export function normaliseTrialCode(raw: string): string {
  return raw.replace(/\s+/g, '');
}

export function isValidTrialCode(raw: string): boolean {
  return TRIAL_CODE_RE.test(normaliseTrialCode(raw));
}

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

export function validateTrialStartForm(
  values: TrialStartPayload
): TrialStartValidationResult {
  const errors: TrialStartFieldErrors = {};
  const email = values.email.trim();

  if (!email) {
    errors.email = 'Enter your email address.';
  } else if (!isValidEmail(email)) {
    errors.email = 'Enter a valid email address.';
  }

  if (errors.email) {
    return { ok: false, errors };
  }

  return {
    ok: true,
    payload: { email },
  };
}

export function validateTrialCompleteForm(
  values: TrialCompleteFormValues
): TrialCompleteValidationResult {
  const errors: TrialCompleteFieldErrors = {};
  const email = values.email;
  const code = normaliseTrialCode(values.code);
  const company = values.company.trim();
  const password = values.password;

  if (!code) {
    errors.code = 'Enter the 8-digit code from your email.';
  } else if (!TRIAL_CODE_RE.test(code)) {
    errors.code = `Enter all ${TRIAL_CODE_LENGTH} digits from your email.`;
  }

  const companyLength = validatorCharLength(company);
  if (!company) {
    errors.company = 'Enter your business name, or your own.';
  } else if (companyLength < COMPANY_MIN_LENGTH) {
    errors.company = `This name must be at least ${COMPANY_MIN_LENGTH} characters.`;
  } else if (companyLength > COMPANY_MAX_LENGTH) {
    errors.company = `This name must be ${COMPANY_MAX_LENGTH} characters or fewer.`;
  }

  const passwordLength = validatorCharLength(password);
  if (!password) {
    errors.password = 'Create a password.';
  } else if (passwordLength < PASSWORD_MIN_LENGTH) {
    errors.password = `Password must be at least ${PASSWORD_MIN_LENGTH} characters.`;
  } else if (passwordLength > PASSWORD_MAX_LENGTH) {
    errors.password = `Password must be ${PASSWORD_MAX_LENGTH} characters or fewer.`;
  } else if (utf8ByteLength(password) > PASSWORD_MAX_BYTES) {
    errors.password = `Password must be ${PASSWORD_MAX_BYTES} bytes or fewer (emoji and accented characters use more than one byte).`;
  }

  if (errors.code || errors.company || errors.password) {
    return { ok: false, errors };
  }

  return {
    ok: true,
    payload: {
      email,
      code,
      company,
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

export async function classifyTrialStartResponse(
  response: Pick<Response, 'ok' | 'status' | 'json'>
): Promise<TrialStartOutcome> {
  if (response.ok && response.status === 200) {
    const body = await readJsonObject(response);
    if (body?.sent === true) {
      return { kind: 'sent' };
    }
    return {
      kind: 'unexpected',
      message: TRIAL_START_ERROR_MESSAGES.unexpected,
    };
  }

  if (response.status === 400) {
    return {
      kind: 'validation',
      message: TRIAL_START_ERROR_MESSAGES.validation,
    };
  }

  if (response.status === 403 || response.status === 404) {
    return {
      kind: 'disabled',
      status: response.status,
      message: TRIAL_START_ERROR_MESSAGES.disabled,
    };
  }

  if (response.status === 429) {
    const body = await readJsonObject(response);
    return {
      kind: 'throttled',
      message: body?.limit === 'address' ? TRIAL_ADDRESS_LIMIT_MESSAGE : TRIAL_START_ERROR_MESSAGES.throttled,
    };
  }

  if (response.status === 503) {
    return {
      kind: 'unavailable',
      message: TRIAL_START_ERROR_MESSAGES.unavailable,
    };
  }

  return {
    kind: 'unexpected',
    message: TRIAL_START_ERROR_MESSAGES.unexpected,
  };
}

export async function classifyTrialCompleteResponse(
  response: Pick<Response, 'ok' | 'status' | 'json'>
): Promise<TrialCompleteOutcome> {
  if (response.ok && response.status === 200) {
    const body = await readJsonObject(response);
    if (body?.created === true) {
      return { kind: 'created' };
    }
    return {
      kind: 'unexpected',
      message: TRIAL_COMPLETE_ERROR_MESSAGES.unexpected,
    };
  }

  if (response.status === 400) {
    return {
      kind: 'validation',
      message: TRIAL_COMPLETE_ERROR_MESSAGES.validation,
    };
  }

  if (response.status === 409) {
    return {
      kind: 'duplicate',
      message: TRIAL_COMPLETE_ERROR_MESSAGES.duplicate,
    };
  }

  if (response.status === 403 || response.status === 404) {
    return {
      kind: 'disabled',
      message: TRIAL_COMPLETE_ERROR_MESSAGES.disabled,
    };
  }

  if (response.status === 429) {
    return {
      kind: 'throttled',
      message: TRIAL_COMPLETE_ERROR_MESSAGES.throttled,
    };
  }

  if (response.status === 503) {
    return {
      kind: 'unavailable',
      message: TRIAL_COMPLETE_ERROR_MESSAGES.unavailable,
    };
  }

  return {
    kind: 'unexpected',
    message: TRIAL_COMPLETE_ERROR_MESSAGES.unexpected,
  };
}
