import { describe, expect, it } from "vitest";
import { COMMA_PAUSE_MS, SENTENCE_PAUSE_MS, shapeSentence, splitSentences } from "../pauses";

const RATE = 1000; // 1 sample = 1 ms
const sound = (ms: number) => new Array<number>(ms).fill(0.5);
const quiet = (ms: number) => new Array<number>(ms).fill(0);
const audio = (...parts: number[][]) => Float32Array.from(parts.flat());

describe("splitSentences", () => {
  it("splits after . ! ? and keeps commas inside the sentence", () => {
    expect(splitSentences("Certainly, sir. Two deadlines, one class! Shall I?")).toEqual(["Certainly, sir.", "Two deadlines, one class!", "Shall I?"]);
  });

  it("does not split a decimal number and drops blank input", () => {
    expect(splitSentences("It is 3.5 hours.")).toEqual(["It is 3.5 hours."]);
    expect(splitSentences("   ")).toEqual([]);
  });
});

describe("shapeSentence", () => {
  it("uses the subtle-plus timings the user picked", () => {
    expect([SENTENCE_PAUSE_MS, COMMA_PAUSE_MS]).toEqual([320, 110]);
  });

  it("trims the model's padding, keeping a short lead-in and tail", () => {
    const shaped = shapeSentence(audio(quiet(300), sound(200), quiet(400)), RATE, "Hello.");
    expect(shaped.length).toBe(20 + 200 + 50);
  });

  it("lengthens a spoken break only in a sentence with a comma", () => {
    const input = audio(sound(200), quiet(150), sound(200));
    const plain = shapeSentence(input, RATE, "No comma here.").length;
    expect(shapeSentence(input, RATE, "One, two.").length).toBe(plain + COMMA_PAUSE_MS);
  });

  it("leaves a consonant-length gap alone", () => {
    const input = audio(sound(200), quiet(60), sound(200));
    expect(shapeSentence(input, RATE, "One, two.").length).toBe(shapeSentence(input, RATE, "One two.").length);
  });

  it("does not change its input and returns nothing for silence", () => {
    const input = audio(quiet(100), sound(100));
    const copy = Float32Array.from(input);
    shapeSentence(input, RATE, "A, b.");
    expect(input).toEqual(copy);
    expect(shapeSentence(audio(quiet(100)), RATE, "Hm.").length).toBe(0);
  });
});
