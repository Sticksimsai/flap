import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
export default defineConfig({
  root: "web", plugins: [react()], define: { "import.meta.env.VITE_PREVIEW": "false" },
  build: { outDir: "../dist", emptyOutDir: true },
  server: { proxy: { "/api": "http://localhost:3000", "/i": "http://localhost:3000" } },
});
