import { v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { internalAction, internalMutation, internalQuery, type MutationCtx } from "./_generated/server";
import { displayName } from "./lib/auth";
import { SIGNATURE_HEADER, TIMESTAMP_HEADER, requireSecret, sign } from "./lib/signing";

const MAX_ATTEMPTS = 5;
const BASE_BACKOFF_MS = 30_000;

export type LoanEvent = "loan.requested" | "loan.approved" | "loan.declined" | "loan.cancelled" | "loan.returned";

/**
 * Queue a "request notification" for n8n. Called inside the mutation that
 * changed the loan, so the event is recorded atomically with the change.
 *
 * The event key (`loanId:event`) makes this idempotent: the same transition
 * never produces two notifications, however often delivery is retried.
 */
export async function enqueueLoanNotification(
  ctx: MutationCtx,
  loan: Doc<"loans">,
  event: LoanEvent,
  recipientId: Id<"users">,
) {
  const eventKey = `${loan._id}:${event}`;
  const existing = await ctx.db
    .query("automationEvents")
    .withIndex("by_key", (q) => q.eq("eventKey", eventKey))
    .unique();
  if (existing) return;

  const [recipient, tool] = await Promise.all([ctx.db.get(recipientId), ctx.db.get(loan.toolId)]);
  // Data minimisation: only what the message needs. No user IDs, no other
  // party's contact details, no description or condition.
  const payload = JSON.stringify({
    eventKey,
    event,
    loanId: loan._id,
    toolName: tool?.name ?? "a tool",
    startDate: loan.startDate,
    endDate: loan.endDate,
    recipient: { firstName: displayName(recipient), email: recipient?.email ?? null },
  });

  const eventId = await ctx.db.insert("automationEvents", {
    eventKey,
    loanId: loan._id,
    kind: "request_notification",
    status: "pending",
    attempts: 0,
    payload,
    updatedAt: Date.now(),
  });
  await ctx.scheduler.runAfter(0, internal.notifications.deliver, { eventId });
}

export const getEvent = internalQuery({
  args: { eventId: v.id("automationEvents") },
  handler: (ctx, { eventId }) => ctx.db.get(eventId),
});

export const recordAttempt = internalMutation({
  args: {
    eventId: v.id("automationEvents"),
    ok: v.boolean(),
    error: v.optional(v.string()),
  },
  handler: async (ctx, { eventId, ok, error }) => {
    const event = await ctx.db.get(eventId);
    if (!event || event.status === "sent") return;
    const attempts = event.attempts + 1;
    if (ok) {
      await ctx.db.patch(eventId, { status: "sent", attempts, lastError: undefined, updatedAt: Date.now() });
      return;
    }
    const giveUp = attempts >= MAX_ATTEMPTS;
    await ctx.db.patch(eventId, {
      status: giveUp ? "failed" : "pending",
      attempts,
      lastError: error,
      updatedAt: Date.now(),
    });
    if (!giveUp) {
      // Exponential backoff: 30s, 60s, 120s, 240s.
      const delay = BASE_BACKOFF_MS * 2 ** (attempts - 1);
      await ctx.scheduler.runAfter(delay, internal.notifications.deliver, { eventId });
    } else {
      console.error(`[automation] giving up on ${event.eventKey} after ${attempts} attempts: ${error}`);
    }
  },
});

/** POST the signed event to the n8n webhook. */
export const deliver = internalAction({
  args: { eventId: v.id("automationEvents") },
  handler: async (ctx, { eventId }) => {
    const event = await ctx.runQuery(internal.notifications.getEvent, { eventId });
    if (!event || event.status === "sent" || !event.payload) return;

    const url = process.env.N8N_REQUEST_WEBHOOK_URL;
    if (!url) {
      await ctx.runMutation(internal.notifications.recordAttempt, {
        eventId,
        ok: false,
        error: "N8N_REQUEST_WEBHOOK_URL is not set",
      });
      return;
    }

    try {
      const timestamp = String(Date.now());
      const signature = await sign(requireSecret(), timestamp, event.payload);
      const res = await fetch(url, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          [TIMESTAMP_HEADER]: timestamp,
          [SIGNATURE_HEADER]: signature,
          "idempotency-key": event.eventKey,
        },
        body: event.payload,
        signal: AbortSignal.timeout(10_000),
      });
      await ctx.runMutation(internal.notifications.recordAttempt, {
        eventId,
        ok: res.ok,
        error: res.ok ? undefined : `n8n responded ${res.status}`,
      });
    } catch (err) {
      await ctx.runMutation(internal.notifications.recordAttempt, {
        eventId,
        ok: false,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  },
});
