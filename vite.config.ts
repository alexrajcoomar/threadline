import { defineConfig, loadEnv, type ViteDevServer } from 'vite'

export default defineConfig(({ mode }) => {
  // Keys stay in the server process. Nothing here is exposed to the browser bundle.
  const env = loadEnv(mode, process.cwd(), ['THREADLINE_', 'GEMINI_', 'XAI_'])
  for (const [key, value] of Object.entries(env)) process.env[key] ??= value
  return {
    // ExcelJS is most of it, and it loads from this computer.
    build: { chunkSizeWarningLimit: 1000 },
    server: {
      fs: {
        deny: ['.env', '.env.*', '**/.git/**', '**/.local/**', '**/*.pem', '**/*.crt'],
      },
    },
    plugins: [
      {
        name: 'local-api',
        async configureServer(server: ViteDevServer) {
          const { handle } = await import('./server/api.ts')
          server.middlewares.use('/api', (req, res) => void handle(req, res))
        },
      },
    ],
  }
})
