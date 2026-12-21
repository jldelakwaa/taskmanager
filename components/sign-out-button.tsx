"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { authClient } from "@/lib/auth-client";
import { LoaderCircle, LogOut } from "lucide-react";
import { Button } from "./ui/button";
import { DropdownMenuItem } from "./ui/dropdown-menu";

export function SignOutButton({ disabled = false, className, menuItem = false, returnToInvite = false }: { disabled?: boolean; className?: string; menuItem?: boolean; returnToInvite?: boolean } = {}) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  async function signOut() {
    if (pending || disabled) return;
    setPending(true);
    setError("");
    try {
      const result = await authClient.signOut();
      if (result.error) throw new Error("Sign out failed");
      router.replace(returnToInvite ? "/sign-in?invited=1" : "/sign-in");
      router.refresh();
    } catch {
      setError("Unable to sign out. Please try again.");
    } finally {
      setPending(false);
    }
  }

  const button = <Button variant={menuItem ? "ghost" : "outline"} type="button" onClick={signOut} disabled={pending || disabled} aria-busy={pending} className={className}>{pending ? <LoaderCircle size={16} className="animate-spin" aria-hidden="true" /> : menuItem ? <LogOut aria-hidden="true" /> : null}{pending ? "Signing out…" : "Sign out"}</Button>;
  return <div>
    {menuItem ? <DropdownMenuItem asChild disabled={pending || disabled} onSelect={event => event.preventDefault()} className="w-full justify-start">{button}</DropdownMenuItem> : button}
    {error && <p role="alert" className="mt-2 text-sm text-destructive">{error}</p>}
  </div>;
}
