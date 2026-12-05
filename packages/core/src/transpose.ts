import ChordSheetJS from "chordsheetjs";
import type { ChartLine } from "./types.js";

export type Accidental = "#" | "b";

const FLAT_MAJOR = new Set(["F", "Bb", "Eb", "Ab", "Db", "Gb", "Cb"]);
const FLAT_MINOR = new Set(["D", "G", "C", "F", "Bb", "Eb", "Ab"]);

/**
 * Which accidental a key's chords are spelled with: an explicit "b" or "#" wins;
 * otherwise the circle of fifths decides (F → flats, so Bb rather than A#).
 * Null for an unrecognized key.
 */
export function keyAccidental(key: string): Accidental | null {
  const m = /^([A-Ga-g])([#b]?)(m(?!aj))?/.exec(key.trim());
  if (!m) return null;
  const root = m[1].toUpperCase();
  if (m[2]) return m[2] as Accidental;
  return (m[3] ? FLAT_MINOR : FLAT_MAJOR).has(root) ? "b" : "#";
}

const SHARP_NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
const FLAT_NAMES = ["C", "Db", "D", "Eb", "E", "F", "Gb", "G", "Ab", "A", "Bb", "B"];

/**
 * Respell the root and bass of a chord with the given accidental. Only notes that
 * already carry an accidental change; naturals stay as they are (never B# or E#).
 */
function respell(chord: string, accidental: Accidental): string {
  const names = accidental === "#" ? SHARP_NAMES : FLAT_NAMES;
  const note = (n: string, letter: string, acc: string) =>
    acc ? names[NOTE_SEMITONES[letter + acc]] : n;
  return chord
    .replace(/^([A-G])([#b])/, (n, l, a) => note(n, l, a))
    .replace(/\/([A-G])([#b])/, (n, l, a) => "/" + note(n, l, a));
}

/**
 * Transpose one chord symbol (e.g. "G/B", "Am7") by a number of semitones.
 * Tokens that aren't chords, such as bar markers ("|"), pass through unchanged.
 */
export function transposeChord(chord: string, semitones: number, accidental?: Accidental | null): string {
  if (semitones % 12 === 0 || !chord) return chord;
  try {
    const moved = ChordSheetJS.Chord.parse(chord)?.transpose(semitones)?.toString();
    return moved === undefined ? chord : accidental ? respell(moved, accidental) : moved;
  } catch {
    return chord;
  }
}

/** Transpose the chords of a chart line. Lyrics, comments and directives are untouched. */
export function transposeChartLine(line: ChartLine, semitones: number, accidental?: Accidental | null): ChartLine {
  if (line.kind !== "music" || semitones % 12 === 0) return line;
  return { ...line, chords: line.chords.map((c) => ({ ...c, chord: transposeChord(c.chord, semitones, accidental) })) };
}

const NOTE_SEMITONES: Record<string, number> = {
  C: 0, "C#": 1, Db: 1, D: 2, "D#": 3, Eb: 3, E: 4, F: 5, "F#": 6,
  Gb: 6, G: 7, "G#": 8, Ab: 8, A: 9, "A#": 10, Bb: 10, B: 11,
};

function keyToSemitone(key: string): number {
  const m = /^([A-Ga-g])([#b]?)/.exec(key.trim());
  const semitone = m ? NOTE_SEMITONES[m[1].toUpperCase() + m[2]] : undefined;
  if (semitone === undefined) throw new Error(`Unrecognized key: "${key}"`);
  return semitone;
}

// Key names as charts usually write them: the spelling with the fewest accidentals.
const SHAPE_MAJOR = ["C", "Db", "D", "Eb", "E", "F", "F#", "G", "Ab", "A", "Bb", "B"];
const SHAPE_MINOR = ["Cm", "C#m", "Dm", "Ebm", "Em", "Fm", "F#m", "Gm", "G#m", "Am", "Bbm", "Bm"];

/**
 * The key a capo'd player reads (issue #31): the chord shapes for `key` with a
 * capo on fret `capo`, which sound `capo` semitones higher than they look. In F
 * with capo 3 the shapes are D. Returns `key` unchanged for no capo or a key
 * that isn't recognized.
 */
export function capoKey(key: string, capo: number): string {
  const m = /^([A-Ga-g])([#b]?)(m(?!aj))?/.exec(key.trim());
  const root = m ? NOTE_SEMITONES[m[1].toUpperCase() + m[2]] : undefined;
  if (!m || root === undefined || capo % 12 === 0) return key;
  const shapes = (((root - capo) % 12) + 12) % 12;
  return (m[3] ? SHAPE_MINOR : SHAPE_MAJOR)[shapes];
}

/** Semitones from `fromKey` up to `toKey` (0–11). Only the root matters: "Am" → "Bm" is 2. */
export function semitoneDistance(fromKey: string, toKey: string): number {
  return (keyToSemitone(toKey) - keyToSemitone(fromKey) + 12) % 12;
}
