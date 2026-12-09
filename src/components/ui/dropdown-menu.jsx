import * as Primitive from "@radix-ui/react-dropdown-menu";

export const DropdownMenu = Primitive.Root;
export const DropdownMenuTrigger = Primitive.Trigger;
export function DropdownMenuContent({ children, align = "end" }) {
  return <Primitive.Portal><Primitive.Content align={align} sideOffset={4} collisionPadding={8} className="popover min-w-36 p-1">{children}</Primitive.Content></Primitive.Portal>;
}
export function DropdownMenuItem({ icon: Icon, children, ...props }) {
  return <Primitive.Item className="menu-item" {...props}>{Icon && <Icon strokeWidth={1.75} />}{children}</Primitive.Item>;
}
