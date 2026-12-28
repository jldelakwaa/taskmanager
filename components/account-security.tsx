"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Fingerprint, KeyRound, Laptop, LogOut, Smartphone, Trash2 } from "lucide-react";
import { authClient } from "@/lib/auth-client";
import { endOtherSession } from "@/app/account/actions";
import { Button } from "./ui/button";
import { PasswordSettings } from "./password-settings";
import { FormDialog, FormDialogFooter } from "./form-dialog";
import { Badge } from "./ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "./ui/table";

export type DeviceSession = { id: string; agent: string | null; created: string };

function device(agent: string | null) {
  const ua = agent || "";
  const browser = /Edg/.test(ua) ? "Edge" : /Firefox|FxiOS/.test(ua) ? "Firefox"
    : /Chrome|CriOS/.test(ua) ? "Chrome" : /Safari/.test(ua) ? "Safari" : "Browser";
  const os = ua.match(/Android|iPhone|iPad|Windows|Macintosh|Linux/)?.[0];
  return os ? browser + " on " + os : browser;
}

export function SecuritySettings({ sessions, current, google, hasPassword }: {
  sessions: DeviceSession[]; current: string; google: boolean; hasPassword: boolean;
}) {
  const router = useRouter();
  const keys = authClient.useListPasskeys();
  const [busy, setBusy] = useState(false);
  const [dialog, setDialog] = useState<"password" | "passkey" | null>(null);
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
    } finally { setBusy(false); setDialog(null); }
  }
  return (
    <section className="space-y-4 rounded-xl border border-border bg-card p-5 text-sm text-card-foreground">
      <h2 className="text-lg font-semibold">Sign-in methods</h2>
      {google && <p className="flex items-center gap-2">Google <Badge variant="done">Connected</Badge></p>}
      {hasPassword && <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-4">
        <h3 className="flex items-center gap-2 font-medium"><KeyRound className="size-4 text-primary" aria-hidden />Password</h3>
        <Button type="button" variant="outline" disabled={busy} onClick={()=>setDialog("password")}>Change password</Button>
      </div>}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-4">
        <h3 className="flex items-center gap-2 font-medium"><Fingerprint className="size-4 text-primary" aria-hidden />Passkeys</h3>
        <Button type="button" disabled={busy || keys.isPending || !!keys.error} onClick={()=>setDialog("passkey")}>Add passkey</Button>
      </div>
      {dialog === "password" && <FormDialog title="Change password" closeLabel="Close password dialog" busy={busy} onClose={()=>setDialog(null)}>
        <PasswordSettings onBusy={setBusy} onUpdated={()=>{setDialog(null);setMessage("Password updated.");router.refresh();}} />
      </FormDialog>}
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
      {dialog === "passkey" && <FormDialog title="Add passkey" closeLabel="Close passkey dialog" busy={busy} onClose={()=>setDialog(null)}>
        <p className="text-sm text-muted-foreground">Use your fingerprint, face or device PIN to sign in. Follow the prompt on your device to finish setup.</p>
        <FormDialogFooter><Button type="button" pending={busy} disabled={busy} onClick={() => {
        if (!window.isSecureContext || !window.PublicKeyCredential) {
          setDialog(null); setMessage("Passkeys require a supported browser over HTTPS or localhost.");
          return;
        }
        void run(async () => {
          const result = await authClient.passkey.addPasskey({ name: device(navigator.userAgent) + " · " + new Date().toLocaleDateString() });
          if (result.error || !result.data) throw new Error();
        }, "Passkey added.", "Setup was cancelled or unavailable. Sign in again and retry on a device with screen lock.");
      }}><Fingerprint aria-hidden /> Continue</Button></FormDialogFooter></FormDialog>}
      {message && <p role="status">{message}</p>}
      <h3 className="border-t pt-4 text-lg font-semibold">Active sessions</h3>
      <Table aria-label="Active sessions" containerProps={{className:"rounded-lg border"}} className="table-fixed">
        <TableHeader><TableRow><TableHead>Device</TableHead><TableHead className="hidden sm:table-cell">Signed in</TableHead><TableHead className="w-20 text-center">Actions</TableHead></TableRow></TableHeader>
        <TableBody>
      {sessions.map(session => {
        const label = device(session.agent);
        const end = "Sign out " + label;
        const Icon = /Android|iPhone|iPad/.test(session.agent || "") ? Smartphone : Laptop;
        const date = new Date(session.created).toLocaleString("en-PH", {timeZone:"Asia/Manila",timeZoneName:"short"});
        return <TableRow key={session.id}>
          <TableCell className="whitespace-normal"><div className="flex flex-wrap items-center gap-2"><Icon className="size-4 text-primary" aria-hidden />{label}
            {session.id === current && <Badge variant="done">This session</Badge>}</div>
            <span className="text-xs text-muted-foreground sm:hidden">{date}</span>
          </TableCell>
          <TableCell className="hidden whitespace-normal sm:table-cell">{date}</TableCell>
          <TableCell className="text-center">{session.id !== current && <Button type="button" size="icon" variant="outline" aria-label={end} title={end} disabled={busy} onClick={() => {
            if (!window.confirm("Sign out this other session?")) return;
            void run(async () => {
              const ended = await endOtherSession(session.id);
              router.refresh();
              if (!ended) throw new Error();
            }, "Session signed out.", "Session unavailable. Reload to check active sessions.");
          }}><LogOut aria-hidden /></Button>}
          </TableCell>
        </TableRow>;
      })}
        </TableBody>
      </Table>
    </section>
  );
}
