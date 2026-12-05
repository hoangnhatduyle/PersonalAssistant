"use client";

import { useEffect, useRef, useState } from "react";
import { splitSentences } from "@/lib/voice/local-tts/pauses";
import { SpeechQueue } from "@/lib/voice/local-tts/speech-queue";
import { findVariant } from "@/lib/voice/local-tts/variants";
import type { WorkerRequest, WorkerResponse } from "@/lib/voice/local-tts/protocol";
import { loudLevel, openMicMeter } from "./mic-meter";

/** Left in storage during heavy work: if it is still there on load, the page died mid-way. */
const STAGE_KEY = "voice-lab:stage";
const QUIET_BASELINE_MS = 1500;

export type LabState = "idle" | "loading" | "ready" | "speaking";

interface Utterance {
  id: number;
  startedAt: number;
  queue: SpeechQueue;
  audioSeconds: number;
  generateMs: number;
  lateMs: number;
  onDone: () => void;
}

const wait = (ms: number) => new Promise((resolve) => window.setTimeout(resolve, ms));
const megabytes = (bytes: number) => `${(bytes / 1e6).toFixed(0)} MB`;

/** iOS 16.4+: "playback" is heard even with the ring switch on silent. */
function setAudioSession(type: "playback" | "play-and-record") {
  const session = (navigator as Navigator & { audioSession?: { type: string } }).audioSession;
  if (session) session.type = type;
}

async function describeDevice(): Promise<string[]> {
  const estimate = await navigator.storage?.estimate?.();
  const cached = "caches" in window ? (await caches.keys()).join(", ") : "unavailable";
  return [
    `Browser: ${navigator.userAgent}`,
    `Installed app (PWA): ${window.matchMedia("(display-mode: standalone)").matches ? "yes" : "no"}`,
    `WebGPU: ${"gpu" in navigator ? "available" : "not available"}; CPU threads: ${navigator.hardwareConcurrency}; multi-threading: ${window.crossOriginIsolated ? "on" : "off"}`,
    `Storage used: ${megabytes(estimate?.usage ?? 0)} of ${megabytes(estimate?.quota ?? 0)}; saved caches: ${cached || "none"}`,
  ];
}

export function useVoiceLab() {
  const [state, setState] = useState<LabState>("idle");
  const [downloaded, setDownloaded] = useState("");
  const [variantId, setVariantId] = useState<string | null>(null);
  const variantRef = useRef("");
  const [log, setLog] = useState<string[]>([]);
  const workerRef = useRef<Worker | null>(null);
  const contextRef = useRef<AudioContext | null>(null);
  const utteranceRef = useRef<Utterance | null>(null);
  const nextIdRef = useRef(0);

  const add = (...lines: string[]) => setLog((previous) => [...previous, ...lines]);

  const settle = (next: LabState) => {
    localStorage.removeItem(STAGE_KEY);
    setState(next);
  };

  useEffect(() => {
    let isActive = true;
    const crashedDuring = localStorage.getItem(STAGE_KEY);
    localStorage.removeItem(STAGE_KEY);
    void describeDevice().then((lines) => {
      if (!isActive) return;
      const warning = crashedDuring ? [`WARNING: the page closed or reloaded during "${crashedDuring}" last time (possible crash).`] : [];
      setLog((previous) => [...warning, ...lines, ...previous]);
    });
    return () => {
      isActive = false;
      workerRef.current?.terminate();
      utteranceRef.current?.queue.stop();
      void contextRef.current?.close();
    };
  }, []);

  const finishUtterance = () => {
    const current = utteranceRef.current;
    if (!current) return;
    const speed = current.audioSeconds / (current.generateMs / 1000);
    add(`Generated ${current.audioSeconds.toFixed(1)}s of speech in ${(current.generateMs / 1000).toFixed(1)}s (${speed.toFixed(1)}x real time); late gaps: ${current.lateMs} ms`);
    window.setTimeout(() => {
      settle("ready");
      current.onDone();
    }, current.queue.remainingMs());
  };

  const handleChunk = (chunk: Extract<WorkerResponse, { type: "chunk" }>) => {
    const current = utteranceRef.current;
    if (!current || chunk.id !== current.id) return;
    if (chunk.index === 0) add(`First sound after ${((performance.now() - current.startedAt) / 1000).toFixed(2)}s`);
    current.audioSeconds += chunk.samples.length / chunk.rate;
    current.generateMs += chunk.generateMs;
    current.lateMs += current.queue.enqueue(chunk.samples, chunk.rate);
  };

  const handleMessage = (message: WorkerResponse) => {
    if (message.type === "progress") setDownloaded(megabytes(message.downloadedBytes));
    if (message.type === "chunk") handleChunk(message);
    if (message.type === "done") finishUtterance();
    if (message.type === "ready") {
      add(`Voice ready in ${(message.loadMs / 1000).toFixed(1)}s (CPU threads used: ${message.threads || "default"})`);
      setVariantId(variantRef.current);
      settle("ready");
    }
    if (message.type === "error") fail(message.message);
  };

  const fail = (message: string) => {
    add(`ERROR: ${message}`);
    setVariantId(null);
    utteranceRef.current?.onDone();
    workerRef.current?.terminate();
    workerRef.current = null;
    settle("idle");
  };

  const send = (request: WorkerRequest) => workerRef.current?.postMessage(request);

  const load = (id: string) => {
    const { label } = findVariant(id);
    variantRef.current = id;
    setVariantId(null);
    localStorage.setItem(STAGE_KEY, `loading (${label})`);
    setState("loading");
    setDownloaded("");
    add(`--- Loading: ${label}`);
    workerRef.current?.terminate();
    const worker = new Worker(new URL("../../lib/voice/local-tts/kokoro-worker.ts", import.meta.url), { type: "module" });
    worker.onmessage = (event: MessageEvent<WorkerResponse>) => handleMessage(event.data);
    worker.onerror = (event) => fail(event.message || "The voice worker stopped unexpectedly.");
    workerRef.current = worker;
    send({ type: "load", variantId: id });
  };

  /** Must be called from a tap: iOS only starts audio after a user gesture. */
  const audioContext = () => {
    contextRef.current ??= new AudioContext();
    void contextRef.current.resume();
    return contextRef.current;
  };

  const play = (text: string, onDone: () => void = () => undefined) => {
    localStorage.setItem(STAGE_KEY, `speaking (${findVariant(variantRef.current).label})`);
    setState("speaking");
    utteranceRef.current?.queue.stop();
    nextIdRef.current += 1;
    utteranceRef.current = { id: nextIdRef.current, startedAt: performance.now(), queue: new SpeechQueue(audioContext()), audioSeconds: 0, generateMs: 0, lateMs: 0, onDone };
    send({ type: "speak", id: nextIdRef.current, sentences: splitSentences(text) });
  };

  const speak = (text: string) => {
    setAudioSession("playback");
    add(`--- Speaking (${text.length} characters)`);
    play(text);
  };

  const echoTest = async (text: string) => {
    setAudioSession("play-and-record");
    const context = audioContext();
    try {
      setState("speaking");
      const meter = await openMicMeter(context);
      add("--- Echo test: stay quiet");
      await wait(QUIET_BASELINE_MS);
      const quiet = loudLevel(meter.take());
      play(text, () => {
        const during = loudLevel(meter.take());
        meter.close();
        add(`Mic level: ${quiet.toFixed(4)} in silence, ${during.toFixed(4)} while George spoke (${(during / Math.max(quiet, 0.0001)).toFixed(1)}x)`);
      });
    } catch (error) {
      add(`ERROR: microphone unavailable (${error instanceof Error ? error.message : String(error)})`);
      settle("ready");
    }
  };

  return { state, variantId, downloaded, log, load, speak, echoTest };
}
