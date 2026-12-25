/**
 * Whether this browser has already joined a room.
 *
 * A person who has been in a room before goes straight to the board; a first visit gets the join
 * screen. The name they pick there is the one that shows on their cursor, so it is saved with the
 * identity rather than kept on the screen.
 */
const PREFIX = "collabboard:joined:";

export function hasJoined(roomId: string): boolean {
  try {
    return window.localStorage.getItem(`${PREFIX}${roomId}`) === "yes";
  } catch {
    return false;
  }
}

export function markJoined(roomId: string): void {
  try {
    window.localStorage.setItem(`${PREFIX}${roomId}`, "yes");
  } catch {
    // a browser that blocks storage still works, it just asks again next time
  }
}

/** Forget every room this browser joined, so the join screen shows again. Used by the settings panel. */
export function forgetRooms(): void {
  try {
    for (const key of Object.keys(window.localStorage)) {
      if (key.startsWith(PREFIX)) window.localStorage.removeItem(key);
    }
  } catch {
    // nothing to do
  }
}
