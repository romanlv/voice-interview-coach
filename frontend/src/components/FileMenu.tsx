import { Copy, Download } from "lucide-react";
import { useEffect, useState } from "react";
import { Menu, type MenuAction } from "./ui/menu";

function download(fileName: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: "text/markdown" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  link.click();
  // The browser needs the address until the download has started
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

const NO_ACTIONS: MenuAction[] = [];

/** Copy and download for anything saved, after the actions of the page itself */
export function FileMenu({
  fileName,
  text,
  actions = NO_ACTIONS,
}: {
  fileName: string;
  text: string;
  actions?: MenuAction[];
}) {
  const [message, setMessage] = useState("");
  useEffect(() => {
    if (!message) return;
    const timer = setTimeout(() => setMessage(""), 2500);
    return () => clearTimeout(timer);
  }, [message]);

  const copy = () =>
    navigator.clipboard.writeText(text).then(
      () => setMessage("Copied"),
      () => setMessage("Couldn't copy"),
    );
  return (
    <span className="flex shrink-0 items-center gap-2">
      <span role="status" className="text-muted-foreground">
        {message}
      </span>
      <Menu
        label="File options"
        title="Options"
        actions={[
          ...actions,
          { label: "Copy text", icon: <Copy aria-hidden />, onSelect: copy },
          {
            label: "Download",
            icon: <Download aria-hidden />,
            onSelect: () => download(fileName, text),
          },
        ]}
      />
    </span>
  );
}
