import { Ellipsis } from "lucide-react";
import { DropdownMenu } from "radix-ui";
import { type ReactNode, useState } from "react";

export interface MenuAction {
  label: string;
  icon: ReactNode;
  onSelect: () => void;
}

export const MENU_ITEM =
  "flex min-h-11 cursor-pointer items-center gap-3 rounded-xl px-3.5 font-medium outline-none data-highlighted:bg-accent max-sm:min-h-13 [&_svg]:size-5 [&_svg]:shrink-0";

/**
 * A button and the menu it opens. Radix opens a menu when the button is pressed, but on a small
 * screen the menu appears under the pointer, and letting go would choose what is there. So it opens
 * on the click.
 */
export function MenuButton({
  label,
  className,
  button,
  children,
}: {
  label?: string;
  className: string;
  button: ReactNode;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  return (
    <DropdownMenu.Root open={open} onOpenChange={setOpen}>
      <DropdownMenu.Trigger
        aria-label={label}
        className={className}
        onPointerDown={(e) => e.preventDefault()}
        onClick={() => setOpen(true)}
      >
        {button}
      </DropdownMenu.Trigger>
      {children}
    </DropdownMenu.Root>
  );
}

/** What a menu button opens: a small list under it on a computer, from the bottom on a phone */
export function MenuPanel({ align, children }: { align: "start" | "end"; children: ReactNode }) {
  return (
    <DropdownMenu.Portal>
      <DropdownMenu.Content
        data-menu
        align={align}
        sideOffset={4}
        collisionPadding={12}
        className="z-50 max-h-(--radix-dropdown-menu-content-available-height) min-w-48 animate-in overflow-y-auto rounded-2xl bg-popover p-1.5 shadow-lifted fade-in max-sm:max-h-[85dvh] max-sm:rounded-b-none max-sm:rounded-t-[28px] max-sm:px-3 max-sm:pt-5 max-sm:pb-[max(1.25rem,env(safe-area-inset-bottom))] max-sm:slide-in-from-bottom-4"
      >
        {children}
      </DropdownMenu.Content>
    </DropdownMenu.Portal>
  );
}

/** The "•••" button and its actions */
export function Menu({
  label,
  title,
  actions,
}: {
  label: string;
  /** What the actions are for. On a phone, where the list opens away from the button */
  title: string;
  actions: MenuAction[];
}) {
  return (
    <MenuButton
      label={label}
      className="flex size-11 shrink-0 items-center justify-center rounded-full hover:bg-accent"
      button={<Ellipsis className="size-[22px]" aria-hidden />}
    >
      <MenuPanel align="end">
        <DropdownMenu.Label className="px-3.5 pb-2 text-xl font-semibold wrap-anywhere sm:hidden">
          {title}
        </DropdownMenu.Label>
        {actions.map((a) => (
          <DropdownMenu.Item key={a.label} onSelect={a.onSelect} className={MENU_ITEM}>
            {a.icon}
            {a.label}
          </DropdownMenu.Item>
        ))}
      </MenuPanel>
    </MenuButton>
  );
}
