"use client";
import { Button } from "./ui/button";
import { useState } from "react";
import { Copy } from "lucide-react";
export function CopyCompanyCode({ code }: { code: string }) {
  const [message, setMessage] = useState("");
  return (
    <span className="company-code-copy flex flex-wrap items-center gap-2 [&_[role=status]]:basis-full">
      <code>{code}</code>
      <Button
        variant="ghost" size="icon"
        aria-label="Copy code"
        title="Copy code"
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
      </Button>
      {message && <span role="status">{message}</span>}
    </span>
  );
}
