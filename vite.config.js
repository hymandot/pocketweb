import { defineConfig } from 'vite'

const engine = 'http://127.0.0.1:4317'

export default defineConfig({
  root: 'frontend',
  build: { target: 'es2022', outDir: '../dist', emptyOutDir: true },
  server: {
    host: '127.0.0.1',
    proxy: {
      '/api': {
        target: engine,
        changeOrigin: true,
        configure(proxy) {
          proxy.on('proxyReq', (request) => {
            if (request.getHeader('origin')) request.setHeader('origin', engine)
          })
        }
      }
    }
  }
})
