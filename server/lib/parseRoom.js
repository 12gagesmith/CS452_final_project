// Reads what a student types into the room search (spec §7): "JKB 3106", "jkb3106", "MARB 130".
// Both parts come back in uppercase, the way the seed stores them (BUILD_PLAN.md, change 6),
// so "jkb 1001a" finds JKB 1001A.

const ROOM = /^\s*([A-Za-z]{2,5})\s*-?\s*([A-Za-z]?\d{1,4}[A-Za-z]?)\s*$/;

// The longest real input, "MARB 1001A", is 10 characters. The cap leaves room for stray
// spaces and stops a huge string of spaces from making the regex backtrack for a long time.
const MAX_LENGTH = 40;

/** @returns {{ building: string, roomNumber: string } | null}  null if it isn't a room */
export function parseRoom(input) {
  if (typeof input !== 'string' || input.length > MAX_LENGTH) return null;
  const match = ROOM.exec(input);
  if (!match) return null;
  return { building: match[1].toUpperCase(), roomNumber: match[2].toUpperCase() };
}
