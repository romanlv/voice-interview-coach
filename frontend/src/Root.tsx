import App from "./App";
import { OnlineApp } from "./components/online/OnlineApp";
import { LoadFailed } from "./components/Page";
import { fetchConfig } from "./features/api/space.ts";
import { useLoad } from "./hooks/useLoad";
import { ThemeContext, useThemeSetting } from "./lib/theme";

/** Asks the server which version this is: local, or online with private spaces. */
export default function Root() {
  const theme = useThemeSetting();
  const config = useLoad(fetchConfig, "config");
  return (
    <ThemeContext value={theme}>
      {config.error && (
        <main className="mx-auto max-w-xl px-6 py-16">
          <LoadFailed message={config.error} onRetry={config.reload} />
        </main>
      )}
      {config.data?.mode === "local" && <App />}
      {config.data?.mode === "online" && <OnlineApp config={config.data} />}
    </ThemeContext>
  );
}
