/** The model and runtime combinations the voice lab can time on a device. */
export interface LabVariant {
  id: string;
  label: string;
  device: "wasm" | "webgpu";
  dtype: "fp32" | "fp16" | "q8" | "q4" | "q4f16";
  /** CPU threads; omitted leaves the runtime's own choice. */
  threads?: number;
}

export const LAB_VARIANTS: readonly LabVariant[] = [
  { id: "small-auto", label: "CPU small, default threads", device: "wasm", dtype: "q8" },
  { id: "small-1", label: "CPU small, 1 thread", device: "wasm", dtype: "q8", threads: 1 },
  { id: "small-4", label: "CPU small, 4 threads", device: "wasm", dtype: "q8", threads: 4 },
  { id: "full-4", label: "CPU full, 4 threads", device: "wasm", dtype: "fp32", threads: 4 },
  { id: "gpu-fp16", label: "GPU half-size (fp16)", device: "webgpu", dtype: "fp16" },
  { id: "gpu-q4f16", label: "GPU compact (q4f16)", device: "webgpu", dtype: "q4f16" },
  { id: "gpu-q4", label: "GPU q4", device: "webgpu", dtype: "q4" },
];

export function findVariant(id: string): LabVariant {
  const variant = LAB_VARIANTS.find((candidate) => candidate.id === id);
  if (!variant) throw new Error(`Unknown voice variant: ${id}`);
  return variant;
}
