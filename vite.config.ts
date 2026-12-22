import { defineConfig } from 'vite'
import pkg from './package.json' with { type: 'json' }
import vue from '@vitejs/plugin-vue'
import { resolve } from 'node:path'

export default defineConfig({
  root: 'app',
  define: { 'import.meta.env.VITE_PIANO_VERSION': JSON.stringify(pkg.version) },
  base: './',
  plugins: [vue()],
  build: { outDir: '../dist', emptyOutDir: true },
  server: {
    host: '127.0.0.1',
    fs: {
      strict: true,
      allow: [resolve('app'), resolve('node_modules'), resolve('docs/第三方许可.txt')],
      deny: [
        '.env',
        '.env.*',
        '*.{crt,pem,key,ppk}',
        '**/.git/**',
        '**/*id_ed25519*',
        '**/*id_rsa*',
        '**/recovery/**',
      ],
    },
  },
})
