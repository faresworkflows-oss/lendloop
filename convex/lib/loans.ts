import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";

type Ctx = QueryCtx | MutationCtx;

export type Availability = "available" | "on_loan";

/** A tool is on loan when an approved, unreturned loan has already started. */
export async function availabilityOf(ctx: Ctx, toolId: Id<"tools">, today: string): Promise<Availability> {
  const loans = await ctx.db
    .query("loans")
    .withIndex("by_tool", (q) => q.eq("toolId", toolId))
    .collect();
  const active = loans.some((l) => l.status === "approved" && l.startDate <= today);
  return active ? "on_loan" : "available";
}

export async function approvedLoansFor(ctx: Ctx, toolId: Id<"tools">): Promise<Doc<"loans">[]> {
  const loans = await ctx.db
    .query("loans")
    .withIndex("by_tool", (q) => q.eq("toolId", toolId))
    .collect();
  return loans.filter((l) => l.status === "approved");
}

/** Latest automation activity for a loan, for the "Reminder sent 2 days ago" line. */
export async function latestAutomation(ctx: Ctx, loanId: Id<"loans">) {
  const events = await ctx.db
    .query("automationEvents")
    .withIndex("by_loan", (q) => q.eq("loanId", loanId))
    .collect();
  if (events.length === 0) return null;
  const last = events.reduce((a, b) => (b.updatedAt > a.updatedAt ? b : a));
  return { kind: last.kind, status: last.status, at: last.updatedAt };
}
