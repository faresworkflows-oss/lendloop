"use client";

import { SignInButton } from "@clerk/nextjs";
import { Authenticated, AuthLoading, Unauthenticated, useQuery } from "convex/react";
import Link from "next/link";
import { api } from "../../convex/_generated/api";
import { categoryLabel } from "@/lib/ui";
import { useToday } from "@/lib/useToday";

export default function Home() {
  const today = useToday();
  const tools = useQuery(api.tools.listPublic, today ? { today } : "skip");

  return (
    <main className="mx-auto max-w-3xl px-6 py-16">
      <p className="text-sm font-semibold uppercase tracking-widest text-emerald-700">LendLoop</p>
      <h1 className="mt-2 text-4xl font-bold tracking-tight">Borrow what you need. Lend what you don&apos;t.</h1>
      <p className="mt-4 text-stone-600">
        A tool-lending board for neighbours. List the drill you use twice a year, borrow a tent for the weekend.
      </p>

      <div className="mt-8">
        <AuthLoading>
          <span className="text-stone-500">Loading…</span>
        </AuthLoading>
        <Unauthenticated>
          <SignInButton mode="modal" forceRedirectUrl="/app">
            <button className="rounded-lg bg-emerald-700 px-5 py-2.5 font-medium text-white hover:bg-emerald-800">
              Sign in to lend or borrow
            </button>
          </SignInButton>
        </Unauthenticated>
        <Authenticated>
          <Link href="/app" className="rounded-lg bg-emerald-700 px-5 py-2.5 font-medium text-white hover:bg-emerald-800">
            Open your dashboard
          </Link>
        </Authenticated>
      </div>

      <section className="mt-14">
        <h2 className="text-lg font-semibold">Available now</h2>
        {tools === undefined ? (
          <p className="mt-4 text-stone-500">Loading tools…</p>
        ) : tools.length === 0 ? (
          <p className="mt-4 text-stone-500">No tools listed yet. Be the first to lend one.</p>
        ) : (
          <ul className="mt-4 divide-y divide-stone-200 rounded-xl border border-stone-200 bg-white">
            {tools.map((t) => (
              <li key={t.key} className="flex items-center justify-between px-4 py-3">
                <span className="font-medium">{t.name}</span>
                <span className="rounded-full bg-stone-100 px-2.5 py-0.5 text-xs text-stone-600">
                  {categoryLabel(t.category)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </main>
  );
}
