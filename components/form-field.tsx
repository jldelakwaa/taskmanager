"use client";

import { cloneElement, useId, type ReactElement, type ReactNode } from "react";
import { Label } from "./ui/label";

/** Associate labels and help text with real, named form controls. */
export function FormField({ label, description, children, variant = "default" }: {
  variant?: "default" | "footer" | "compact";
  label: ReactNode;
  description?: string;
  children: ReactElement<{ id?: string; "aria-describedby"?: string }>;
}) {
  const generatedId = useId();
  const id = children.props.id || generatedId;
  const footer = variant === "footer";
  // Use the existing footer padding for the 14px label and 2px gap.
  return <div className={footer ? "-mt-3 -mb-1 grid min-w-0 max-w-40 flex-1 basis-0 gap-0.5" : "grid min-w-0 gap-2"}>
    <Label htmlFor={id} className={footer ? "pl-2 text-xs leading-3.5 text-muted-foreground" : variant === "compact" ? "text-xs text-muted-foreground" : undefined}>{label}</Label>
    {cloneElement(children, { id, "aria-describedby": [children.props["aria-describedby"], description ? `${id}-help` : ""].filter(Boolean).join(" ") || undefined })}
    {description && <p id={`${id}-help`} className="text-xs leading-relaxed text-muted-foreground">{description}</p>}
  </div>;
}
