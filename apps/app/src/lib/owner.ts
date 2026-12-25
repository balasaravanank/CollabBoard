/**
 * This browser's owner id.
 *
 * Keys belong to a person, not to a room. The id lives in localStorage so it survives a reload and
 * travels with every provider call; the room service uses it to decide whose key a request may use.
 * It is an identifier, not a password: it keeps one person's key out of another person's way, and the
 * README says so plainly.
 */
const STORAGE_KEY = "collabboard.owner";

let cached: string | null = null;

export function ownerId(): string {
  if (cached) return cached;
  try {
    const existing = window.localStorage.getItem(STORAGE_KEY);
    if (existing && /^[A-Za-z0-9_-]{8,64}$/.test(existing)) {
      cached = existing;
      return existing;
    }
  } catch {
    // storage blocked; fall through to a memory-only id
  }
  const bytes = new Uint8Array(12);
  crypto.getRandomValues(bytes);
  const created = Array.from(bytes, (b) => b.toString(36).padStart(2, "0")).join("").slice(0, 24);
  try {
    window.localStorage.setItem(STORAGE_KEY, created);
  } catch {
    // memory only
  }
  cached = created;
  return created;
}

export function ownerHeaders(): Record<string, string> {
  return { "x-collabboard-owner": ownerId() };
}
