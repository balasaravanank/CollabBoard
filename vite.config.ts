import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// y-webrtc pulls in simple-peer, which expects a Node-style `global`.
export default defineConfig({
  plugins: [react()],
  define: { global: "globalThis" },
  build: { target: "es2020", chunkSizeWarningLimit: 900 },
});
