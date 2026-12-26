import { useApp } from "../hooks/useApp";

/** Why the last interview didn't start */
export function StartError() {
  const { startError, dismissStartError } = useApp();
  if (!startError) return null;
  return (
    <div role="alert" className="flex items-start gap-4 rounded-2xl bg-panel p-5">
      <div className="flex-1">
        <p className="font-semibold">The interview didn't start</p>
        <p className="text-muted-foreground">{startError}</p>
      </div>
      <button
        type="button"
        onClick={dismissStartError}
        className="-my-2 min-h-11 font-semibold underline underline-offset-[3px]"
      >
        Close
      </button>
    </div>
  );
}
