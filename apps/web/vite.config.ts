import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
export default defineConfig({
  plugins: [react()],
  server: {
    port: Number(process.env.WEB_PORT || 3000),
    proxy: { '/api': process.env.API_PROXY || 'http://127.0.0.1:3001' },
  },
  build: {
    outDir: 'dist',
    rollupOptions: {
      output: {
        manualChunks: {
          'chart-scales': ['victory-vendor/d3-scale', 'victory-vendor/d3-shape'],
          charts: ['recharts'],
          react: ['react', 'react-dom', 'react-router-dom'],
          tables: ['@tanstack/react-table'],
        },
      },
    },
  },
});
