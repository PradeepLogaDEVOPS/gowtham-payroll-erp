import type { NextConfig } from 'next';
import path from 'path';

const nextConfig: NextConfig = {
  allowedDevOrigins: ['192.168.1.6', 'localhost', '127.0.0.1'],
  devIndicators: false,
  experimental: {
    cpus: 1,
    staleTimes: {
      dynamic: 60,
      static: 300,
    },
    optimizePackageImports: [
      'lucide-react',
      'date-fns',
      'date-fns-tz',
      'xlsx',
      '@radix-ui/react-icons',
      '@radix-ui/react-dialog',
      '@radix-ui/react-popover',
      '@radix-ui/react-select',
      '@radix-ui/react-tabs',
      '@radix-ui/react-dropdown-menu',
      '@supabase/supabase-js',
      '@supabase/ssr',
    ],
  },
  turbopack: {
    resolveAlias: {
      'firebase/app': './lib/local/app.ts',
      'firebase/auth': './lib/local/auth.ts',
      'firebase/firestore': './lib/local/firestore.ts',
      'firebase/storage': './lib/local/storage.ts',
      'firebase/app-check': './lib/local/app-check.ts',
    },
  },
  webpack: (config) => {
    config.resolve = config.resolve || {};
    config.resolve.alias = {
      ...(config.resolve.alias || {}),
      'firebase/app$': path.resolve(__dirname, 'lib/local/app.ts'),
      'firebase/auth$': path.resolve(__dirname, 'lib/local/auth.ts'),
      'firebase/firestore$': path.resolve(__dirname, 'lib/local/firestore.ts'),
      'firebase/storage$': path.resolve(__dirname, 'lib/local/storage.ts'),
      'firebase/app-check$': path.resolve(__dirname, 'lib/local/app-check.ts'),
    };
    return config;
  },
};

export default nextConfig;
