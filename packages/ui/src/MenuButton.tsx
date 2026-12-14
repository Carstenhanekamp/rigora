import type { ReactNode } from "react";
import { Button, Menu, MenuItem, MenuTrigger, Popover, Separator } from "react-aria-components";

const item = "flex min-h-8 cursor-pointer items-center gap-2.5 rounded-lg px-2 py-1 font-medium outline-none focus:bg-surface-hover"; // as in the Sidebar menu

// A pill button that opens a menu (Vindbaarheid's site picker). Only a chosen item acts; arrow keys never do.
export function MenuButton({
  label,
  children,
  items,
  onAction,
}: {
  label: string;
  children: ReactNode;
  items: { id: string; text: string; content?: ReactNode; separated?: boolean }[];
  onAction: (id: string) => void;
}) {
  return (
    <MenuTrigger>
      <Button
        aria-label={label}
        className="inline-flex h-(--size-button) max-w-[260px] items-center gap-2 rounded-full bg-bg px-3 text-(length:--text-ui) font-medium text-fg shadow-[0_0_0_1px_var(--line)] outline-none focus-visible:ring-2 focus-visible:ring-accent-4"
      >
        {children}
      </Button>
      <Popover placement="bottom end" offset={6} className="min-w-(--trigger-width) rounded-[14px] bg-bg p-1.5 shadow-[0_12px_32px_rgba(0,0,0,.12),0_0_0_1px_rgba(0,0,0,.06)]">
        <Menu className="flex flex-col gap-0.5 text-(length:--text-ui) outline-none" onAction={(key) => onAction(String(key))}>
          {items.flatMap((i) => [
            ...(i.separated ? [<Separator key={`${i.id}-sep`} className="mx-1.5 my-1 h-px bg-line" />] : []),
            <MenuItem key={i.id} id={i.id} textValue={i.text} className={item}>
              {i.content ?? i.text}
            </MenuItem>,
          ])}
        </Menu>
      </Popover>
    </MenuTrigger>
  );
}
