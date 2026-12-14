"use client";

import { useCallback, useEffect, useMemo, useSyncExternalStore } from "react";
import { useSearchParams } from "next/navigation";

const CHANGE = "taskmanager-query-change";
function subscribe(callback: () => void) {
  window.addEventListener("popstate",callback);
  window.addEventListener(CHANGE,callback);
  return () => {window.removeEventListener("popstate",callback);window.removeEventListener(CHANGE,callback);};
}
const current = () => window.location.search;

/** Filters update immediately without a server navigation; Back remains authoritative. */
export function useUrlQuery() {
  const initial=useSearchParams().toString();
  useEffect(() => {window.dispatchEvent(new Event(CHANGE));},[initial]);
  const server=useCallback(() => initial ? `?${initial}` : "",[initial]);
  const search=useSyncExternalStore(subscribe,current,server);
  return useMemo(() => new URLSearchParams(search),[search]);
}

export function replaceUrlQuery(pathname: string, query: URLSearchParams) {
  window.history.replaceState(null,"",pathname+(query.size ? `?${query}` : ""));
  window.dispatchEvent(new Event(CHANGE));
}
