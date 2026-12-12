// The people on each square of the ground, written as a short text for the
// screens. Two letters a square (0 to 4095 people); a run of empty squares is
// "." and two letters for its length. The server packs, the map unpacks.

const LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
const MOST = 4095;

function two(n: number): string {
  return LETTERS[n >> 6] + LETTERS[n & 63];
}

export function packPeople(people: ArrayLike<number>): string {
  let out = "";
  let empty = 0;
  const flush = () => {
    while (empty > 0) {
      const run = Math.min(empty, MOST);
      out += "." + two(run);
      empty -= run;
    }
  };
  for (let i = 0; i < people.length; i++) {
    const n = Math.min(MOST, Math.max(0, Math.round(people[i])));
    if (n === 0) {
      empty += 1;
      continue;
    }
    flush();
    out += two(n);
  }
  flush();
  return out;
}

const VALUE: { [letter: string]: number } = {};
for (let i = 0; i < LETTERS.length; i++) VALUE[LETTERS[i]] = i;

/** The people on each of `size` squares. Text that is cut short or wrong leaves the rest empty. */
export function unpackPeople(text: string, size: number): Uint16Array {
  const out = new Uint16Array(size);
  let at = 0;
  let i = 0;
  while (i < text.length && at < size) {
    const run = text[i] === ".";
    if (run) i += 1;
    const n = ((VALUE[text[i]] ?? 0) << 6) | (VALUE[text[i + 1]] ?? 0);
    i += 2;
    if (run) at += n;
    else out[at++] = n;
  }
  return out;
}
