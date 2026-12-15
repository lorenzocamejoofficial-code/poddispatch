import { useState } from "react";
import { Check, ChevronDown, Circle, ListChecks } from "lucide-react";
import { cn } from "@/lib/utils";
import type { PcrRequirement } from "@/lib/pcr-requirements";

/** Everything this PCR needs before Submit, shown before the crew starts. */
export function PcrRequirementsChecklist({ items }: { items: PcrRequirement[] }) {
  const remaining = items.filter((i) => !i.done).length;
  const [open, setOpen] = useState(true);
  if (items.length === 0) return null;
  return (
    <div className="mb-4 rounded-lg border bg-card">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="flex w-full items-center gap-2 p-3 text-left"
      >
        <ListChecks className="h-4 w-4 shrink-0 text-primary" />
        <span className="flex-1 text-sm font-semibold text-foreground">What this PCR needs before you can submit</span>
        <span className={cn("text-xs font-medium", remaining === 0 ? "text-emerald-600 dark:text-emerald-400" : "text-muted-foreground")}>
          {remaining === 0 ? "All done" : `${remaining} left`}
        </span>
        <ChevronDown className={cn("h-4 w-4 shrink-0 text-muted-foreground transition-transform", open && "rotate-180")} />
      </button>
      {open && (
        <ul className="space-y-1.5 border-t px-3 py-3">
          {items.map((item) => (
            <li key={item.key} className="flex items-start gap-2">
              {item.done
                ? <Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" aria-label="Done" />
                : <Circle className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" aria-label="Still needed" />}
              <div className="min-w-0">
                <p className={cn("text-sm", item.done ? "text-muted-foreground line-through" : "font-medium text-foreground")}>{item.label}</p>
                {!item.done && item.hint && <p className="text-xs text-muted-foreground">{item.hint}</p>}
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
