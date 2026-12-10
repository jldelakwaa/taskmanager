"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { authClient } from "@/lib/auth-client";
import { LoaderCircle } from "lucide-react";
import { Button } from "./ui/button";

export function SignOutButton({ disabled = false, className }: { disabled?: boolean; className?: string } = {}) {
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
      router.replace("/sign-in");
      router.refresh();
    } catch {
      setError("Unable to sign out. Please try again.");
    } finally {
      setPending(false);
    }
  }

  return <div>
    <Button variant="outline" type="button" onClick={signOut} disabled={pending || disabled} aria-busy={pending} className={className}>{pending && <LoaderCircle size={16} className="animate-spin" aria-hidden="true" />}{pending ? "Signing out…" : "Sign out"}</Button>
    {error && <p role="alert" className="mt-2 text-sm text-destructive">{error}</p>}
  </div>;
}
