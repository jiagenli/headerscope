import { useRef } from "react";
import * as Primitive from "@radix-ui/react-dialog";
import { X } from "lucide-react";
import { IconButton } from "./button.jsx";

export const Dialog = Primitive.Root;
export const DialogTitle = Primitive.Title;
export const DialogDescription = Primitive.Description;
export function DialogContent({ title, description, children }) {
  const active = document.activeElement;
  const menuTrigger = active?.closest('[role="menu"]')?.getAttribute("aria-labelledby");
  const returnFocus = useRef(menuTrigger ? document.getElementById(menuTrigger) : active);
  return <Primitive.Portal><Primitive.Overlay className="dialog-overlay" />
    <Primitive.Content aria-describedby={description ? "dialog-description" : undefined} className="dialog-content" onCloseAutoFocus={event => {
      if (returnFocus.current?.isConnected) {
        event.preventDefault();
        returnFocus.current.focus();
      }
    }}>
      <div className="flex items-center justify-between gap-4"><DialogTitle className="text-base font-semibold">{title}</DialogTitle>
        <Primitive.Close asChild><IconButton icon={X} label="关闭" /></Primitive.Close></div>
      {description && <DialogDescription id="dialog-description" className="text-xs text-secondary">{description}</DialogDescription>}{children}
    </Primitive.Content></Primitive.Portal>;
}
