/**
 * Runs the Kokoro George voice off the main thread. The model is fetched from
 * Hugging Face on first load and kept in the browser's Cache storage.
 */
import { KokoroTTS } from "kokoro-js";
import { shapeSentence } from "./pauses";
import type { VoiceBackend, WorkerRequest, WorkerResponse } from "./protocol";

const MODEL_ID = "onnx-community/Kokoro-82M-v1.0-ONNX";
const VOICE = "bm_george";

const scope = self as unknown as {
  postMessage(message: WorkerResponse, transfer?: Transferable[]): void;
  onmessage: ((event: MessageEvent<WorkerRequest>) => void) | null;
};

let model: KokoroTTS | null = null;

async function load(backend: VoiceBackend): Promise<void> {
  const started = performance.now();
  const bytesByFile = new Map<string, number>();
  model = await KokoroTTS.from_pretrained(MODEL_ID, {
    device: backend === "webgpu" ? "webgpu" : "wasm",
    // "wasm" is the small (about 92 MB) model; the other two use the full one (about 326 MB).
    dtype: backend === "wasm" ? "q8" : "fp32",
    progress_callback: (info) => {
      if (info.status !== "progress") return;
      bytesByFile.set(info.file, info.loaded);
      scope.postMessage({ type: "progress", downloadedBytes: [...bytesByFile.values()].reduce((sum, n) => sum + n, 0) });
    },
  });
  scope.postMessage({ type: "ready", loadMs: performance.now() - started });
}

async function speak(id: number, sentences: string[]): Promise<void> {
  if (!model) throw new Error("Load the voice first.");
  for (const [index, sentence] of sentences.entries()) {
    const started = performance.now();
    const audio = await model.generate(sentence, { voice: VOICE, speed: 1 });
    const samples = shapeSentence(audio.audio, audio.sampling_rate, sentence);
    scope.postMessage({ type: "chunk", id, index, samples, rate: audio.sampling_rate, generateMs: performance.now() - started }, [samples.buffer]);
  }
  scope.postMessage({ type: "done", id });
}

scope.onmessage = (event) => {
  const request = event.data;
  const task = request.type === "load" ? load(request.backend) : speak(request.id, request.sentences);
  task.catch((error: unknown) => {
    scope.postMessage({ type: "error", message: error instanceof Error ? error.message : String(error) });
  });
};
