import { defineConfig, type Plugin } from 'vite';

const TILES = 'https://tiles.openfreemap.org';

const POLICY = [
  "default-src 'none'",
  "script-src 'self'",
  "worker-src 'self'",
  "style-src 'self'",
  "font-src 'self'",
  `img-src 'self' data: blob: ${TILES}`,
  `connect-src 'self' ${TILES}`,
  "base-uri 'none'",
  "form-action 'none'",
].join('; ');

/** Only for builds, because the dev server injects inline styles and scripts. */
const contentSecurityPolicy: Plugin = {
  name: 'content-security-policy',
  apply: 'build',
  transformIndexHtml: () => [
    {
      tag: 'meta',
      attrs: { 'http-equiv': 'Content-Security-Policy', content: POLICY },
      injectTo: 'head-prepend',
    },
  ],
};

export default defineConfig({
  // Set BASE_PATH when hosting under a sub-path such as GitHub Pages.
  base: process.env.BASE_PATH ?? '/',
  plugins: [contentSecurityPolicy],
  worker: { format: 'es' },
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 1200,
    // Small fonts would be inlined as data: URLs, which the policy above blocks.
    assetsInlineLimit: (path) => (path.endsWith('.woff2') ? false : undefined),
  },
});
