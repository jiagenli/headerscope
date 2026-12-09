import { forwardRef } from "react";
import { cn } from "./utils.js";

const variants = {
  outline: "border bg-surface shadow-xs hover:bg-muted",
  primary: "bg-primary text-white hover:brightness-95",
  ghost: "hover:bg-muted hover:text-foreground",
  success: "bg-success-soft text-success"
};
const sizes = { sm: "h-8 px-2.5", icon: "size-8", mini: "size-6 text-slate-400" };

export const Button = forwardRef(function Button({ variant = "outline", size = "sm", className, type = "button", ...props }, ref) {
  return <button ref={ref} type={type} className={cn("inline-flex shrink-0 items-center justify-center gap-1.5 rounded-md text-xs font-medium whitespace-nowrap transition-colors disabled:opacity-40", variants[variant], sizes[size], className)} {...props} />;
});
export function IconButton({ label, icon: Icon, size = "icon", ...props }) {
  return <Button variant="ghost" size={size} title={label} aria-label={label} {...props}><Icon strokeWidth={1.75} size={size === "mini" ? 13.5 : 16} /></Button>;
}
