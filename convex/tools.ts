import { ConvexError, v } from "convex/values";
import { mutation, query } from "./_generated/server";
import { categoryValidator, conditionValidator } from "./schema";
import { displayName, requireViewer } from "./lib/auth";
import { availabilityOf } from "./lib/loans";
import { requireIsoDate, todayUtc } from "./lib/dates";

const LIMITS = { name: 80, description: 500 };

function clean(input: { name: string; description: string }) {
  const name = input.name.trim();
  const description = input.description.trim();
  if (name.length < 2 || name.length > LIMITS.name) {
    throw new ConvexError(`Name must be 2–${LIMITS.name} characters.`);
  }
  if (description.length > LIMITS.description) {
    throw new ConvexError(`Description must be at most ${LIMITS.description} characters.`);
  }
  return { name, description };
}

/**
 * Public page: available tools, name and category only. No owner details,
 * no descriptions, no IDs that could be used to look anyone up.
 */
export const listPublic = query({
  args: { today: v.string() },
  handler: async (ctx, args) => {
    const today = requireIsoDate(args.today);
    const tools = await ctx.db.query("tools").order("desc").take(200);
    const result: { key: string; name: string; category: string }[] = [];
    for (const t of tools) {
      if ((await availabilityOf(ctx, t._id, today)) === "available") {
        result.push({ key: t._id, name: t.name, category: t.category });
      }
    }
    return result;
  },
});

/** Signed-in browse view: every tool with its availability, filterable by category. */
export const list = query({
  args: { category: v.optional(categoryValidator), today: v.string() },
  handler: async (ctx, { category, ...args }) => {
    const viewer = await requireViewer(ctx);
    const today = requireIsoDate(args.today);
    const tools = category
      ? await ctx.db.query("tools").withIndex("by_category", (q) => q.eq("category", category)).take(200)
      : await ctx.db.query("tools").order("desc").take(200);
    return await Promise.all(
      tools.map(async (t) => {
        const owner = await ctx.db.get(t.ownerId);
        return {
          _id: t._id,
          name: t.name,
          category: t.category,
          condition: t.condition,
          description: t.description,
          availability: await availabilityOf(ctx, t._id, today),
          ownerName: displayName(owner),
          ownerTrusted: owner?.trustedLender ?? false,
          isMine: t.ownerId === viewer._id,
        };
      }),
    );
  },
});

export const myListings = query({
  args: { today: v.string() },
  handler: async (ctx, args) => {
    const today = requireIsoDate(args.today);
    const viewer = await requireViewer(ctx);
    const tools = await ctx.db.query("tools").withIndex("by_owner", (q) => q.eq("ownerId", viewer._id)).collect();
    return await Promise.all(
      tools.map(async (t) => ({ ...t, availability: await availabilityOf(ctx, t._id, today) })),
    );
  },
});

export const create = mutation({
  args: {
    name: v.string(),
    category: categoryValidator,
    condition: conditionValidator,
    description: v.string(),
  },
  handler: async (ctx, args) => {
    const viewer = await requireViewer(ctx);
    const { name, description } = clean(args);
    return await ctx.db.insert("tools", {
      ownerId: viewer._id,
      name,
      category: args.category,
      condition: args.condition,
      description,
    });
  },
});

export const update = mutation({
  args: {
    toolId: v.id("tools"),
    name: v.string(),
    category: categoryValidator,
    condition: conditionValidator,
    description: v.string(),
  },
  handler: async (ctx, { toolId, ...fields }) => {
    const viewer = await requireViewer(ctx);
    const tool = await ctx.db.get(toolId);
    // Same error for "missing" and "not yours", so IDs can't be probed.
    if (!tool || tool.ownerId !== viewer._id) throw new ConvexError("Listing not found.");
    const { name, description } = clean(fields);
    await ctx.db.patch(toolId, { name, description, category: fields.category, condition: fields.condition });
  },
});

/** Owners delete their own listings; admins can remove any listing. */
export const remove = mutation({
  args: { toolId: v.id("tools") },
  handler: async (ctx, { toolId }) => {
    const viewer = await requireViewer(ctx);
    const tool = await ctx.db.get(toolId);
    if (!tool) throw new ConvexError("Listing not found.");
    const isOwner = tool.ownerId === viewer._id;
    if (!isOwner && viewer.role !== "admin") throw new ConvexError("Listing not found.");
    if ((await availabilityOf(ctx, toolId, todayUtc())) === "on_loan") {
      throw new ConvexError("This tool is currently on loan. Mark it returned first.");
    }
    // Close any open requests so borrowers are not left waiting on a deleted tool.
    const loans = await ctx.db.query("loans").withIndex("by_tool", (q) => q.eq("toolId", toolId)).collect();
    for (const loan of loans) {
      if (loan.status === "requested" || loan.status === "approved") {
        await ctx.db.patch(loan._id, { status: "cancelled" });
      }
    }
    await ctx.db.delete(toolId);
  },
});
