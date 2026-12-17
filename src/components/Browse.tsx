"use client";

import { useMutation, useQuery } from "convex/react";
import { useState } from "react";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { CATEGORIES, type Category, categoryLabel, errorMessage } from "@/lib/ui";
import { useToday } from "@/lib/useToday";

export function Browse() {
  const [category, setCategory] = useState<Category | "">("");
  const today = useToday();
  const tools = useQuery(api.tools.list, today ? { today, ...(category ? { category } : {}) } : "skip");

  return (
    <section>
      <div className="flex items-center gap-3">
        <label htmlFor="category" className="text-sm text-stone-600">
          Category
        </label>
        <select
          id="category"
          value={category}
          onChange={(e) => setCategory(e.target.value as Category | "")}
          className="rounded-lg border border-stone-300 bg-white px-3 py-1.5 text-sm"
        >
          <option value="">All</option>
          {CATEGORIES.map((c) => (
            <option key={c.value} value={c.value}>
              {c.label}
            </option>
          ))}
        </select>
      </div>

      {tools === undefined ? (
        <p className="mt-6 text-stone-500">Loading…</p>
      ) : tools.length === 0 ? (
        <p className="mt-6 text-stone-500">No tools in this category yet.</p>
      ) : (
        <ul className="mt-6 grid gap-4 sm:grid-cols-2">
          {tools.map((t) => (
            <li key={t._id} className="rounded-xl border border-stone-200 bg-white p-4">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h3 className="font-semibold">{t.name}</h3>
                  <p className="text-xs text-stone-500">
                    {categoryLabel(t.category)} · {t.condition} condition
                  </p>
                </div>
                <span
                  className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${
                    t.availability === "available" ? "bg-emerald-100 text-emerald-800" : "bg-stone-200 text-stone-700"
                  }`}
                >
                  {t.availability === "available" ? "Available" : "On loan"}
                </span>
              </div>
              {t.description && <p className="mt-2 text-sm text-stone-700">{t.description}</p>}
              <p className="mt-2 text-xs text-stone-500">
                Lent by {t.isMine ? "you" : t.ownerName}
                {t.ownerTrusted && <span className="ml-1 text-emerald-700">· Trusted Lender</span>}
              </p>
              {!t.isMine && today && <RequestForm toolId={t._id} today={today} />}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function RequestForm({ toolId, today }: { toolId: Id<"tools">; today: string }) {
  const request = useMutation(api.loans.request);
  const [open, setOpen] = useState(false);
  const [start, setStart] = useState(today);
  const [end, setEnd] = useState(today);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  if (!open) {
    return (
      <button onClick={() => setOpen(true)} className="mt-3 text-sm font-medium text-emerald-700 hover:underline">
        Request to borrow
      </button>
    );
  }

  return (
    <form
      className="mt-3 flex flex-wrap items-end gap-2"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setMessage(null);
        try {
          await request({ toolId, startDate: start, endDate: end });
          setMessage({ ok: true, text: "Request sent. The lender has been notified." });
        } catch (err) {
          setMessage({ ok: false, text: errorMessage(err) });
        } finally {
          setBusy(false);
        }
      }}
    >
      <label className="text-xs text-stone-600">
        From
        <input type="date" required min={today} value={start} onChange={(e) => setStart(e.target.value)}
          className="mt-1 block rounded-lg border border-stone-300 px-2 py-1 text-sm" />
      </label>
      <label className="text-xs text-stone-600">
        To
        <input type="date" required min={start} value={end} onChange={(e) => setEnd(e.target.value)}
          className="mt-1 block rounded-lg border border-stone-300 px-2 py-1 text-sm" />
      </label>
      <button disabled={busy} className="rounded-lg bg-emerald-700 px-3 py-1.5 text-sm font-medium text-white disabled:opacity-50">
        {busy ? "Sending…" : "Send request"}
      </button>
      {message && (
        <p role="status" className={`w-full text-sm ${message.ok ? "text-emerald-700" : "text-red-700"}`}>
          {message.text}
        </p>
      )}
    </form>
  );
}
