/**
 * Passwords. Argon2id only: the current default, memory-hard, and the one the brief names. The parameters
 * are OWASP's baseline (19 MiB, two passes, one lane), which costs about 40 ms on the target workstation.
 */
import { hash, verify, Algorithm } from "@node-rs/argon2";

const OPTIONS = { algorithm: Algorithm.Argon2id, memoryCost: 19456, timeCost: 2, parallelism: 1 } as const;

export async function hashPassword(password: string): Promise<string> {
  return hash(password, OPTIONS);
}

export async function verifyPassword(stored: string, password: string): Promise<boolean> {
  try {
    return await verify(stored, password, OPTIONS);
  } catch {
    return false;
  }
}

/** A password rule the sign-up form and the server both apply. The sentence is what the person reads. */
export function passwordProblem(password: string): string | null {
  if (password.length < 10) return "Use at least 10 characters.";
  if (password.length > 200) return "That is longer than 200 characters.";
  if (!/[a-zA-Z]/.test(password) || !/[0-9]/.test(password)) return "Use at least one letter and one number.";
  return null;
}
