import { Dialog } from "radix-ui";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

interface SheetProps {
  title: string;
  description?: string;
  onClose: () => void;
  className?: string;
  children: ReactNode;
}

/** A panel over the page: from the bottom on a phone, in the middle on a computer. */
export function Sheet({ title, description, onClose, className, children }: SheetProps) {
  return (
    <Dialog.Root open onOpenChange={(open) => !open && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 animate-in bg-black/30 fade-in dark:bg-black/60" />
        <Dialog.Content
          {...(description ? {} : { "aria-describedby": undefined })}
          className={cn(
            "fixed inset-x-0 bottom-0 z-50 flex max-h-[92dvh] animate-in flex-col gap-3 overflow-y-auto rounded-t-[28px] bg-popover px-6 pt-7 pb-[max(2rem,env(safe-area-inset-bottom))] fade-in slide-in-from-bottom-4 outline-none sm:inset-x-auto sm:top-1/2 sm:bottom-auto sm:left-1/2 sm:w-[440px] sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-[28px]",
            className,
          )}
        >
          <Dialog.Title className="text-[22px] leading-tight font-semibold">{title}</Dialog.Title>
          {description && (
            <Dialog.Description className="text-muted-foreground">{description}</Dialog.Description>
          )}
          {children}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
