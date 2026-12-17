"use client";

import { useMutation, useQuery } from "convex/react";
import { useState } from "react";
import { api } from "../../convex/_generated/api";
import type { Doc, Id } from "../../convex/_generated/dataModel";
import { CATEGORIES, CONDITIONS, type Category, type Condition, categoryLabel, errorMessage } from "@/lib/ui";
import { useToday } from "@/lib/useToday";

type Draft = { name: string; category: Category; condition: Condition; description: string };
const EMPTY: Draft = { name: "", category: "power_tools", condition: "good", description: "" };

export function MyListings() {
  const today = useToday();
  const listings = useQuery(api.tools.myListings, today ? { today } : "skip");
  const create = useMutation(api.tools.create);
  const update = useMutation(api.tools.update);
  const remove = useMutation(api.tools.remove);
  const [editing, setEditing] = useState<Id<"tools"> | "new" | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function run(fn: () => Promise<unknown>) {
    setError(null);
    try {
      await fn();
      setEditing(null);
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  return (
    <section>
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-semibold">Your listings</h2>
        {editing !== "new" && (
          <button onClick={() => setEditing("new")} className="rounded-lg bg-emerald-700 px-3 py-1.5 text-sm font-medium text-white">
            List a tool
          </button>
        )}
      </div>
      {error && <p role="alert" className="mt-3 text-sm text-red-700">{error}</p>}

      {editing === "new" && (
        <ToolForm initial={EMPTY} submitLabel="List tool" onCancel={() => setEditing(null)}
          onSubmit={(d) => run(() => create(d))} />
      )}

      {listings === undefined ? (
        <p className="mt-6 text-stone-500">Loading…</p>
      ) : listings.length === 0 && editing !== "new" ? (
        <p className="mt-6 text-stone-500">You haven&apos;t listed anything yet.</p>
      ) : (
        <ul className="mt-6 space-y-3">
          {listings.map((t: Doc<"tools"> & { availability: string }) =>
            editing === t._id ? (
              <li key={t._id}>
                <ToolForm
                  initial={{ name: t.name, category: t.category, condition: t.condition, description: t.description }}
                  submitLabel="Save changes"
                  onCancel={() => setEditing(null)}
                  onSubmit={(d) => run(() => update({ toolId: t._id, ...d }))}
                />
              </li>
            ) : (
              <li key={t._id} className="flex items-center justify-between rounded-xl border border-stone-200 bg-white p-4">
                <div>
                  <p className="font-medium">{t.name}</p>
                  <p className="text-xs text-stone-500">
                    {categoryLabel(t.category)} · {t.availability === "available" ? "Available" : "On loan"}
                  </p>
                </div>
                <div className="flex gap-3 text-sm">
                  <button onClick={() => setEditing(t._id)} className="text-stone-700 hover:underline">Edit</button>
                  <button
                    onClick={() => confirm(`Delete "${t.name}"?`) && run(() => remove({ toolId: t._id }))}
                    className="text-red-700 hover:underline"
                  >
                    Delete
                  </button>
                </div>
              </li>
            ),
          )}
        </ul>
      )}
    </section>
  );
}

function ToolForm(props: {
  initial: Draft;
  submitLabel: string;
  onSubmit: (d: Draft) => void;
  onCancel: () => void;
}) {
  const [d, setD] = useState<Draft>(props.initial);
  const field = "mt-1 block w-full rounded-lg border border-stone-300 bg-white px-3 py-1.5 text-sm";
  return (
    <form
      className="mt-4 grid gap-3 rounded-xl border border-stone-200 bg-white p-4 sm:grid-cols-2"
      onSubmit={(e) => {
        e.preventDefault();
        props.onSubmit(d);
      }}
    >
      <label className="text-sm">
        Name
        <input required minLength={2} maxLength={80} value={d.name} onChange={(e) => setD({ ...d, name: e.target.value })} className={field} />
      </label>
      <label className="text-sm">
        Category
        <select value={d.category} onChange={(e) => setD({ ...d, category: e.target.value as Category })} className={field}>
          {CATEGORIES.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
        </select>
      </label>
      <label className="text-sm">
        Condition
        <select value={d.condition} onChange={(e) => setD({ ...d, condition: e.target.value as Condition })} className={field}>
          {CONDITIONS.map((c) => <option key={c} value={c}>{c}</option>)}
        </select>
      </label>
      <label className="text-sm sm:col-span-2">
        Short description
        <textarea maxLength={500} rows={2} value={d.description} onChange={(e) => setD({ ...d, description: e.target.value })} className={field} />
      </label>
      <div className="flex gap-2 sm:col-span-2">
        <button className="rounded-lg bg-emerald-700 px-3 py-1.5 text-sm font-medium text-white">{props.submitLabel}</button>
        <button type="button" onClick={props.onCancel} className="rounded-lg px-3 py-1.5 text-sm text-stone-600">Cancel</button>
      </div>
    </form>
  );
}
