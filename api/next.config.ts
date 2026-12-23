import type { NextConfig } from "next";

const config: NextConfig = {
  output: "standalone", // imagen Docker mínima
  // El repo tiene otro package-lock.json en la raíz (backend de Amplify): sin esto Next toma la
  // raíz del repo como proyecto y cambia la forma de `.next/standalone`. Los scripts corren en api/.
  outputFileTracingRoot: process.cwd(),
  turbopack: { root: process.cwd() },
  poweredByHeader: false,
  // Binario nativo + proceso hijo que busca junto a sus propios archivos: no se puede empaquetar.
  serverExternalPackages: ["@llamaindex/liteparse"],
};

export default config;
