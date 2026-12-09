import { cn } from "./utils.js";
export function Input({ className, ...props }) {
  return <input className={cn("h-8 w-full min-w-0 rounded-md border bg-surface px-2.5 text-xs shadow-xs placeholder:text-quiet disabled:opacity-50", className)} {...props} />;
}
