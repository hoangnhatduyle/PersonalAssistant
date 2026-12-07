import { IncomingCall } from "@/components/arthur/IncomingCall";
import { findPlacedCall } from "@/lib/arthur-calls/call-record";
import { createClient, getAuthenticatedUser } from "@/lib/supabase/server";

export default async function IncomingCallPage({ searchParams }: PageProps<"/incoming-call">) {
  const { at, missed, urgent, call } = await searchParams;
  const supabase = await createClient();
  const user = await getAuthenticatedUser(supabase);
  const placed = user ? await findPlacedCall(supabase, user.id, call) : null;

  return (
    <IncomingCall
      key={`${at}-${missed}`}
      sentAt={Number(at) || 0}
      missed={missed === "1"}
      urgent={urgent === "1"}
      callId={placed ? (call as string) : undefined}
      reason={placed?.reason}
    />
  );
}
