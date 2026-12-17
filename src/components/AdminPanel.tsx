"use client";

import { useMutation, useQuery } from "convex/react";
import { useState } from "react";
import { api } from "../../convex/_generated/api";
import { categoryLabel, errorMessage, timeAgo } from "@/lib/ui";
import { useToday } from "@/lib/useToday";
import { automationLine } from "./Loans";

export function AdminPanel() {
  const today = useToday();
  const tools = useQuery(api.tools.list, today ? { today } : "skip");
  const loans = useQuery(api.loans.allForAdmin, today ? { today } : "skip");
  const users = useQuery(api.admin.users);
  const failed = useQuery(api.admin.failedAutomations);
  const removeTool = useMutation(api.tools.remove);
  const setTrusted = useMutation(api.admin.setTrustedLender);
  const [error, setError] = useState<string | null>(null);

  async function run(fn: () => Promise<unknown>) {
    setError(null);
    try {
      await fn();
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  return (
    <div className="space-y-10">
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}

      <section>
        <h2 className="text-lg font-semibold">Failed automations</h2>
        {failed === undefined ? null : failed.length === 0 ? (
          <p className="mt-2 text-sm text-stone-500">None. Every notification and reminder went through.</p>
        ) : (
          <ul className="mt-3 space-y-2 text-sm">
            {failed.map((f) => (
              <li key={f.eventKey} className="rounded-lg border border-red-200 bg-red-50 p-3">
                <span className="font-medium">{f.kind}</span> · {f.attempts} attempts · {timeAgo(f.at)}
                <p className="text-red-800">{f.lastError}</p>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section>
        <h2 className="text-lg font-semibold">All listings</h2>
        <ul className="mt-3 divide-y divide-stone-200 rounded-xl border border-stone-200 bg-white">
          {tools?.map((t) => (
            <li key={t._id} className="flex items-center justify-between px-4 py-2 text-sm">
              <span>
                <span className="font-medium">{t.name}</span> · {categoryLabel(t.category)} · {t.ownerName}
              </span>
              <button
                onClick={() => confirm(`Remove "${t.name}"?`) && run(() => removeTool({ toolId: t._id }))}
                className="text-red-700 hover:underline"
              >
                Remove
              </button>
            </li>
          ))}
        </ul>
      </section>

      <section>
        <h2 className="text-lg font-semibold">All loans</h2>
        <ul className="mt-3 divide-y divide-stone-200 rounded-xl border border-stone-200 bg-white text-sm">
          {loans?.map((l) => (
            <li key={l._id} className="px-4 py-2">
              <span className="font-medium">{l.toolName}</span> · {l.lenderName} → {l.borrowerName} · {l.startDate} to{" "}
              {l.endDate} · {l.status}
              {l.overdue && <span className="text-red-700"> · overdue</span>}
              {automationLine(l.automation) && <span className="text-stone-500"> · {automationLine(l.automation)}</span>}
            </li>
          ))}
        </ul>
      </section>

      <section>
        <h2 className="text-lg font-semibold">Members</h2>
        <ul className="mt-3 divide-y divide-stone-200 rounded-xl border border-stone-200 bg-white text-sm">
          {users?.map((u) => (
            <li key={u._id} className="flex items-center justify-between px-4 py-2">
              <span>
                <span className="font-medium">{u.name}</span> · {u.email} · {u.role}
              </span>
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={u.trustedLender}
                  onChange={(e) => run(() => setTrusted({ userId: u._id, trusted: e.target.checked }))} />
                Trusted Lender
              </label>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
