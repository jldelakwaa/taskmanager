"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Fingerprint, LogOut, Trash2 } from "lucide-react";
import { authClient } from "@/lib/auth-client";
import { endOtherSession } from "@/app/account/actions";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { FormField } from "./form-field";

export function ProfileName({ initial }: { initial: string }) {
  const router = useRouter();
  const [name, setName] = useState(initial);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState("");
  return (
    <form className="space-y-2 py-3" onSubmit={async event => {
      event.preventDefault();
      if (pending || !name.trim()) return;
      setPending(true);
      try {
        const result = await authClient.updateUser({ name: name.trim() });
        if (result.error) throw new Error();
        setName(name.trim());
        setMessage("Display name saved.");
        router.refresh();
      } catch {
        setMessage("Could not save your name. Try again.");
      } finally { setPending(false); }
    }}>
      <FormField label="Display name">
        <Input required autoComplete="name" maxLength={80} disabled={pending} value={name}
          onChange={event => { setName(event.target.value); setMessage(""); }} />
      </FormField>
      <Button type="submit" pending={pending} disabled={pending || !name.trim() || name.trim() === initial}>Save name</Button>
      {message && <p className="text-sm" role="status">{message}</p>}
    </form>
  );
}

export type DeviceSession = { id: string; agent: string | null; created: string };

function device(agent: string | null) {
  const ua = agent || "";
  const browser = /Edg/.test(ua) ? "Edge" : /Firefox|FxiOS/.test(ua) ? "Firefox"
    : /Chrome|CriOS/.test(ua) ? "Chrome" : /Safari/.test(ua) ? "Safari" : "Browser";
  const os = ua.match(/Android|iPhone|iPad|Windows|Macintosh|Linux/)?.[0];
  return os ? browser + " on " + os : browser;
}

export function SecuritySettings({ sessions, current, google }: {
  sessions: DeviceSession[]; current: string; google: boolean;
}) {
  const router = useRouter();
  const keys = authClient.useListPasskeys();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  async function run(action: () => Promise<void>, success: string, failure: string) {
    if (busy) return;
    setBusy(true);
    setMessage("");
    try {
      await action();
      setMessage(success);
    } catch {
      setMessage(failure);
    } finally { setBusy(false); }
  }
  return (
    <section className="space-y-4 rounded-xl border border-border bg-card p-5 text-sm text-card-foreground">
      <h2 className="text-base font-semibold">Security</h2>
      {google && <p>Google sign-in connected</p>}
      <h3 className="font-medium">Passkeys</h3>
      <p className="text-muted-foreground">Sign in with your fingerprint, face or device PIN.</p>
      {keys.isPending && <p role="status">Loading passkeys…</p>}
      {keys.error && <p role="alert">Unable to load passkeys. Refresh this page to retry.</p>}
      {keys.data?.map(key => {
        const remove = "Remove passkey " + key.name;
        return <div key={key.id} className="flex items-center justify-between gap-2">
          <span className="min-w-0 wrap-anywhere">{key.name || "Passkey"}</span>
          <Button type="button" size="icon" variant="outline" aria-label={remove} title={remove} disabled={busy} onClick={() => {
            if (!window.confirm("Remove this passkey from your account?")) return;
            void run(async () => {
              if ((await authClient.passkey.deletePasskey({ id: key.id })).error) throw new Error();
            }, "Passkey removed.", "Could not remove this passkey.");
          }}><Trash2 aria-hidden /></Button>
        </div>;
      })}
      <Button type="button" disabled={busy || keys.isPending || !!keys.error} onClick={() => {
        if (!window.isSecureContext || !window.PublicKeyCredential) {
          setMessage("Passkeys require a supported browser over HTTPS or localhost.");
          return;
        }
        void run(async () => {
          const result = await authClient.passkey.addPasskey({ name: device(navigator.userAgent) + " · " + new Date().toLocaleDateString() });
          if (result.error || !result.data) throw new Error();
        }, "Passkey added.", "Setup was cancelled or unavailable. Sign in again and retry on a device with screen lock.");
      }}><Fingerprint aria-hidden /> Add passkey</Button>
      {message && <p role="status">{message}</p>}
      <h3 className="border-t pt-4 font-medium">Active sessions</h3>
      {sessions.map(session => {
        const label = device(session.agent);
        const end = "Sign out " + label;
        return <div key={session.id} className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <p>{label}{session.id === current && " (this session)"}</p>
            <p className="text-xs text-muted-foreground">Signed in {new Date(session.created).toLocaleString("en-PH", { timeZone: "Asia/Manila", timeZoneName: "short" })}</p>
          </div>
          {session.id !== current && <Button type="button" size="icon" variant="outline" aria-label={end} title={end} disabled={busy} onClick={() => {
            if (!window.confirm("Sign out this other session?")) return;
            void run(async () => {
              const ended = await endOtherSession(session.id);
              router.refresh();
              if (!ended) throw new Error();
            }, "Session signed out.", "Session unavailable. Reload to check active sessions.");
          }}><LogOut aria-hidden /></Button>}
        </div>;
      })}
    </section>
  );
}
