"use client";
import { useState } from "react";
import { BrandLogo } from "./brand-logo";
export function CompanyLogo({ name, url }: { name: string; url?: string }) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  if (url === "/brand/coliconstruct-logo.png") return <BrandLogo priority />;
  if (url && failedUrl !== url) {
    // Company-supplied URLs load in the browser, never through a server proxy.
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        className="custom-company-logo"
        src={url}
        alt={`${name} logo`}
        referrerPolicy="no-referrer"
        onError={() => setFailedUrl(url)}
        style={{ maxWidth: "100%", maxHeight: 64, objectFit: "contain" }}
      />
    );
  }
  return <span className="company-brand-name">{name}</span>;
}
