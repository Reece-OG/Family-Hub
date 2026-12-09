import type { Config } from "tailwindcss";

const config: Config = {
  darkMode: "class",
  content: ["./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        // v5.2.0 — brand follows the active theme preset (globals.css).
        // `bg-brand`, `text-brand-ink`, `text-on-brand`, `ring-brand/40`…
        brand: {
          DEFAULT: "rgb(var(--brand) / <alpha-value>)",
          ink: "rgb(var(--brand-ink) / <alpha-value>)",
        },
        "on-brand": "rgb(var(--on-brand) / <alpha-value>)",
      },
      // v5.2.0 — rounded-xl / rounded-2xl follow the preset (Pastel is rounder).
      borderRadius: {
        xl: "var(--radius-xl)",
        "2xl": "var(--radius-2xl)",
      },
      fontFamily: {
        sans: [
          "system-ui",
          "-apple-system",
          "BlinkMacSystemFont",
          "Segoe UI",
          "Roboto",
          "Helvetica",
          "Arial",
          "sans-serif",
        ],
      },
      boxShadow: {
        soft: "0 10px 25px -12px rgba(0,0,0,0.15)",
      },
    },
  },
  plugins: [],
};
export default config;
