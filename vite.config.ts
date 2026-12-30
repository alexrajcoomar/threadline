import { defineConfig, loadEnv, type PreviewServer, type ViteDevServer } from 'vite'

async function mountApi(server: ViteDevServer | PreviewServer) {
  const { handle } = await import('./server/api.ts')
  server.middlewares.use('/api', (req, res) => void handle(req, res))
}

export default defineConfig(({ mode }) => {
  // Keys stay in the server process. Nothing here is exposed to the browser bundle.
  const env = loadEnv(mode, process.cwd(), ['THREADLINE_', 'GEMINI_', 'XAI_'])
  for (const [key, value] of Object.entries(env)) process.env[key] ??= value
  // Production preview stays offline unless a provider is chosen, so no key is picked up by accident.
  if (mode === 'production') process.env.THREADLINE_AI_PROVIDER ||= 'none'
  const port = Number(process.env.PORT) || undefined
  return {
    // ExcelJS is most of it, and it loads from this computer.
    build: { chunkSizeWarningLimit: 1000 },
    server: {
      fs: {
        deny: ['.env', '.env.*', '**/.git/**', '**/.local/**', '**/*.pem', '**/*.crt'],
      },
    },
    preview: {
      host: '0.0.0.0',
      ...(port ? { port, strictPort: true } : {}),
    },
    plugins: [
      {
        name: 'local-api',
        configureServer: mountApi,
        configurePreviewServer: mountApi,
      },
    ],
  }
})
