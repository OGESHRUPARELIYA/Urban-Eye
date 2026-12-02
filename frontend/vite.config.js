import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    open: true,
  },
  // .glb isn't in Vite's default recognized-asset list, so without this the
  // GroupMembersLanyard team section's card.glb import fails to build.
  assetsInclude: ['**/*.glb'],
  build: {
    rollupOptions: {
      output: {
        // Split big third-party libraries into their own long-cacheable
        // chunks: they change far less often than app code, so a redeploy
        // doesn't force users to re-download React/three.js/etc., and pages
        // only pull in the libraries they actually use.
        manualChunks(id) {
          // Vite's preload helper (used by every lazy page import) and the
          // CommonJS interop helper live with React — the one vendor chunk
          // every page loads anyway — instead of inside a big optional chunk.
          if (id.includes('preload-helper') || id.includes('commonjsHelpers')) return 'vendor-react';
          if (!id.includes('node_modules')) return undefined;
          const pkg = id.split(/[\\/]node_modules[\\/]/).pop();
          const is = (re) => re.test(pkg);
          if (is(/^(three|@react-three|three-stdlib|troika|camera-controls|maath|meshline|@monogrid|react-reconciler|its-fine|react-use-measure|suspend-react|zustand|@use-gesture|tunnel-rat|stats|detect-gpu|lamina|glsl)/)) return 'vendor-three';
          if (is(/^(recharts|d3-|victory-vendor|recharts-scale|decimal\.js-light|lodash|react-smooth|fast-equals|eventemitter3|react-transition-group|dom-helpers|internmap)/)) return 'vendor-charts';
          if (is(/^(leaflet|react-leaflet|@react-leaflet)/)) return 'vendor-map';
          if (is(/^(framer-motion|motion-dom|motion-utils)/)) return 'vendor-motion';
          if (is(/^(react|react-dom|react-router|react-router-dom|@remix-run|scheduler)[\\/]/)) return 'vendor-react';
          // Everything else (small shared helpers like @babel/runtime,
          // prop-types, clsx) gets its own tiny chunk — otherwise Rollup tucks
          // them inside one of the big vendor chunks above, and the landing
          // page ends up pre-loading three.js or the chart library just to
          // reach a 1 KB helper.
          return 'vendor-misc';
        },
      },
    },
  },
  optimizeDeps: {
    include: ['three', '@react-three/fiber', '@react-three/drei'],
  },
});