import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import path from "path";

// Unset: only this computer can connect. There is no login, so opening it up is a deliberate choice.
const host = process.env.HOST || undefined;

export default defineConfig({
  plugins: [react(), tailwindcss()],
  root: "src",
  base: "./",
  resolve: {
    alias: {
      "@": path.resolve(import.meta.dirname, "./src"),
    },
  },
  server: {
    port: 8080,
    strictPort: true,
    open: false,
    host,
    fs: {
      // Vite's root is src/, so name the folders outside it that pages load from
      allow: [import.meta.dirname, path.resolve(import.meta.dirname, "../shared")],
    },
    proxy: {
      "/api": {
        target: process.env.VITE_BACKEND_URL || "http://127.0.0.1:8082",
        changeOrigin: true,
      },
    },
  },
  preview: {
    port: 4173,
    open: false,
    host,
  },
  build: {
    outDir: "../dist",
    emptyOutDir: true,
    rollupOptions: {
      output: {
        entryFileNames: "assets/[name].js",
        chunkFileNames: "assets/[name].js",
        assetFileNames: "assets/[name].[ext]",
      },
    },
  },
});
