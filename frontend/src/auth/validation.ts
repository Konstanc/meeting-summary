export const USERNAME_PATTERN = /^\S{3,254}$/;
export const PASSWORD_MIN_LENGTH = 8;
export const PASSWORD_MAX_LENGTH = 72;

export type AuthValidationError =
  | "usernameRequired"
  | "usernameInvalid"
  | "passwordRequired"
  | "passwordLength"
  | "confirmRequired"
  | "confirmMismatch";

export const AUTH_VALIDATION_KEYS = {
  usernameRequired: "auth.validation.usernameRequired",
  usernameInvalid: "auth.validation.usernameInvalid",
  passwordRequired: "auth.validation.passwordRequired",
  passwordLength: "auth.validation.passwordLength",
  confirmRequired: "auth.validation.confirmRequired",
  confirmMismatch: "auth.validation.confirmMismatch",
} as const;

/** Registration username rules: 3–254 non-whitespace characters after trimming. */
export function validateUsername(raw: string): AuthValidationError | null {
  const trimmed = raw.trim();
  if (trimmed.length === 0) return "usernameRequired";
  if (!USERNAME_PATTERN.test(trimmed)) return "usernameInvalid";
  return null;
}

/** Registration password rules: 8–72 characters. */
export function validatePassword(password: string): AuthValidationError | null {
  if (password.length === 0) return "passwordRequired";
  if (password.length < PASSWORD_MIN_LENGTH || password.length > PASSWORD_MAX_LENGTH) {
    return "passwordLength";
  }
  return null;
}

/** Registration password confirmation: required and must match exactly. */
export function validateConfirmPassword(confirmation: string, password: string): AuthValidationError | null {
  if (confirmation.length === 0) return "confirmRequired";
  if (confirmation !== password) return "confirmMismatch";
  return null;
}

/**
 * Login only checks presence; registration format/length rules are intentionally
 * not applied so legacy or otherwise unusual credentials reach the server.
 */
export function validateLoginUsername(raw: string): AuthValidationError | null {
  return raw.trim().length === 0 ? "usernameRequired" : null;
}

export function validateLoginPassword(password: string): AuthValidationError | null {
  return password.length === 0 ? "passwordRequired" : null;
}
