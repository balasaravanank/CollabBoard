import { defineConfig } from "vite";
import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";

// y-webrtc pulls in simple-peer, which expects a Node-style `global`.
export default defineConfig({
  plugins: [react()],
  define: { global: "globalThis" },
  resolve: {
    alias: {
      // jsPDF's HTML renderer needs canvg; the board exports canvas images instead.
      canvg: fileURLToPath(new URL("./src/lib/canvgStub.ts", import.meta.url)),
    },
  },
  // In development the auth service runs beside the app; the app always talks to its own origin, which is
  // what production does through nginx too.
  server: {
    proxy: {
      "/api": { target: process.env.AUTH_URL ?? "http://localhost:8093", changeOrigin: false },
    },
  },
  build: { target: "es2020", chunkSizeWarningLimit: 900 },
});
