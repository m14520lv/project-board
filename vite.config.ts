import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

const CSP = [
  "default-src 'self'",
  "connect-src 'self' https://api.github.com https://127.0.0.1:47322 http://127.0.0.1:47321",
  "img-src 'self' data:",
  "style-src 'self' 'unsafe-inline'",
  "script-src 'self'",
].join('; ');

/** Vite's dev server needs inline scripts and websockets, so the CSP is injected into production builds only. */
function cspMeta(): Plugin {
  return {
    name: 'csp-meta',
    apply: 'build',
    transformIndexHtml: {
      order: 'post',
      handler: () => [
        { tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: CSP }, injectTo: 'head-prepend' },
      ],
    },
  };
}

/** A fork's Pages site lives at /<its repo name>/; the deploy workflow sets BASE_PATH to match (D-131). */
const BASE_PATH = process.env.BASE_PATH || '/project-board/';

export default defineConfig(({ command, isPreview }) => ({
  base: command === 'build' || isPreview ? BASE_PATH : '/',
  plugins: [react(), cspMeta()],
  build: {
    target: 'es2022',
    sourcemap: false,
    // Lazy chunks load in the background anyway (D-62), and their preload links make WebKit warn on a slow device when
    // the import that uses them lands over 3 s after load (D-146). The page's own preloads stay; CSS is never dropped.
    modulePreload: { resolveDependencies: (_file, deps, { hostType }) => (hostType === 'html' ? deps : []) },
    // M9 (D-62): the framework is its own long-cached chunks. Only named packages, so lazy ones like chrono-node stay lazy.
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            { name: 'react', test: /node_modules[\\/](react|react-dom|scheduler)[\\/]/, priority: 2 },
            { name: 'motion', test: /node_modules[\\/](motion|framer-motion|motion-dom|motion-utils)[\\/]/, priority: 1 },
          ],
        },
      },
    },
  },
  server: { port: 5173, strictPort: true },
  preview: { port: 4173, strictPort: true },
}));
