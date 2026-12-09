import * as Primitive from "@radix-ui/react-switch";
export function Switch(props) {
  return <Primitive.Root className="group inline-flex h-4 w-7 shrink-0 items-center rounded-full bg-quiet p-0.5 transition-colors data-[state=checked]:bg-primary" {...props}>
    <Primitive.Thumb className="size-3 rounded-full bg-white shadow-sm transition-transform group-data-[state=checked]:translate-x-3" />
  </Primitive.Root>;
}
