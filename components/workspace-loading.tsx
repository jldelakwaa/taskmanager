"use client";

import Image from "next/image";
import { useMarketingTheme } from "./marketing-theme";
import "@/app/workspace-loading.css";

export function WorkspaceLoading() {
  const { theme } = useMarketingTheme();
  return <div className="app-loading" data-theme={theme} aria-busy="true">
    <span className="app-loading-status" role="status">Loading…</span>
    <div className="app-loading-sidebar" aria-hidden="true">
      <Image src="/brand/coliconstruct-logo.png" alt="" width={2135} height={736} priority />
      <div className="app-loading-team app-loading-placeholder" />
      {Array.from({ length: 7 }, (_, index) => <div className="app-loading-nav" key={index}><i className="app-loading-placeholder" /><span className="app-loading-placeholder" /></div>)}
    </div>
    <div className="app-loading-main" aria-hidden="true">
      <div className="app-loading-topbar"><span className="app-loading-placeholder" /><i className="app-loading-placeholder" /></div>
      <div className="app-loading-content">
        <div className="app-loading-heading app-loading-placeholder" />
        <div className="app-loading-summary">{Array.from({ length: 4 }, (_, index) => <div className="app-loading-card" key={index}><span className="app-loading-placeholder" /><i className="app-loading-placeholder" /></div>)}</div>
        <div className="app-loading-panel">{Array.from({ length: 5 }, (_, index) => <div className="app-loading-row" key={index}><i className="app-loading-placeholder" /><span className="app-loading-placeholder" /><span className="app-loading-placeholder" /></div>)}</div>
      </div>
    </div>
  </div>;
}
