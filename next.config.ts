import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  async redirects() {
    return [
      // About me moved from the Library to the Arthur tab; keep old links and installed apps working.
      { source: "/library/about", destination: "/arthur/about", permanent: false },
      { source: "/arthur", destination: "/arthur/about", permanent: false },
    ];
  },
  // SPEC-INFRA-007: these are only ever required at runtime from inside
  // src/lib/knowledge/media-worker/extract-worker.mjs, a worker_threads
  // entry file loaded by absolute path (never a static import) — bundling
  // them fails the build, since @ffmpeg-installer/@ffprobe-installer locate
  // their platform binary via a dynamic `require()` no static bundler can
  // resolve. `sharp` is already externalized by Next's own default list.
  serverExternalPackages: ["fluent-ffmpeg", "@ffmpeg-installer/ffmpeg", "@ffprobe-installer/ffprobe", "file-type"],
};

export default nextConfig;
