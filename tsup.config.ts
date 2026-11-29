import { defineConfig } from 'tsup';

export default defineConfig({
  entry: ['server/src/index.ts'],
  outDir: 'dist/server',
  format: ['cjs'],
  target: 'node22',
  platform: 'node',
  sourcemap: true,
  clean: true,
  splitting: false,
  dts: false,
  external: ['koa', '@koa/router', 'koa-bodyparser', 'koa-compress', 'koa-static'],
});
