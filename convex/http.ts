import { httpRouter } from "convex/server";
import { internal } from "./_generated/api";
import { httpAction } from "./_generated/server";
import { todayUtc } from "./lib/dates";
import { OVERDUE_SIGNING_BODY, SIGNATURE_HEADER, TIMESTAMP_HEADER, requireSecret, verify } from "./lib/signing";

const http = httpRouter();

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });



http.route({
  path: "/n8n/overdue-loans",
  method: "GET",
  handler: httpAction(async (ctx, req) => {
    const check = await verify(
      requireSecret(),
      req.headers.get(TIMESTAMP_HEADER),
      req.headers.get(SIGNATURE_HEADER),
      OVERDUE_SIGNING_BODY,
    );
    if (!check.ok) return json(401, { error: check.reason });
    const loans = await ctx.runQuery(internal.automation.overdueLoans, { today: todayUtc() });
    return json(200, { loans });
  }),
});

http.route({
  path: "/n8n/reminder-status",
  method: "POST",
  handler: httpAction(async (ctx, req) => {
    const body = await req.text();
    if (body.length > 10_000) return json(413, { error: "payload too large" });
    const check = await verify(
      requireSecret(),
      req.headers.get(TIMESTAMP_HEADER),
      req.headers.get(SIGNATURE_HEADER),
      body,
    );
    if (!check.ok) return json(401, { error: check.reason });

    let parsed: unknown;
    try {
      parsed = JSON.parse(body);
    } catch {
      return json(400, { error: "invalid JSON" });
    }
    const p = parsed as { loanId?: unknown; reminderDate?: unknown; status?: unknown; error?: unknown };
    if (
      typeof p.loanId !== "string" ||
      typeof p.reminderDate !== "string" ||
      (p.status !== "sent" && p.status !== "failed")
    ) {
      return json(400, { error: "expected { loanId, reminderDate, status: 'sent' | 'failed' }" });
    }
    const result = await ctx.runMutation(internal.automation.recordReminder, {
      loanId: p.loanId,
      reminderDate: p.reminderDate,
      status: p.status,
      error: typeof p.error === "string" ? p.error : undefined,
    });
    return json(result.ok ? 200 : 422, result);
  }),
});

export default http;
