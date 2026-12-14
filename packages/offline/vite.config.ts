import { defineConfig } from "vite";
import { viteSingleFile } from "vite-plugin-singlefile";

export default defineConfig({
  plugins: [viteSingleFile({ removeViteModuleLoader: true })],
  define: { "process.env.NEXT_PUBLIC_SITE_URL": '""' },
  build: { target: "es2020", outDir: "dist", emptyOutDir: true, assetsInlineLimit: 100_000_000, modulePreload: false },
});
