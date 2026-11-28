"use client";

import { useSyncExternalStore } from "react";

const subscribe = () => () => {};

/**
 * False on the server and during hydration, true afterwards.
 *
 * Query data never exists on the server, but a page segment that hydrates late
 * (its chunk arrives after a header query resolved) would otherwise render that
 * data on its first client pass and mismatch the server HTML ("Serving state:
 * Stopped" vs "Starting"). Gating on this renders the server's output first,
 * then the data, without a set-state-in-effect.
 */
export function useHydrated(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => true,
    () => false,
  );
}
