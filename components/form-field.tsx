"use client";

import { cloneElement, useId, type ReactElement, type ReactNode } from "react";
import { Label } from "./ui/label";

/** Associate labels and help text with real, named form controls. */
export function FormField({ label, description, children }: {
  label: ReactNode;
  description?: string;
  children: ReactElement<{ id?: string; "aria-describedby"?: string }>;
}) {
  const generatedId = useId();
  const id = children.props.id || generatedId;
  return <div className="grid min-w-0 gap-2">
    <Label htmlFor={id}>{label}</Label>
    {cloneElement(children, { id, "aria-describedby": [children.props["aria-describedby"], description ? `${id}-help` : ""].filter(Boolean).join(" ") || undefined })}
    {description && <p id={`${id}-help`} className="text-xs leading-relaxed text-muted-foreground">{description}</p>}
  </div>;
}
