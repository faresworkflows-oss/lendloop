import { internalMutation } from "./_generated/server";
import { todayUtc } from "./lib/dates";
import { enqueueLoanNotification } from "./notifications";

const addDays = (iso: string, days: number) =>
  new Date(Date.parse(`${iso}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

/**
 * Demo data for local testing: `npx convex run seed:demo`.
 * Internal, so it can't be called from the browser. Skips if users exist.
 */
export const demo = internalMutation({
  args: {},
  handler: async (ctx) => {
    if (await ctx.db.query("users").first()) return "Users already exist; skipping seed.";
    const today = todayUtc();

    const mk = (name: string, email: string, role: "admin" | "user" = "user") =>
      ctx.db.insert("users", { tokenIdentifier: `demo|${email}`, name, email, role, trustedLender: false });
    const ada = await mk("Ada Wanjiru", "ada@example.com", "admin");
    const ben = await mk("Ben Otieno", "ben@example.com");
    const cy = await mk("Cy Achieng", "cy@example.com");

    const drill = await ctx.db.insert("tools", {
      ownerId: ben, name: "Cordless drill", category: "power_tools", condition: "good",
      description: "18V with two batteries and a bit set.",
    });
    const tent = await ctx.db.insert("tools", {
      ownerId: cy, name: "4-person tent", category: "camping", condition: "fair", description: "Easy pitch.",
    });
    await ctx.db.insert("tools", {
      ownerId: ada, name: "Hedge trimmer", category: "garden", condition: "new", description: "",
    });

    // Overdue: approved, ended three days ago, not returned.
    await ctx.db.insert("loans", {
      toolId: drill, borrowerId: cy, lenderId: ben,
      startDate: addDays(today, -7), endDate: addDays(today, -3), status: "approved",
    });

    // Pending request, which triggers a request notification to the lender.
    const pendingId = await ctx.db.insert("loans", {
      toolId: tent, borrowerId: ben, lenderId: cy,
      startDate: addDays(today, 2), endDate: addDays(today, 4), status: "requested",
    });
    await enqueueLoanNotification(ctx, (await ctx.db.get(pendingId))!, "loan.requested", cy);

    return "Seeded 3 users, 3 tools, 1 overdue loan and 1 pending request.";
  },
});
