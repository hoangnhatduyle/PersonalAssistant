import type { Metadata, Viewport } from "next";
import { Space_Grotesk, IBM_Plex_Sans } from "next/font/google";
import "./globals.css";
import { Providers } from "./providers";
import { ServiceWorkerRegister } from "./service-worker-register";
import { LaunchSplash } from "@/components/arthur/LaunchSplash";
import { IOS_STARTUP_IMAGES } from "@/lib/pwa/startup-images";

// Named *-raw: globals.css's @theme inline maps these to Tailwind's
// --font-display/--font-sans utility vars — same names would self-reference.
const spaceGrotesk = Space_Grotesk({
  variable: "--font-display-raw",
  subsets: ["latin"],
  weight: ["500", "600", "700"],
});

const ibmPlexSans = IBM_Plex_Sans({
  variable: "--font-body-raw",
  subsets: ["latin"],
  weight: ["400", "500", "600"],
});

export const metadata: Metadata = {
  title: "Arthur",
  description: "Courses, deadlines, tasks, notes, and a voice-driven assistant with cited knowledge lookup.",
  appleWebApp: {
    capable: true,
    title: "Arthur",
    // Solid, not translucent: the page starts below the status bar, where iOS would otherwise blur it.
    statusBarStyle: "black",
    startupImage: IOS_STARTUP_IMAGES,
  },
  // Next emits only the unprefixed name; iOS reads launch images with this one.
  other: { "apple-mobile-web-app-capable": "yes" },
};

export const viewport: Viewport = {
  themeColor: "#070b17",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className={`${spaceGrotesk.variable} ${ibmPlexSans.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col bg-bg-void text-text-primary">
        <LaunchSplash />
        <ServiceWorkerRegister />
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
