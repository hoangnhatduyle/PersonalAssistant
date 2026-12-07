import { CallPreferences } from "@/components/arthur/CallPreferences";
import { CallSettings } from "@/components/arthur/CallSettings";

export default function ArthurCallsPage() {
  return (
    <div className="flex flex-col gap-4">
      <CallPreferences />
      <CallSettings />
    </div>
  );
}
