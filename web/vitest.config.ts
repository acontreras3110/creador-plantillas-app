import { defineConfig } from 'vitest/config'

// Solo funciones puras: entorno node, sin DOM.
export default defineConfig({ test: { environment: 'node', include: ['src/**/*.test.ts'] } })
