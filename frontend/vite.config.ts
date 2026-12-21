import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  optimizeDeps: {
    // The shared workspace package compiles to CommonJS; let Vite pre-bundle it in dev.
    include: ["@meeting-summary/shared"],
  },
  build: {
    commonjsOptions: {
      // The workspace symlink resolves outside node_modules, so include shared/dist explicitly.
      include: [/node_modules/, /[\\/]shared[\\/]dist[\\/]/],
      transformMixedEsModules: true,
    },
  },
  server: {
    port: 5173,
    proxy: {
      "/api": {
        target: "http://localhost:3000",
        changeOrigin: false,
      },
    },
  },
  test: {
    environment: "jsdom",
    globals: true,
    setupFiles: "./src/test/setup.ts",
    css: false,
    restoreMocks: true,
    clearMocks: true,
  },
});
