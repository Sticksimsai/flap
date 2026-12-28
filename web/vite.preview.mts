/** Builds the site as one HTML file that runs on saved sample data, for sharing the design. */
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
export default defineConfig({
  root: "web", plugins: [react()], define: { "import.meta.env.VITE_PREVIEW": "true" },
  build: { outDir: "../dist-preview", emptyOutDir: true, assetsInlineLimit: 1e8, cssCodeSplit: false, modulePreload: false, rollupOptions: { output: { inlineDynamicImports: true } } },
});
