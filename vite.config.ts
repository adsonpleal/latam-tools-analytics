import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [react()],
  build: { target: "es2022" },
  // `pnpm vite` gives hot reload on the dashboard; the API comes from `wrangler dev`.
  server: { proxy: { "/api": "http://localhost:8791" } },
});
