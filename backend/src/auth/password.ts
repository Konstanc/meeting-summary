import { createHash } from "node:crypto";
import bcrypt from "bcryptjs";

/** Bcrypt cost factor; must stay >= 10 per the specification. */
export const BCRYPT_COST = 10;

const PASSWORD_PREHASH_PREFIX = "meeting-summary:password:v1\n";

/**
 * Bcrypt only consumes the first 72 bytes of its input. Pre-hash the complete
 * password with SHA-256 (64 ASCII hex characters, below bcrypt's limit) so
 * multibyte passwords and over-limit suffixes cannot be silently truncated or
 * treated as equivalent. The stored value remains a standard bcrypt hash.
 */
function prehashPassword(password: string): string {
  return createHash("sha256")
    .update(PASSWORD_PREHASH_PREFIX, "utf8")
    .update(password, "utf8")
    .digest("hex");
}

export async function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(prehashPassword(password), BCRYPT_COST);
}

export async function verifyPassword(password: string, passwordHash: string): Promise<boolean> {
  try {
    return await bcrypt.compare(prehashPassword(password), passwordHash);
  } catch {
    return false;
  }
}
