import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { VitePWA } from "vite-plugin-pwa";

export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      registerType: "autoUpdate",
      includeAssets: ["apple-touch-icon.png"],
      manifest: {
        name: "Media Inventory",
        short_name: "Inventory",
        description: "Track sourced books, DVDs, CDs and games through to an Amazon/eBay listing CSV",
        theme_color: "#111827",
        background_color: "#111827",
        display: "standalone",
        orientation: "portrait",
        start_url: "/",
        icons: [
          { src: "icon-192.png", sizes: "192x192", type: "image/png" },
          { src: "icon-512.png", sizes: "512x512", type: "image/png" },
          { src: "icon-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
        ],
      },
      workbox: {
        navigateFallbackDenylist: [/^\/api\//], // never serve cached HTML for API calls
      },
    }),
  ],
  server: {
    host: true, // reachable from your phone on the same Wi-Fi
    proxy: { "/api": "http://127.0.0.1:8001" },
  },
});
