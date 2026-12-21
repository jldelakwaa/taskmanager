"use client";
import { useEffect, useState } from "react";
import { workspaceRequest } from "@/lib/workspace-client";
import type { Schedule } from "@/lib/dispatch";
import { useWorkspaceData } from "./workspace-data";

export function useSchedule(date: string) {
  const { tasks, directory } = useWorkspaceData();
  const revision = tasks.map((t) => t.id + "." + t.version).join(",");
  const [version, setVersion] = useState(0);
  const [result, setResult] = useState<{ date: string; version: number; data?: Schedule; error?: string }>();
  useEffect(() => {
    if (!date) return;
    const controller = new AbortController();
    workspaceRequest<Schedule>(
      "/resources?date=" + encodeURIComponent(date),
      "GET",
      undefined,
      controller.signal,
    )
      .then((data) => {
        if (!controller.signal.aborted) setResult({ date, version, data });
      })
      .catch((error) => {
        if (!controller.signal.aborted) setResult({ date, version, error: error.message });
      });
    return () => controller.abort();
  }, [date, version, revision]);
  const current = result?.date === date && result.version === version ? result : undefined;
  return {
    data: current?.data,
    error: current?.error,
    reload: () => setVersion((v) => v + 1),
    zone: directory.settings.timezone || "Asia/Manila",
  };
}
