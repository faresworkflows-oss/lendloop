"use client";

import { useSyncExternalStore } from "react";
import { todayUtc } from "./ui";

const subscribe = () => () => {};

/**
 * Today's UTC date on the client, null during server prerender. Queries skip
 * until it is known, so the server never bakes a stale date into the page.
 */
export function useToday(): string | null {
  return useSyncExternalStore(subscribe, todayUtc, () => null);
}
