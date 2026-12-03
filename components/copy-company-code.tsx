"use client";
import { useState } from "react";
import { Copy } from "lucide-react";
export function CopyCompanyCode({ code }: { code: string }) {
  const [message, setMessage] = useState("");
  return (
    <span className="company-code-copy">
      <code>{code}</code>
      <button
        className="secondary-button record-icon-action"
        aria-label="Copy code"
        title="Copy company code"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(code);
            setMessage("Company code copied.");
          } catch {
            setMessage("Select the company code and copy it manually.");
          }
        }}
      >
        <Copy size={16} />
      </button>
      {message && <span role="status">{message}</span>}
    </span>
  );
}
