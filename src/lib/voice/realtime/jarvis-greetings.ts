/**
 * The line that opens a Jarvis call. The app picks it (rather than asking the
 * model to vary) so it fits the user's time of day and really does change.
 * Kept short: every character is spoken, and billed, by the voice engine.
 */
const GREETINGS = {
  morning: ["Good morning, sir.", "Good morning, sir. Arthur here.", "Morning, sir. At your service.", "Good morning, sir. Where shall we begin?"],
  afternoon: ["Good afternoon, sir.", "Welcome back, sir.", "Arthur, at your service, sir.", "Good afternoon, sir. What can I do?"],
  evening: ["Good evening, sir.", "Welcome home, sir.", "Arthur here, sir. How may I help?", "At your service, sir."],
  night: ["Burning the midnight oil, sir?", "Still up, sir? Arthur's listening.", "A late one, sir. How can I help?", "At this late hour, sir? Of course."],
} as const;

export type PartOfDay = keyof typeof GREETINGS;

export function partOfDay(hour: number): PartOfDay {
  if (hour < 5 || hour >= 22) return "night";
  if (hour < 12) return "morning";
  return hour < 17 ? "afternoon" : "evening";
}

export function pickJarvisGreeting(now: Date, timezone: string, random: () => number = Math.random): string {
  const hour = Number(new Intl.DateTimeFormat("en-US", { timeZone: timezone, hour: "numeric", hourCycle: "h23" }).format(now));
  const lines = GREETINGS[partOfDay(hour)];
  return lines[Math.min(lines.length - 1, Math.floor(random() * lines.length))];
}
