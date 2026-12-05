import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  elevenLabsConvert: vi.fn(),
  openAISpeechCreate: vi.fn(),
}));

vi.mock("@elevenlabs/elevenlabs-js", () => ({
  // A regular function, not an arrow — vi.mock's ElevenLabsClient/OpenAI
  // stand-ins are invoked with `new` by the module under test, and only a
  // regular function can be used as a constructor.
  ElevenLabsClient: vi.fn().mockImplementation(function () {
    return { textToSpeech: { convert: mocks.elevenLabsConvert } };
  }),
}));

vi.mock("openai", () => ({
  default: vi.fn().mockImplementation(function () {
    return { audio: { speech: { create: mocks.openAISpeechCreate } } };
  }),
}));

import { JARVIS_ELEVENLABS_MODEL, JARVIS_ELEVENLABS_VOICE_ID } from "../realtime/external-voice";
import { synthesizeSpeech, synthesizeSpeechStream } from "../text-to-speech";

function streamFromChunks(chunks: Uint8Array[]): ReadableStream<Uint8Array> {
  return new ReadableStream({
    start(controller) {
      chunks.forEach((chunk) => controller.enqueue(chunk));
      controller.close();
    },
  });
}

/** A stream whose very first read rejects — simulates a connection failure before any byte arrives. */
function streamFailingOnFirstRead(): ReadableStream<Uint8Array> {
  return new ReadableStream({
    start(controller) {
      controller.error(new Error("connection reset"));
    },
  });
}

/** A stream that yields one good chunk, then errors on the next read — simulates a mid-flight drop. */
function streamFailingOnSecondRead(first: Uint8Array): ReadableStream<Uint8Array> {
  let reads = 0;
  return new ReadableStream({
    pull(controller) {
      reads += 1;
      if (reads === 1) {
        controller.enqueue(first);
        return;
      }
      controller.error(new Error("stream dropped mid-flight"));
    },
  });
}

async function readAll(stream: ReadableStream<Uint8Array>): Promise<Uint8Array[]> {
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
  }
  return chunks;
}

const arthurBackup = expect.objectContaining({ voice: "cedar", instructions: expect.stringMatching(/British butler/), response_format: "mp3" });
const arthurVoice = expect.objectContaining({ modelId: JARVIS_ELEVENLABS_MODEL, outputFormat: "mp3_44100_128" });

beforeEach(() => {
  vi.stubEnv("ELEVENLABS_API_KEY", "test-elevenlabs-key");
  vi.stubEnv("OPENAI_API_KEY", "test-openai-key");
  vi.stubEnv("REALTIME_JARVIS_VOICE", "elevenlabs");
  mocks.elevenLabsConvert.mockReset();
  mocks.openAISpeechCreate.mockReset();
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("synthesizeSpeechStream", () => {
  it("speaks with Arthur's ElevenLabs voice, as on calls", async () => {
    mocks.elevenLabsConvert.mockResolvedValue(streamFromChunks([new Uint8Array([1, 2])]));

    const stream = await synthesizeSpeechStream("hello");

    await expect(readAll(stream)).resolves.toEqual([new Uint8Array([1, 2])]);
    expect(mocks.elevenLabsConvert).toHaveBeenCalledWith(JARVIS_ELEVENLABS_VOICE_ID, arthurVoice);
    expect(mocks.openAISpeechCreate).not.toHaveBeenCalled();
  });

  it("ignores the retired TTS_PROVIDER and ELEVENLABS_VOICE_ID settings", async () => {
    vi.stubEnv("TTS_PROVIDER", "openai");
    vi.stubEnv("ELEVENLABS_VOICE_ID", "someone-else");
    mocks.elevenLabsConvert.mockResolvedValue(streamFromChunks([new Uint8Array([1])]));

    await readAll(await synthesizeSpeechStream("hello"));

    expect(mocks.elevenLabsConvert).toHaveBeenCalledWith(JARVIS_ELEVENLABS_VOICE_ID, arthurVoice);
  });

  it("falls back to the backup butler voice when the first ElevenLabs chunk fails to arrive", async () => {
    mocks.elevenLabsConvert.mockResolvedValue(streamFailingOnFirstRead());
    mocks.openAISpeechCreate.mockResolvedValue({ body: streamFromChunks([new Uint8Array([9])]) } as unknown as Response);
    const log = vi.spyOn(console, "error").mockImplementation(() => {});

    const stream = await synthesizeSpeechStream("hello");

    await expect(readAll(stream)).resolves.toEqual([new Uint8Array([9])]);
    expect(mocks.openAISpeechCreate).toHaveBeenCalledWith(arthurBackup);
    expect(log).toHaveBeenCalledWith("ElevenLabs streaming TTS failed before first byte, falling back to OpenAI:", expect.any(String));
  });

  it("does not fall back once a chunk has already been yielded — a later read failure just propagates", async () => {
    mocks.elevenLabsConvert.mockResolvedValue(streamFailingOnSecondRead(new Uint8Array([1])));

    const stream = await synthesizeSpeechStream("hello");

    await expect(readAll(stream)).rejects.toThrow();
    expect(mocks.openAISpeechCreate).not.toHaveBeenCalled();
  });

  it("uses the butler voice from OpenAI, never touching ElevenLabs, when the ElevenLabs switch is off", async () => {
    vi.stubEnv("REALTIME_JARVIS_VOICE", "");
    mocks.openAISpeechCreate.mockResolvedValue({ body: streamFromChunks([new Uint8Array([5])]) } as unknown as Response);

    const stream = await synthesizeSpeechStream("hello");

    await expect(readAll(stream)).resolves.toEqual([new Uint8Array([5])]);
    expect(mocks.openAISpeechCreate).toHaveBeenCalledWith(arthurBackup);
    expect(mocks.elevenLabsConvert).not.toHaveBeenCalled();
  });

  it("throws when the OpenAI response has no body", async () => {
    vi.stubEnv("REALTIME_JARVIS_VOICE", "");
    mocks.openAISpeechCreate.mockResolvedValue({ body: null } as unknown as Response);

    await expect(synthesizeSpeechStream("hello")).rejects.toThrow(/no body/);
  });
});

describe("synthesizeSpeech (buffered)", () => {
  it("returns Arthur's ElevenLabs audio", async () => {
    mocks.elevenLabsConvert.mockResolvedValue(streamFromChunks([new Uint8Array([1]), new Uint8Array([2])]));

    await expect(synthesizeSpeech("hello")).resolves.toEqual(Buffer.from([1, 2]));
    expect(mocks.elevenLabsConvert).toHaveBeenCalledWith(JARVIS_ELEVENLABS_VOICE_ID, arthurVoice);
  });

  it("falls back to the backup butler voice when ElevenLabs fails, e.g. out of credits", async () => {
    mocks.elevenLabsConvert.mockRejectedValue(new Error("quota_exceeded"));
    mocks.openAISpeechCreate.mockResolvedValue(new Response(new Uint8Array([7])));
    vi.spyOn(console, "error").mockImplementation(() => {});

    await expect(synthesizeSpeech("hello")).resolves.toEqual(Buffer.from([7]));
    expect(mocks.openAISpeechCreate).toHaveBeenCalledWith(arthurBackup);
  });
});

describe("telling Arthur's record the backup voice stood in", () => {
  it("says so only when ElevenLabs fails", async () => {
    const noted = vi.fn(async () => {});
    mocks.elevenLabsConvert.mockResolvedValueOnce(streamFromChunks([new Uint8Array([1])]));
    await readAll(await synthesizeSpeechStream("hello", noted));
    expect(noted).not.toHaveBeenCalled();

    vi.spyOn(console, "error").mockImplementation(() => {});
    mocks.elevenLabsConvert.mockRejectedValueOnce(new Error("quota_exceeded"));
    mocks.openAISpeechCreate.mockResolvedValue(new Response(new Uint8Array([7])));
    await synthesizeSpeech("hello", noted);
    expect(noted).toHaveBeenCalledTimes(1);
  });
});
