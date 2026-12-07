import { serverErrorResponse, successResponse, unauthorizedResponse } from "@/lib/api/response";
import { dispatchArthurCalls } from "@/lib/arthur-calls/dispatch";
import { requireEnv } from "@/lib/env";
import { sendPush } from "@/lib/push/send-push";
import { createServiceRoleClient } from "@/lib/supabase/service";

/** The longest burst of alerts, plus the lookups before it. */
export const maxDuration = 60;

/**
 * POST /api/cron/arthur-calls -- invoked every 5 minutes by an external
 * cron service, never by an end user: shared-secret bearer token and a
 * service-role client, like send-reminder-pushes.
 */
export async function POST(request: Request) {
  if (request.headers.get("authorization") !== `Bearer ${requireEnv("CRON_SECRET")}`) return unauthorizedResponse();

  try {
    const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
    return successResponse(await dispatchArthurCalls(createServiceRoleClient(), { send: sendPush, sleep }));
  } catch (error) {
    return serverErrorResponse("Arthur call dispatch failed", error);
  }
}
