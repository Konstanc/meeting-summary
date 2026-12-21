export const USERNAME_PATTERN = /^\S{3,254}$/;
export const PASSWORD_MIN_LENGTH = 8;
export const PASSWORD_MAX_LENGTH = 72;

export type AuthValidationError =
  | "usernameRequired"
  | "usernameInvalid"
  | "passwordRequired"
  | "passwordLength"
  | "confirmMismatch";

export const AUTH_VALIDATION_KEYS = {
  usernameRequired: "auth.validation.usernameRequired",
  usernameInvalid: "auth.validation.usernameInvalid",
  passwordRequired: "auth.validation.passwordRequired",
  passwordLength: "auth.validation.passwordLength",
  confirmMismatch: "auth.validation.confirmMismatch",
} as const;

export function validateUsername(raw: string): AuthValidationError | null {
  const trimmed = raw.trim();
  if (trimmed.length === 0) return "usernameRequired";
  if (!USERNAME_PATTERN.test(trimmed)) return "usernameInvalid";
  return null;
}

export function validatePassword(password: string): AuthValidationError | null {
  if (password.length === 0) return "passwordRequired";
  if (password.length < PASSWORD_MIN_LENGTH || password.length > PASSWORD_MAX_LENGTH) {
    return "passwordLength";
  }
  return null;
}
