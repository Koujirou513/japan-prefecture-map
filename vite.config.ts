import { defineConfig } from 'vitest/config';

export default defineConfig({
  // GitHub Pages ではリポジトリ名のサブパス(https://<user>.github.io/japan-prefecture-map/)で公開される
  base: '/japan-prefecture-map/',
  test: {
    include: ['tests/**/*.test.ts'],
  },
});
