import { defineConfig } from 'vitest/config'
import path from 'path'

// Standalone from vite.config.ts so the PWA plugin never loads under test.
export default defineConfig({
  resolve: {
    alias: {
      '@': path.resolve(import.meta.dirname, './src'),
    },
  },
  test: {
    environment: 'node',
    setupFiles: ['./vitest.setup.ts'],
    include: ['src/**/*.test.ts'],
  },
})
