import { createContext, use, useEffect } from "react";
import { usePersistentState } from "../hooks/usePersistentState";

export type Theme = "light" | "dark" | "system";

const parseTheme = (raw: string): Theme => (raw === "dark" || raw === "system" ? raw : "light");

/** The appearance setting, applied to the page. index.html applies it once before React loads. */
export function useThemeSetting() {
  const [theme, setTheme] = usePersistentState<Theme>("theme", "light", parseTheme);

  useEffect(() => {
    const device = matchMedia("(prefers-color-scheme: dark)");
    const apply = () => {
      const dark = theme === "dark" || (theme === "system" && device.matches);
      document.documentElement.classList.toggle("dark", dark);
    };
    apply();
    device.addEventListener("change", apply);
    return () => device.removeEventListener("change", apply);
  }, [theme]);

  return [theme, setTheme] as const;
}

export const ThemeContext = createContext<ReturnType<typeof useThemeSetting>>(["light", () => {}]);
export const useTheme = () => use(ThemeContext);
