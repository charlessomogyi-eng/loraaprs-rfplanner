import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import tailwindcss from '@tailwindcss/vite'
import { execSync } from 'node:child_process'

// Short git commit, shown in bug reports so we know which build someone ran.
let commit = 'dev'
try {
  commit = execSync('git rev-parse --short HEAD', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim() || 'dev'
} catch {
  /* not a git checkout (or no git on the build machine) */
}

// https://vite.dev/config/
export default defineConfig(({ command }) => ({
  plugins: [vue(), tailwindcss()],
  define: { __APP_COMMIT__: JSON.stringify(commit) },
  // Relative asset paths in production so the build works at any path. The
  // app has no client-side routing, so a relative base is safe. Dev stays '/'.
  base: command === 'build' ? './' : '/',
  worker: {
    format: 'es',
  },
  build: {
    // LoRa APRS change: the site is served at loraaprs.io/rfplanner/ by a
    // Cloudflare Worker whose static-asset lookup uses the full request path,
    // so the app is built into dist/rfplanner/ (see wrangler.jsonc).
    outDir: 'dist/rfplanner',
    emptyOutDir: true,
    rollupOptions: {
      output: {
        // Split the big, stable vendors into their own chunks so they load in
        // parallel with the app code and stay cached across app-only deploys
        // (#16). The WASM engine is split separately via a dynamic import.
        manualChunks(id: string) {
          if (id.includes('node_modules/maplibre-gl')) return 'maplibre';
          if (/node_modules\/(@vue|vue|pinia|@vueuse)\//.test(id)) return 'vue';
        },
      },
    },
    // maplibre-gl is ~1 MB (283 kB gzip) and can't be split further; it now
    // lives in its own cacheable chunk, so raise the limit past it.
    chunkSizeWarningLimit: 1100,
  },
}))
