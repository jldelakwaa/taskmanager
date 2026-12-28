"use client";

import { useState, type ReactNode } from "react";
import { Building2, ShieldCheck, SlidersHorizontal, UserRound } from "lucide-react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "./ui/tabs";

export function AccountTabs({ profile, security, preferences, companies }: {
  profile: ReactNode; security: ReactNode; preferences: ReactNode; companies?: ReactNode;
}) {
  const [tab, setTab] = useState("Profile");
  const items = [
    { label: "Profile", icon: UserRound, content: profile },
    { label: "Security", icon: ShieldCheck, content: security },
    { label: "Preferences", icon: SlidersHorizontal, content: preferences },
    ...(companies ? [{ label: "Companies", icon: Building2, content: companies }] : []),
  ];
  return <Tabs value={tab} onValueChange={setTab} className="mx-auto min-w-0 max-w-4xl gap-4">
    <TabsList aria-label="Account settings" variant="brand" className="grid w-full grid-cols-2 p-1 group-data-[orientation=horizontal]/tabs:h-auto sm:flex sm:w-auto">
      {items.map(({label, icon: Icon}) => <TabsTrigger key={label} value={label}
        className="min-h-10 min-w-0 px-1 text-xs sm:px-4 sm:text-sm last:odd:col-span-2">
        <Icon aria-hidden />{label}
      </TabsTrigger>)}
    </TabsList>
    {items.map(({label,content}) => <TabsContent key={label} value={label} forceMount hidden={tab !== label}
      className="min-w-0 space-y-4 data-[state=inactive]:hidden">{content}</TabsContent>)}
  </Tabs>;
}
