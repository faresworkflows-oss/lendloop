"use client";

import { UserButton } from "@clerk/nextjs";
import { useConvexAuth, useMutation, useQuery } from "convex/react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { api } from "../../../convex/_generated/api";
import { AdminPanel } from "@/components/AdminPanel";
import { Browse } from "@/components/Browse";
import { Loans } from "@/components/Loans";
import { MyListings } from "@/components/MyListings";

const TABS = [
  { id: "browse", label: "Browse" },
  { id: "listings", label: "My listings" },
  { id: "requests", label: "My requests" },
  { id: "incoming", label: "Incoming requests" },
  { id: "admin", label: "Admin", adminOnly: true },
] as const;

type TabId = (typeof TABS)[number]["id"];

/** Make sure the signed-in Clerk user has a matching Convex user record. */
function useStoreUser() {
  const { isAuthenticated } = useConvexAuth();
  const store = useMutation(api.users.store);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    if (!isAuthenticated) return;
    let cancelled = false;
    store().then(() => !cancelled && setReady(true));
    return () => {
      cancelled = true;
    };
  }, [isAuthenticated, store]);
  return ready;
}

export default function Dashboard() {
  const ready = useStoreUser();
  const me = useQuery(api.users.me, ready ? {} : "skip");
  const [tab, setTab] = useState<TabId>("browse");

  return (
    <div className="mx-auto max-w-5xl px-6 py-8">
      <header className="flex items-center justify-between">
        <Link href="/" className="text-xl font-bold">
          Lend<span className="text-emerald-700">Loop</span>
        </Link>
        <div className="flex items-center gap-3">
          {me?.role === "admin" && (
            <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-medium text-amber-800">Admin</span>
          )}
          {me?.trustedLender && (
            <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-medium text-emerald-800">
              Trusted Lender
            </span>
          )}
          <UserButton />
        </div>
      </header>

      <nav className="mt-6 flex flex-wrap gap-2 border-b border-stone-200" role="tablist">
        {TABS.filter((t) => !("adminOnly" in t) || me?.role === "admin").map((t) => (
          <button
            key={t.id}
            role="tab"
            aria-selected={tab === t.id}
            onClick={() => setTab(t.id)}
            className={`-mb-px border-b-2 px-3 py-2 text-sm font-medium ${
              tab === t.id ? "border-emerald-700 text-emerald-800" : "border-transparent text-stone-500 hover:text-stone-800"
            }`}
          >
            {t.label}
          </button>
        ))}
      </nav>

      <main className="mt-6">
        {!me ? (
          <p className="text-stone-500">Loading your account…</p>
        ) : tab === "browse" ? (
          <Browse />
        ) : tab === "listings" ? (
          <MyListings />
        ) : tab === "requests" ? (
          <Loans view="borrower" />
        ) : tab === "incoming" ? (
          <Loans view="lender" />
        ) : (
          <AdminPanel />
        )}
      </main>
    </div>
  );
}
