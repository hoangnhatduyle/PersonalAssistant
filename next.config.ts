import type { NextConfig } from "next";

// Temporary, for /voice-lab: cross-origin isolation lets the on-device voice use
// several CPU threads (single-threaded it is slower than speech). The worker
// scripts under /_next/static need the embedder policy too.
const EMBEDDER_POLICY = { key: "Cross-Origin-Embedder-Policy", value: "require-corp" };

const nextConfig: NextConfig = {
  headers: async () => [
    { source: "/voice-lab", headers: [{ key: "Cross-Origin-Opener-Policy", value: "same-origin" }, EMBEDDER_POLICY] },
    { source: "/_next/static/:path*", headers: [EMBEDDER_POLICY] },
  ],
  // SPEC-INFRA-007: these are only ever required at runtime from inside
  // src/lib/knowledge/media-worker/extract-worker.mjs, a worker_threads
  // entry file loaded by absolute path (never a static import) — bundling
  // them fails the build, since @ffmpeg-installer/@ffprobe-installer locate
  // their platform binary via a dynamic `require()` no static bundler can
  // resolve. `sharp` is already externalized by Next's own default list.
  serverExternalPackages: ["fluent-ffmpeg", "@ffmpeg-installer/ffmpeg", "@ffprobe-installer/ffprobe", "file-type"],
};

export default nextConfig;
