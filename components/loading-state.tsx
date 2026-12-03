import { BrandLogo } from "./brand-logo";

export function LoadingIndicator({ label = "Loading…" }: { label?: string }) {
  return <span className="loading-indicator" role="status">
    <span className="loading-spinner" aria-hidden="true" />
    <span>{label}</span>
  </span>;
}

export function ContentLoading({ label = "Loading…" }: { label?: string }) {
  return <div className="content-loading" aria-busy="true">
    <LoadingIndicator label={label} />
    <div className="loading-rows" aria-hidden="true">
      {[0, 1, 2].map(row => <div className="loading-row" key={row}><span /><span /></div>)}
    </div>
  </div>;
}

export function PageLoading() {
  return <div className="page-loading" aria-busy="true">
    <div className="page-loading-content">
      <BrandLogo priority />
      <span className="page-loading-product">Task Manager</span>
      <span className="page-loading-track" aria-hidden="true"><span /></span>
      <span className="page-loading-label" role="status">Loading…</span>
    </div>
  </div>;
}
