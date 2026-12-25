import type { UserInfo } from "./types";
import { PALETTE } from "./types";

const ADJECTIVES = ["Curious", "Swift", "Quiet", "Bright", "Bold", "Calm", "Clever", "Lucky", "Sunny", "Nimble"];
const ANIMALS = ["Otter", "Falcon", "Panda", "Fox", "Heron", "Lynx", "Gecko", "Koala", "Orca", "Wren"];

const NAME_KEY = "collabboard:name";
const COLOR_KEY = "collabboard:color";

function pick<T>(items: readonly T[]): T {
  return items[Math.floor(Math.random() * items.length)];
}

/** Load the saved identity, or make a friendly random one. No accounts involved. */
export function loadIdentity(): UserInfo {
  const savedName = localStorage.getItem(NAME_KEY);
  const savedColor = localStorage.getItem(COLOR_KEY);
  const name = savedName ?? `${pick(ADJECTIVES)} ${pick(ANIMALS)}`;
  // Skip the near-black palette entry for cursors so they stay visible and distinct.
  const color = savedColor ?? pick(PALETTE.slice(1));
  localStorage.setItem(NAME_KEY, name);
  localStorage.setItem(COLOR_KEY, color);
  return { name, color };
}

export function saveName(name: string): void {
  localStorage.setItem(NAME_KEY, name);
}

export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  return (parts[0][0] + (parts[1]?.[0] ?? "")).toUpperCase();
}
