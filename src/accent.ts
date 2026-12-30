// Centralised accent-color handling: one place to read/write the preference
// and apply it to the --color-primary CSS variable.
export const ACCENT_OPTIONS = [
  { value: "", label: "Default" },
  { value: "#991b1b", label: "Red" },
  { value: "#a16207", label: "Amber" },
  { value: "#6b21a8", label: "Lila" },
  { value: "#166534", label: "Green" },
  { value: "#374151", label: "Grey" },
];

export function getStoredAccent(): string {
  return localStorage.getItem("ot-accent") || "";
}

export function applyAccent(color: string, fallback: string): void {
  const value = color || fallback;
  document.documentElement.style.setProperty("--color-primary", value);
  if (color) {
    localStorage.setItem("ot-accent", color);
  } else {
    localStorage.removeItem("ot-accent");
  }
}
