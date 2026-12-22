/// <reference types="vitest" />
// From vitest/config, not vite: vite 8's UserConfigExport has no `test` key, so
// the block below is a TS2769 against vite's own overloads. Both exports are
// `config => config`; the emitted build is identical either way.
import { defineConfig } from "vitest/config";
import pyodideAssets from 'crypto-lab-hidden-bit/vite-pyodide';
import pythonKit from 'crypto-lab-hidden-bit/vite-python-kit';

export default defineConfig({
  worker: { format: 'es' as const },
  plugins: [
    pyodideAssets(),
    pythonKit({ directory: 'python', fileName: 'timing-oracle-python-kit.zip', prefix: 'timing-oracle-python-kit' }),
  ],
  base: "/crypto-lab-timing-oracle/",
  build: { target: 'es2022' },
  test: {
    // The Playwright a11y spec lives in e2e/ and must not be collected by vitest.
    exclude: ["e2e/**", "node_modules/**", "dist/**"],
  },
});
