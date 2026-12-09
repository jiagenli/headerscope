import * as Primitive from "@radix-ui/react-select";
import { Check, ChevronDown, ChevronUp } from "lucide-react";
import { cn } from "./utils.js";

export const Select = Primitive.Root;
export const SelectValue = Primitive.Value;
export function SelectTrigger({ children, className, ...props }) {
  return <Primitive.Trigger className={cn("flex h-8 w-full min-w-0 items-center justify-between gap-1 rounded-md border bg-surface px-2.5 text-xs shadow-xs hover:bg-muted [&>span]:truncate", className)} {...props}>
    {children}<Primitive.Icon asChild><ChevronDown strokeWidth={1.75} className="h-3.5 w-3.5 opacity-50 shrink-0" /></Primitive.Icon>
  </Primitive.Trigger>;
}
export function SelectContent({ children }) {
  return <Primitive.Portal><Primitive.Content className="popover select-content" position="popper" sideOffset={4} collisionPadding={8}>
    <Primitive.ScrollUpButton className="scroll-arrow"><ChevronUp strokeWidth={1.75} /></Primitive.ScrollUpButton>
    <Primitive.Viewport className="p-1">{children}</Primitive.Viewport>
    <Primitive.ScrollDownButton className="scroll-arrow"><ChevronDown strokeWidth={1.75} /></Primitive.ScrollDownButton>
  </Primitive.Content></Primitive.Portal>;
}
export function SelectItem({ children, ...props }) {
  return <Primitive.Item className="menu-item pr-7" {...props}><Primitive.ItemText>{children}</Primitive.ItemText>
    <Primitive.ItemIndicator className="absolute right-2"><Check strokeWidth={1.75} /></Primitive.ItemIndicator>
  </Primitive.Item>;
}
export function Choice({ label, value, onChange, options, placeholder, ...props }) {
  return <Select value={value} onValueChange={onChange}><SelectTrigger aria-label={label} {...props}><SelectValue placeholder={placeholder} /></SelectTrigger>
    <SelectContent>{options.map(([key, text, disabled]) => <SelectItem key={key} value={key} disabled={disabled}>{text}</SelectItem>)}</SelectContent>
  </Select>;
}
