import { defineConfig } from 'vite';
import { readdirSync, statSync, writeFileSync, mkdirSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

/**
 * Emits public/asset-manifest.json listing every file under public/ plus the
 * emitted app chunks. The service worker precaches exactly this list so the
 * offline cache is complete and verifiable before it is activated.
 */
function assetManifestPlugin() {
  return {
    name: 'mecoa-asset-manifest',
    apply: 'build' as const,
    generateBundle(_options: unknown, bundle: Record<string, { fileName: string }>) {
      const root = process.cwd();
      const pub = join(root, 'public');
      const files: string[] = [];

      const walk = (dir: string) => {
        for (const name of readdirSync(dir)) {
          const p = join(dir, name);
          if (statSync(p).isDirectory()) walk(p);
          else files.push('/' + relative(root, p).split(sep).join('/'));
        }
      };
      walk(pub);

      for (const key of Object.keys(bundle)) {
        const fileName = bundle[key].fileName;
        if (!fileName.endsWith('.map')) files.push('/' + fileName);
      }

      files.sort();
      const manifest = { version: Date.now(), files };
      this.emitFile({
        type: 'asset',
        fileName: 'asset-manifest.json',
        source: JSON.stringify(manifest),
      });
      mkdirSync(join(root, 'dist'), { recursive: true });
      writeFileSync(join(root, '.asset-manifest.json'), JSON.stringify(manifest));
    },
  };
}

export default defineConfig({
  base: './',
  plugins: [assetManifestPlugin()],
  server: {
    host: '0.0.0.0',
    port: 5173,
    strictPort: false,
  },
  build: {
    target: 'es2020',
    chunkSizeWarningLimit: 1500,
    assetsInlineLimit: 0,
  },
});
