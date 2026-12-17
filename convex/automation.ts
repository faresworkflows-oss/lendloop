import { v } from "convex/values";
import { internalMutation, internalQuery } from "./_generated/server";
import { displayName } from "./lib/auth";
import { daysBetween, isIsoDate } from "./lib/dates";

export const reminderKey = (loanId: string, date: string) => `overdue:${loanId}:${date}`;

/**
 * Approved loans past their end date that have not had a reminder today.
 * Returns only what a reminder needs: first name, email, tool name, due date.
 */
export const overdueLoans = internalQuery({
  args: { today: v.string() },
  handler: async (ctx, { today }) => {
    const loans = await ctx.db
      .query("loans")
      .withIndex("by_status_and_end", (q) => q.eq("status", "approved").lt("endDate", today))
      .collect();

    const result = [];
    for (const loan of loans) {
      const sentToday = await ctx.db
        .query("automationEvents")
        .withIndex("by_key", (q) => q.eq("eventKey", reminderKey(loan._id, today)))
        .unique();
      if (sentToday?.status === "sent") continue;

      const [borrower, tool] = await Promise.all([ctx.db.get(loan.borrowerId), ctx.db.get(loan.toolId)]);
      if (!borrower?.email) continue;
      result.push({
        loanId: loan._id,
        reminderDate: today,
        borrower: { firstName: displayName(borrower), email: borrower.email },
        toolName: tool?.name ?? "a tool",
        dueDate: loan.endDate,
        daysOverdue: daysBetween(loan.endDate, today),
      });
    }
    return result;
  },
});

/**
 * Write-back from n8n. Idempotent on (loan, reminder date): a retried or
 * re-run workflow updates the same row instead of creating a duplicate, and a
 * "sent" result is never downgraded by a late failure report.
 */
export const recordReminder = internalMutation({
  args: {
    loanId: v.string(),
    reminderDate: v.string(),
    status: v.union(v.literal("sent"), v.literal("failed")),
    error: v.optional(v.string()),
  },
  handler: async (ctx, { loanId, reminderDate, status, error }) => {
    const id = ctx.db.normalizeId("loans", loanId);
    if (!id || !isIsoDate(reminderDate)) return { ok: false as const, reason: "invalid loan or date" };
    const loan = await ctx.db.get(id);
    if (!loan) return { ok: false as const, reason: "loan not found" };

    const eventKey = reminderKey(id, reminderDate);
    const existing = await ctx.db
      .query("automationEvents")
      .withIndex("by_key", (q) => q.eq("eventKey", eventKey))
      .unique();

    if (existing) {
      if (existing.status === "sent") return { ok: true as const, duplicate: true };
      await ctx.db.patch(existing._id, {
        status,
        attempts: existing.attempts + 1,
        lastError: status === "failed" ? error?.slice(0, 500) : undefined,
        updatedAt: Date.now(),
      });
      return { ok: true as const, duplicate: false };
    }

    await ctx.db.insert("automationEvents", {
      eventKey,
      loanId: id,
      kind: "overdue_reminder",
      status,
      attempts: 1,
      lastError: status === "failed" ? error?.slice(0, 500) : undefined,
      updatedAt: Date.now(),
    });
    return { ok: true as const, duplicate: false };
  },
});
