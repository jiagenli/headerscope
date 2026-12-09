import { cn } from "./utils.js";
export function Badge({ className, ...props }) {
  return <span className={cn("inline-flex shrink-0 items-center justify-center rounded-full bg-muted px-1.5 py-0.5 text-[10px] font-semibold tabular-nums", className)} {...props} />;
}
