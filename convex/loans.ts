import { ConvexError, v } from "convex/values";
import type { Doc } from "./_generated/dataModel";
import { mutation, query, type QueryCtx } from "./_generated/server";
import { displayName, requireAdmin, requireViewer } from "./lib/auth";
import { isIsoDate, rangesOverlap, requireIsoDate, todayUtc } from "./lib/dates";
import { approvedLoansFor, latestAutomation } from "./lib/loans";
import { enqueueLoanNotification } from "./notifications";

const MAX_LOAN_DAYS = 30;

async function describe(ctx: QueryCtx, loan: Doc<"loans">, viewpoint: "borrower" | "lender" | "admin", today: string) {
  const [tool, borrower, lender] = await Promise.all([
    ctx.db.get(loan.toolId),
    ctx.db.get(loan.borrowerId),
    ctx.db.get(loan.lenderId),
  ]);
  return {
    _id: loan._id,
    toolName: tool?.name ?? "Deleted tool",
    startDate: loan.startDate,
    endDate: loan.endDate,
    status: loan.status,
    overdue: loan.status === "approved" && loan.endDate < today,
    // Each side sees the other party's first name only.
    borrowerName: viewpoint === "borrower" ? "You" : displayName(borrower),
    lenderName: viewpoint === "lender" ? "You" : displayName(lender),
    lenderTrusted: lender?.trustedLender ?? false,
    automation: await latestAutomation(ctx, loan._id),
  };
}

export const request = mutation({
  args: { toolId: v.id("tools"), startDate: v.string(), endDate: v.string() },
  handler: async (ctx, { toolId, startDate, endDate }) => {
    const viewer = await requireViewer(ctx);
    const tool = await ctx.db.get(toolId);
    if (!tool) throw new ConvexError("Tool not found.");
    if (tool.ownerId === viewer._id) throw new ConvexError("You can't borrow your own tool.");
    if (!isIsoDate(startDate) || !isIsoDate(endDate)) throw new ConvexError("Use valid dates.");
    if (startDate < todayUtc()) throw new ConvexError("Start date can't be in the past.");
    if (endDate < startDate) throw new ConvexError("End date must be on or after the start date.");
    const days = (Date.parse(endDate) - Date.parse(startDate)) / 86_400_000 + 1;
    if (days > MAX_LOAN_DAYS) throw new ConvexError(`Loans are limited to ${MAX_LOAN_DAYS} days.`);

    const clash = (await approvedLoansFor(ctx, toolId)).some((l) =>
      rangesOverlap(l.startDate, l.endDate, startDate, endDate),
    );
    if (clash) throw new ConvexError("The tool is already booked for some of those dates.");

    const mine = await ctx.db
      .query("loans")
      .withIndex("by_borrower", (q) => q.eq("borrowerId", viewer._id))
      .collect();
    if (mine.some((l) => l.toolId === toolId && l.status === "requested")) {
      throw new ConvexError("You already have a pending request for this tool.");
    }

    const loanId = await ctx.db.insert("loans", {
      toolId,
      borrowerId: viewer._id,
      lenderId: tool.ownerId,
      startDate,
      endDate,
      status: "requested",
    });
    const loan = (await ctx.db.get(loanId))!;
    await enqueueLoanNotification(ctx, loan, "loan.requested", tool.ownerId);
    return loanId;
  },
});

/** Lender approves or declines a pending request on their own tool. */
export const respond = mutation({
  args: { loanId: v.id("loans"), decision: v.union(v.literal("approve"), v.literal("decline")) },
  handler: async (ctx, { loanId, decision }) => {
    const viewer = await requireViewer(ctx);
    const loan = await ctx.db.get(loanId);
    if (!loan || loan.lenderId !== viewer._id) throw new ConvexError("Request not found.");
    if (loan.status !== "requested") throw new ConvexError(`This request is already ${loan.status}.`);

    if (decision === "approve") {
      const clash = (await approvedLoansFor(ctx, loan.toolId)).some((l) =>
        rangesOverlap(l.startDate, l.endDate, loan.startDate, loan.endDate),
      );
      if (clash) throw new ConvexError("Those dates now overlap another approved loan.");
    }
    const status = decision === "approve" ? "approved" : "declined";
    await ctx.db.patch(loanId, { status });
    await enqueueLoanNotification(ctx, { ...loan, status }, `loan.${status}`, loan.borrowerId);
  },
});

/** Borrower withdraws their own pending request. */
export const cancel = mutation({
  args: { loanId: v.id("loans") },
  handler: async (ctx, { loanId }) => {
    const viewer = await requireViewer(ctx);
    const loan = await ctx.db.get(loanId);
    if (!loan || loan.borrowerId !== viewer._id) throw new ConvexError("Request not found.");
    if (loan.status !== "requested") throw new ConvexError("Only pending requests can be cancelled.");
    await ctx.db.patch(loanId, { status: "cancelled" });
    await enqueueLoanNotification(ctx, { ...loan, status: "cancelled" }, "loan.cancelled", loan.lenderId);
  },
});

/** The lender confirms the tool came back. */
export const markReturned = mutation({
  args: { loanId: v.id("loans") },
  handler: async (ctx, { loanId }) => {
    const viewer = await requireViewer(ctx);
    const loan = await ctx.db.get(loanId);
    if (!loan || loan.lenderId !== viewer._id) throw new ConvexError("Loan not found.");
    if (loan.status !== "approved") throw new ConvexError("Only approved loans can be marked returned.");
    await ctx.db.patch(loanId, { status: "returned", returnedAt: Date.now() });
    await enqueueLoanNotification(ctx, { ...loan, status: "returned" }, "loan.returned", loan.borrowerId);
  },
});

export const myRequests = query({
  args: { today: v.string() },
  handler: async (ctx, args) => {
    const today = requireIsoDate(args.today);
    const viewer = await requireViewer(ctx);
    const loans = await ctx.db
      .query("loans")
      .withIndex("by_borrower", (q) => q.eq("borrowerId", viewer._id))
      .order("desc")
      .collect();
    return await Promise.all(loans.map((l) => describe(ctx, l, "borrower", today)));
  },
});

export const incomingRequests = query({
  args: { today: v.string() },
  handler: async (ctx, args) => {
    const today = requireIsoDate(args.today);
    const viewer = await requireViewer(ctx);
    const loans = await ctx.db
      .query("loans")
      .withIndex("by_lender", (q) => q.eq("lenderId", viewer._id))
      .order("desc")
      .collect();
    return await Promise.all(loans.map((l) => describe(ctx, l, "lender", today)));
  },
});

export const allForAdmin = query({
  args: { today: v.string() },
  handler: async (ctx, args) => {
    const today = requireIsoDate(args.today);
    await requireAdmin(ctx);
    const loans = await ctx.db.query("loans").order("desc").take(500);
    return await Promise.all(loans.map((l) => describe(ctx, l, "admin", today)));
  },
});
