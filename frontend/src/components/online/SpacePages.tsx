import { useState } from "react";
import { deleteData, fetchLink } from "../../features/api/space.ts";
import { useApp } from "../../hooks/useApp";
import { useLoad } from "../../hooks/useLoad";
import { LoadFailed, Loading, Page } from "../Page";
import { Button } from "../ui/button";
import { Sheet } from "../ui/sheet";
import { PrivacyText } from "./Privacy";
import { PrivateLink } from "./PrivateLink";

/** The private link of the open space, at any time */
export function LinkPage() {
  const link = useLoad(fetchLink, "link");
  return (
    <Page title="Private link" back={{ page: "home" }} backLabel="Positions">
      <p className="-mt-3 text-muted-foreground">
        Open it on another device to continue there with the same resume, positions and sessions.
      </p>
      {link.error && <LoadFailed message={link.error} onRetry={link.reload} />}
      {link.data && <PrivateLink link={link.data} />}
      {!link.data && !link.error && <Loading />}
    </Page>
  );
}

export function PrivacyPage() {
  const { online } = useApp();
  const [deleting, setDeleting] = useState(false);
  if (!online) return null;
  return (
    <Page title="Privacy" back={{ page: "home" }} backLabel="Positions">
      <PrivacyText config={online.config} />
      <Button
        variant="outline"
        className="self-start text-destructive"
        onClick={() => setDeleting(true)}
      >
        Delete my data
      </Button>
      {deleting && <DeleteSheet onClose={() => setDeleting(false)} onDeleted={online.onDeleted} />}
    </Page>
  );
}

function DeleteSheet({ onClose, onDeleted }: { onClose: () => void; onDeleted: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function remove() {
    setBusy(true);
    setError(null);
    try {
      await deleteData();
      onDeleted();
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }
  return (
    <Sheet
      title="Delete everything?"
      description="Your resume, positions, interviewers, sessions and notes will be deleted. You can't undo this, and your private link will stop working on all devices. The demo time you've used still counts."
      onClose={() => !busy && onClose()}
    >
      {error && (
        <p role="alert" className="text-destructive">
          {error}
        </p>
      )}
      <Button variant="dark" className="mt-2" onClick={onClose} disabled={busy}>
        Keep my data
      </Button>
      <Button
        variant="ghost"
        className="text-destructive hover:text-destructive"
        onClick={remove}
        disabled={busy}
      >
        {busy ? "Deleting..." : "Delete everything"}
      </Button>
    </Sheet>
  );
}
