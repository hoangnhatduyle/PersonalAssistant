import { Suspense } from "react";
import { AboutBrowser } from "@/components/about/AboutBrowser";

export default function LibraryAboutPage() {
  // AboutBrowser reads the view from the URL (useSearchParams), which requires a Suspense boundary.
  return (
    <Suspense fallback={null}>
      <AboutBrowser />
    </Suspense>
  );
}
