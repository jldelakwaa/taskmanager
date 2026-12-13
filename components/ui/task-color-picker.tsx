"use client";
import { useState } from "react";
import { Check, Palette } from "lucide-react";
import type { Task } from "@/lib/preview-tasks";
import { TASK_COLORS } from "@/lib/task-colors";
import { taskColorHex } from "@/lib/task-color-values.mjs";
import { cn } from "@/lib/utils";
import { Button } from "./button";
import { Input } from "./input";
import { Popover, PopoverContent, PopoverTrigger } from "./popover";
export function TaskColorPicker({ value, onChange, disabled, id }: { value: NonNullable<Task["color"]>; onChange: (value: NonNullable<Task["color"]>) => void; disabled?: boolean; id?: string }) {
  const [open,setOpen] = useState(false), [draft,setDraft] = useState(taskColorHex(value));
  const label = TASK_COLORS.find(color=>color.value===value)?.label || value;
  return <Popover open={open} onOpenChange={next=>{setOpen(next);setDraft(taskColorHex(value));}}><PopoverTrigger asChild>
    <Button type="button" id={id} variant="outline" disabled={disabled} aria-label="Task color" className="h-10 w-full justify-start"><span aria-hidden="true" className="size-4 rounded-full border border-foreground/20" style={{backgroundColor:taskColorHex(value)}} /><span className="truncate">{label}</span><Palette aria-hidden="true" className="ml-auto" /></Button>
  </PopoverTrigger><PopoverContent aria-label="Task color" className="space-y-4">
    <div className="grid grid-cols-7 gap-1" role="group" aria-label="Preset task colors">{TASK_COLORS.map(color=><Button type="button" disabled={disabled} key={color.value} variant="ghost" size="icon-sm" aria-label={color.label} title={color.label} aria-pressed={value===color.value} className={cn("rounded-full p-1",value===color.value&&"ring-2 ring-ring ring-offset-2 ring-offset-popover")} onClick={()=>{onChange(color.value);setOpen(false);}}><span className="grid size-6 place-items-center rounded-full" style={{backgroundColor:taskColorHex(color.value)}}>{value===color.value&&<Check aria-hidden="true" className="size-3 text-white" />}</span></Button>)}</div>
    <div className="flex items-center gap-2"><input type="color" aria-label="Choose custom task color" title="Choose custom task color" disabled={disabled} value={taskColorHex(value)} className="size-10 shrink-0 cursor-pointer rounded-md border border-input bg-transparent p-1" onChange={event=>{setDraft(event.target.value);onChange(event.target.value as `#${string}`);}} /><Input aria-label="Hex color" value={draft} maxLength={7} placeholder="#RRGGBB" disabled={disabled} onChange={event=>{setDraft(event.target.value);if(/^#[0-9a-fA-F]{6}$/.test(event.target.value))onChange(event.target.value.toLowerCase() as `#${string}`);}} onBlur={()=>{if(!/^#[0-9a-fA-F]{6}$/.test(draft))setDraft(taskColorHex(value));}} /></div>
  </PopoverContent></Popover>;
}
