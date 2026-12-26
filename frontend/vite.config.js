import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

const tls = path.join(path.dirname(fileURLToPath(import.meta.url)), "../backend/secrets/tls");
const cert = process.env.SPT_TLS_CERT || path.join(tls, "server.crt");
const key = process.env.SPT_TLS_KEY || path.join(tls, "server.key");

export default defineConfig(({ command }) => {
  if (command === "serve" && !fs.existsSync(cert))
    throw new Error("No HTTPS certificate yet: run `python certs.py` in the backend folder.");
  return {
    plugins: [react()],
    server: {
      port: 5173,
      strictPort: true,
      https: command === "serve" ? { cert: fs.readFileSync(cert), key: fs.readFileSync(key) } : undefined,
      // Loopback only, to our own certificate, so it is not verified again here.
      proxy: { "/api": { target: `https://127.0.0.1:${process.env.SPT_PORT || 8443}`, secure: false } },
    },
  };
});
