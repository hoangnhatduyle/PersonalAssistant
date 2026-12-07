import { IncomingCall } from "@/components/arthur/IncomingCall";

export default async function IncomingCallPage({ searchParams }: PageProps<"/incoming-call">) {
  const { at, missed, urgent } = await searchParams;
  return <IncomingCall key={`${at}-${missed}`} sentAt={Number(at) || 0} missed={missed === "1"} urgent={urgent === "1"} />;
}
