import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  server: {
    proxy: {
      // 开发模式把 API 请求转发到本地后端（node server/index.js）
      '/api': 'http://localhost:3001',
    },
  },
})
