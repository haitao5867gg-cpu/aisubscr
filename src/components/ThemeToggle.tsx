"use client";

import { useTheme } from "./ThemeProvider";
import { useDict } from "@/components/LocaleProvider";
import { ShopIcon } from "./ShopIcon";

export function ThemeToggle() {
  const zh = useDict();
  const { theme, setTheme } = useTheme();
  const next = theme === "system" ? "light" : theme === "light" ? "dark" : "system";
  const label =
    theme === "system" ? zh.common.themeSystem : theme === "light" ? zh.common.themeLight : zh.common.themeDark;
  return (
    <button
      type="button"
      className="btn btn-ghost"
      title={`${zh.common.theme}: ${label}`}
      aria-label={`${zh.common.theme}: ${label}`}
      onClick={() => setTheme(next)}
    >
      <ShopIcon name={theme === "dark" ? "moon" : theme === "light" ? "sun" : "monitor"} />
    </button>
  );
}
