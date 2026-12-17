"use client";

import { useMutation, useQuery } from "convex/react";
import { useState } from "react";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { errorMessage, timeAgo } from "@/lib/ui";
import { useToday } from "@/lib/useToday";

const STATUS_STYLE: Record<string, string> = {
  requested: "bg-amber-100 text-amber-800",
  approved: "bg-emerald-100 text-emerald-800",
  declined: "bg-stone-200 text-stone-700",
  cancelled: "bg-stone-200 text-stone-700",
  returned: "bg-sky-100 text-sky-800",
};

type Automation = { kind: "request_notification" | "overdue_reminder"; status: "pending" | "sent" | "failed"; at: number } | null;

export function automationLine(a: Automation): string | null {
  if (!a) return null;
  const what = a.kind === "overdue_reminder" ? "Reminder" : "Notification";
  if (a.status === "sent") return `${what} sent ${timeAgo(a.at)}`;
  if (a.status === "failed") return `${what} failed ${timeAgo(a.at)}`;
  return `${what} pending`;
}

export function Loans({ view }: { view: "borrower" | "lender" }) {
  const today = useToday();
  const borrower = useQuery(api.loans.myRequests, today && view === "borrower" ? { today } : "skip");
  const lender = useQuery(api.loans.incomingRequests, today && view === "lender" ? { today } : "skip");
  const loans = view === "borrower" ? borrower : lender;
  const respond = useMutation(api.loans.respond);
  const cancel = useMutation(api.loans.cancel);
  const markReturned = useMutation(api.loans.markReturned);
  const [error, setError] = useState<string | null>(null);

  async function run(fn: () => Promise<unknown>) {
    setError(null);
    try {
      await fn();
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  const act = (id: Id<"loans">, status: string) => {
    if (view === "lender" && status === "requested") {
      return (
        <>
          <button onClick={() => run(() => respond({ loanId: id, decision: "approve" }))} className="font-medium text-emerald-700 hover:underline">Approve</button>
          <button onClick={() => run(() => respond({ loanId: id, decision: "decline" }))} className="text-red-700 hover:underline">Decline</button>
        </>
      );
    }
    if (view === "lender" && status === "approved") {
      return <button onClick={() => run(() => markReturned({ loanId: id }))} className="font-medium text-sky-700 hover:underline">Mark returned</button>;
    }
    if (view === "borrower" && status === "requested") {
      return <button onClick={() => run(() => cancel({ loanId: id }))} className="text-stone-600 hover:underline">Cancel request</button>;
    }
    return null;
  };

  return (
    <section>
      <h2 className="text-lg font-semibold">{view === "borrower" ? "Tools you asked to borrow" : "Requests for your tools"}</h2>
      {error && <p role="alert" className="mt-3 text-sm text-red-700">{error}</p>}
      {loans === undefined ? (
        <p className="mt-6 text-stone-500">Loading…</p>
      ) : loans.length === 0 ? (
        <p className="mt-6 text-stone-500">Nothing here yet.</p>
      ) : (
        <ul className="mt-6 space-y-3">
          {loans.map((l) => (
            <li key={l._id} className="rounded-xl border border-stone-200 bg-white p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="font-medium">{l.toolName}</p>
                  <p className="text-xs text-stone-500">
                    {l.startDate} → {l.endDate} · {view === "borrower" ? `from ${l.lenderName}` : `by ${l.borrowerName}`}
                    {view === "borrower" && l.lenderTrusted && <span className="text-emerald-700"> · Trusted Lender</span>}
                  </p>
                </div>
                <div className="flex items-center gap-3 text-sm">
                  {l.overdue && <span className="rounded-full bg-red-100 px-2.5 py-0.5 text-xs font-medium text-red-800">Overdue</span>}
                  <span className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${STATUS_STYLE[l.status]}`}>{l.status}</span>
                  {act(l._id, l.status)}
                </div>
              </div>
              {automationLine(l.automation) && <p className="mt-2 text-xs text-stone-500">{automationLine(l.automation)}</p>}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
