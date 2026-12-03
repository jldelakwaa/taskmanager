"use client";
import { useState } from "react";
export function CopyCompanyCode({ code }: { code: string }) {
  const [message, setMessage] = useState("");
  return (
    <span className="company-code-copy">
      <code>{code}</code>
      <button
        className="secondary-button"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(code);
            setMessage("Company code copied.");
          } catch {
            setMessage("Select the company code and copy it manually.");
          }
        }}
      >
        Copy code
      </button>
      {message && <span role="status">{message}</span>}
    </span>
  );
}
