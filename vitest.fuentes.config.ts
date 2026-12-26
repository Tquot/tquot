import path from "node:path";
import { defineConfig } from "vitest/config";

// npm run probar-fuentes: llama a las fuentes reales con las claves de .env.local
try {
  process.loadEnvFile(".env.local");
} catch {
  console.error("No encuentro .env.local en esta carpeta");
}

export default defineConfig({
  test: { environment: "node", include: ["scripts/probar-fuentes.ts"], testTimeout: 280_000, reporters: ["dot"] },
  resolve: { alias: { "@": path.resolve(__dirname, ".") } },
});
