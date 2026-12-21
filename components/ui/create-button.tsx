import type { ComponentProps } from "react";
import { Plus } from "lucide-react";
import { Button } from "./button";

type CreateButtonProps = Omit<ComponentProps<typeof Button>,
  "children" | "variant" | "type" | "size" | "asChild" | "title" | "aria-label"
> & {
  item: "Task" | "Project" | "Company" | "Member" | "Sample member" | "Invitation" | "Worker" | "Vehicle" | "Client";
  label?: string;
  size?: "icon" | "icon-xs";
};

// Creation shortcuts open editors. Form submissions keep their full action labels.
export function CreateButton({ item, label, size, ...props }: CreateButtonProps) {
  const action = label ?? `Add ${item.toLowerCase()}`;
  return (
    <Button {...props} type="button" variant="default" size={size ?? "default"}
      aria-label={action} title={action} data-create={item}>
      <Plus aria-hidden="true" />
      {!size && item}
    </Button>
  );
}
