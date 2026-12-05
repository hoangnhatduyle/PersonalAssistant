/** Messages between the page and the on-device voice worker (kokoro-worker.ts). */
export type WorkerRequest = { type: "load"; variantId: string } | { type: "speak"; id: number; sentences: string[] };

export type WorkerResponse =
  | { type: "progress"; downloadedBytes: number }
  | { type: "ready"; loadMs: number; threads: number | undefined }
  | { type: "chunk"; id: number; index: number; samples: Float32Array; rate: number; generateMs: number }
  | { type: "done"; id: number }
  | { type: "error"; message: string };
