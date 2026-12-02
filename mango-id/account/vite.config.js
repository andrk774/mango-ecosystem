import {defineConfig} from 'vite';
export default defineConfig({base:'./',build:{outDir:'../themes/mango/account/resources',emptyOutDir:false,rollupOptions:{input:'src/main.jsx',output:{entryFileNames:'mango.js',chunkFileNames:'assets/[name]-[hash].js',assetFileNames:asset=>asset.names?.some(n=>n.endsWith('.css'))?'mango.css':'assets/[name]-[hash][extname]'}}}});
