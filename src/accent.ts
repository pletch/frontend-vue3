// Centralised accent-color handling: one place to read/write the preference
// and apply it to the --color-primary CSS variable.
const STORAGE_KEY = "owntracks-accent";

export const ACCENT_OPTIONS = [
  { value: "", label: "Default" },
  { value: "#991b1b", label: "Red" },
  { value: "#a16207", label: "Amber" },
  { value: "#6b21a8", label: "Purple" },
  { value: "#166534", label: "Green" },
  { value: "#374151", label: "Gray" },
];

export function getStoredAccent(): string {
  // Ignore a color that is no longer offered: the menu could not show it.
  const stored = localStorage.getItem(STORAGE_KEY);
  return ACCENT_OPTIONS.some(({ value }) => value === stored)
    ? (stored ?? "")
    : "";
}

export function applyAccent(color: string, fallback: string): void {
  const value = color || fallback;
  document.documentElement.style.setProperty("--color-primary", value);
  if (color) {
    localStorage.setItem(STORAGE_KEY, color);
  } else {
    localStorage.removeItem(STORAGE_KEY);
  }
}
