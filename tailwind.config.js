/** @type {import('tailwindcss').Config} */
export default {
  // Follow the app's dark/light toggle (html.class "dark"), not the OS setting.
  darkMode: "class",
  content: [
    "./index.html",
    "./src/**/*.{vue,js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        primary: "var(--color-primary)",
        separator: "var(--color-separator)",
      },
      screens: {
        'lg': '1300px',
      },
    },
  },
  plugins: [],
}