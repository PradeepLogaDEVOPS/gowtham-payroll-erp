import { defineConfig } from 'vitest/config';
import path from 'node:path';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
  },
  resolve: {
    alias: {
      '@': path.resolve(__dirname),
      'firebase/app': path.resolve(__dirname, 'lib/local/app.ts'),
      'firebase/auth': path.resolve(__dirname, 'lib/local/auth.ts'),
      'firebase/firestore': path.resolve(__dirname, 'lib/local/firestore.ts'),
      'firebase/storage': path.resolve(__dirname, 'lib/local/storage.ts'),
      'firebase/app-check': path.resolve(__dirname, 'lib/local/app-check.ts'),
    },
  },
});
