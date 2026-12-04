/** Messages between the page and the on-device voice worker (kokoro-worker.ts). */
export type VoiceBackend = "wasm" | "wasm-full" | "webgpu";

export type WorkerRequest = { type: "load"; backend: VoiceBackend } | { type: "speak"; id: number; sentences: string[] };

export type WorkerResponse =
  | { type: "progress"; downloadedBytes: number }
  | { type: "ready"; loadMs: number }
  | { type: "chunk"; id: number; index: number; samples: Float32Array; rate: number; generateMs: number }
  | { type: "done"; id: number }
  | { type: "error"; message: string };
