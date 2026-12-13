"use client";

import Link from "next/link";
import { Building2, Settings, ShieldCheck, UserRound } from "lucide-react";
import { Button } from "./ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "./ui/dropdown-menu";
import { SignOutButton } from "./sign-out-button";

export function HeaderSettingsMenu({ workspaceSettings, platformAdmin, platformMode = false }: { workspaceSettings?: string; platformAdmin?: boolean; platformMode?: boolean }) {
  return <DropdownMenu><DropdownMenuTrigger asChild><Button variant="ghost" size="icon" aria-label="Settings menu" title="Settings menu"><Settings aria-hidden="true" /></Button></DropdownMenuTrigger>
    <DropdownMenuContent aria-label="Settings">
      {workspaceSettings && <DropdownMenuItem asChild><Link prefetch={false} href={workspaceSettings}><Settings aria-hidden="true" />Workspace settings</Link></DropdownMenuItem>}
      <DropdownMenuItem asChild><Link prefetch={false} href="/account"><UserRound aria-hidden="true" />Account settings</Link></DropdownMenuItem>
      {platformAdmin && <DropdownMenuItem asChild><Link prefetch={false} href={platformMode ? "/enter?context=company" : "/platform"}>{platformMode ? <Building2 aria-hidden="true" /> : <ShieldCheck aria-hidden="true" />}{platformMode ? "Company administration" : "Platform Admin"}</Link></DropdownMenuItem>}
      <DropdownMenuSeparator />
      <SignOutButton menuItem />
    </DropdownMenuContent>
  </DropdownMenu>;
}
