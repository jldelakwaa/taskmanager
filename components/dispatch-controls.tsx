import { Search, type LucideIcon } from "lucide-react";
import { TabsList, TabsTrigger } from "./ui/tabs";
import { Input } from "./ui/input";

export function ResourceTabs({ label, items }: { label: string; items: [string, string, LucideIcon][] }) {
  return (
    <div className="min-w-0 overflow-x-auto p-1">
      <TabsList
        variant="brand"
        aria-label={label}
        className="w-full group-data-[orientation=horizontal]/tabs:h-10 sm:w-auto"
      >
        {items.map(([key, title, Icon]) => (
          <TabsTrigger key={key} value={key} className="px-1 max-[380px]:text-xs sm:px-4">
            <Icon aria-hidden className="hidden sm:block" />
            {title}
          </TabsTrigger>
        ))}
      </TabsList>
    </div>
  );
}

export function ResourceSearch({
  label,
  placeholder,
  value,
  onChange,
}: {
  label: string;
  placeholder: string;
  value: string;
  onChange: (v: string) => void;
}) {
  return (
    <div className="relative min-w-0 flex-1 sm:max-w-64">
      <Search
        aria-hidden
        className="pointer-events-none absolute left-3 top-3 size-4 text-muted-foreground"
      />
      <Input
        className="bg-card pl-9"
        aria-label={label}
        placeholder={placeholder}
        type="search"
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
    </div>
  );
}
