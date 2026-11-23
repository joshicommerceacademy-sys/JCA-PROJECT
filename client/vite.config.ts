import fs from "fs"
import path from "path"
import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

// The app version (shown bottom-right on every page) comes from "version" in client/package.json.
// Raise it every time you upload a change: Update button appears for everyone who has the site open.
const appVersion: string = JSON.parse(fs.readFileSync(path.resolve(import.meta.dirname, "./package.json"), "utf8")).version

// Writes dist/version.json so open browsers can compare their own version with the one on the server.
const versionFile: Plugin = {
  name: "emit-version-json",
  generateBundle() {
    this.emitFile({ type: "asset", fileName: "version.json", source: JSON.stringify({ version: appVersion }) })
  },
}

// https://vite.dev/config/
export default defineConfig({
  define: { __APP_VERSION__: JSON.stringify(appVersion) },
  build: { chunkSizeWarningLimit: 900 },
  plugins: [react(), tailwindcss(), versionFile],
  resolve: {
    alias: {
      "@": path.resolve(import.meta.dirname, "./src"),
    },
  },
  server: {
    port: 5173,
    host: true, // listen on the LAN so a phone on the same Wi-Fi can open http://<this-PC-IP>:5173
    proxy: {
      '/api': 'http://localhost:5000',
      '/uploads': 'http://localhost:5000',
    },
  },
})
