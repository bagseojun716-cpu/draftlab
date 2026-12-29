import fs from 'node:fs';
import path from 'node:path';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';

const pkg = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, '..', 'package.json'), 'utf8')) as { version: string };

/** Every browser this runs in reads woff2, so the older copies of the fonts are left out. */
const woff2Only: Plugin = {
  name: 'woff2-only',
  enforce: 'pre',
  transform(code, id) {
    if (!/@fontsource.*\.css$/.test(id)) return null;
    return code.replace(/,\s*url\([^)]*\.woff\)\s*format\('woff'\)/g, '');
  },
};

/** The published page may only talk to the places it needs. */
const CSP = [
  "default-src 'self'",
  "img-src 'self' blob: data: https://cdn.brawlify.com",
  "connect-src 'self' https://cdn.brawlify.com https://*.github.io https://api.github.com https://api.groq.com",
  "style-src 'self' 'unsafe-inline'",
  "font-src 'self' data:",
  "media-src 'self' blob:",
  "worker-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'none'",
].join('; ');
const csp: Plugin = {
  name: 'csp',
  transformIndexHtml: () => [{ tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: CSP }, injectTo: 'head-prepend' }],
};

export default defineConfig(({ mode }) => {
  const standalone = mode === 'standalone';
  return {
    // Relative paths: the same build works under any folder (GitHub Pages) and inside the app.
    base: standalone ? './' : '/',
    plugins: [woff2Only, react(), ...(standalone ? [csp] : [])],
    define: { __APP_VERSION__: JSON.stringify(pkg.version) },
    build: {
      outDir: standalone ? 'dist-web' : 'dist',
      rollupOptions: { input: standalone ? { main: 'index.html', overlay: 'overlay.html', home: 'home/index.html' } : { main: 'index.html' } },
    },
    server: {
      port: 5173,
      proxy: { '/api': 'http://127.0.0.1:8787' },
      fs: { allow: ['..'] },
    },
  };
});
