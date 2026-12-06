/** "09:30" (24-hour, as an appointment's time is stored) for minutes since midnight. */
export function formatMinutesAsClock(minutes: number): string {
  return `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
}
