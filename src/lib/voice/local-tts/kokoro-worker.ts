/**
 * Runs the Kokoro George voice off the main thread. The model is fetched from
 * Hugging Face on first load and kept in the browser's Cache storage.
 */
import { env } from "@huggingface/transformers";
import { KokoroTTS } from "kokoro-js";
import { shapeSentence } from "./pauses";
import type { WorkerRequest, WorkerResponse } from "./protocol";
import { findVariant } from "./variants";

const MODEL_ID = "onnx-community/Kokoro-82M-v1.0-ONNX";
const VOICE = "bm_george";

const scope = self as unknown as {
  postMessage(message: WorkerResponse, transfer?: Transferable[]): void;
  onmessage: ((event: MessageEvent<WorkerRequest>) => void) | null;
};

let model: KokoroTTS | null = null;

async function load(variantId: string): Promise<void> {
  const { device, dtype, threads } = findVariant(variantId);
  const wasm = env.backends.onnx.wasm;
  // Must be set before the first model is created; each load uses a fresh worker.
  if (wasm && threads) wasm.numThreads = threads;
  const started = performance.now();
  const bytesByFile = new Map<string, number>();
  model = await KokoroTTS.from_pretrained(MODEL_ID, {
    device,
    dtype,
    progress_callback: (info) => {
      if (info.status !== "progress") return;
      bytesByFile.set(info.file, info.loaded);
      scope.postMessage({ type: "progress", downloadedBytes: [...bytesByFile.values()].reduce((sum, n) => sum + n, 0) });
    },
  });
  scope.postMessage({ type: "ready", loadMs: performance.now() - started, threads: wasm?.numThreads });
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
  const task = request.type === "load" ? load(request.variantId) : speak(request.id, request.sentences);
  task.catch((error: unknown) => {
    scope.postMessage({ type: "error", message: error instanceof Error ? error.message : String(error) });
  });
};
