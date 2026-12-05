import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { capoKey, keyAccidental, transposeChord } from "../src/index.js";

describe("chord spelling follows the key", () => {
  it("picks flats for F and sharps for G", () => {
    assert.equal(keyAccidental("F"), "b");
    assert.equal(keyAccidental("Dm"), "b");
    assert.equal(keyAccidental("G"), "#");
    assert.equal(keyAccidental("F#"), "#");
    assert.equal(keyAccidental("Gb"), "b");
  });
  it("spells Bb in F, not A#", () => {
    assert.equal(transposeChord("A", 1, "b"), "Bb");
    assert.equal(transposeChord("A", 1, "#"), "A#");
    assert.equal(transposeChord("D/F#", 1, "b"), "Eb/G");
  });
  it("never turns a natural note into B# or E#", () => {
    // G up to C (5 semitones) in a sharp-side key
    for (const [from, to] of [["G", "C"], ["C", "F"], ["D", "G"], ["Am", "Dm"], ["D/F#", "G/B"], ["Bm", "Em"]]) {
      assert.equal(transposeChord(from, 5, "#"), to);
      assert.equal(transposeChord(from, 5, "b"), to);
    }
  });
  it("respells accidentals to the key but leaves naturals alone", () => {
    assert.equal(transposeChord("F#m7", 5, "b"), "Bm7");
    assert.equal(transposeChord("C#", 5, "b"), "Gb");
    assert.equal(transposeChord("C#", 5, "#"), "F#");
  });
});

describe("capo shape keys (issue #31)", () => {
  it("names the shapes a capo'd player reads", () => {
    assert.equal(capoKey("F", 3), "D");
    assert.equal(capoKey("Bb", 3), "G");
    assert.equal(capoKey("Eb", 1), "D");
    assert.equal(capoKey("Ab", 1), "G");
    assert.equal(capoKey("A", 2), "G");
    assert.equal(capoKey("B", 2), "A");
    assert.equal(capoKey("E", 4), "C");
  });
  it("spells shape keys the usual way and wraps below C", () => {
    assert.equal(capoKey("G", 1), "F#");
    assert.equal(capoKey("C", 1), "B");
    assert.equal(capoKey("C", 2), "Bb");
    assert.equal(capoKey("D", 1), "Db");
    assert.equal(capoKey("C#", 11), "D");
  });
  it("keeps minor keys minor", () => {
    assert.equal(capoKey("Bm", 2), "Am");
    assert.equal(capoKey("Gm", 3), "Em");
    assert.equal(capoKey("Am", 1), "G#m");
  });
  it("leaves the key alone with no capo or an unknown key", () => {
    assert.equal(capoKey("F", 0), "F");
    assert.equal(capoKey("F", 12), "F");
    assert.equal(capoKey("", 3), "");
    assert.equal(capoKey("H", 3), "H");
  });
  it("moves chords down for the capo, spelled for the shapes", () => {
    // Sounding Bb with capo 3: G shapes.
    assert.equal(transposeChord("Bb", -3, keyAccidental("G")), "G");
    assert.equal(transposeChord("Eb", -3, keyAccidental("G")), "C");
    assert.equal(transposeChord("F/A", -3, keyAccidental("G")), "D/F#");
    assert.equal(transposeChord("Gm7", -3, keyAccidental("G")), "Em7");
  });
});
