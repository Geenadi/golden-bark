import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'

// In local dev, serve POST /api/chat from api/chat.js so `npm run dev` runs the chatbot
// without the Vercel CLI. In production, Vercel runs api/chat.js as a serverless function.
function localApi() {
  return {
    name: 'local-api',
    configureServer(server) {
      server.middlewares.use('/api/chat', async (req, res) => {
        if (req.method !== 'POST') {
          res.statusCode = 405
          return res.end('Method Not Allowed')
        }
        try {
          const { POST } = await server.ssrLoadModule('/api/chat.js')
          const chunks = []
          for await (const chunk of req) chunks.push(chunk)
          const request = new Request(`http://localhost${req.originalUrl}`, {
            method: 'POST',
            headers: { ...req.headers, 'x-forwarded-for': req.socket.remoteAddress ?? 'local' },
            body: Buffer.concat(chunks),
          })
          const response = await POST(request)
          res.statusCode = response.status
          response.headers.forEach((value, key) => res.setHeader(key, value))
          if (response.body) {
            for await (const chunk of response.body) res.write(chunk)
          }
          res.end()
        } catch (err) {
          server.config.logger.error(`[local-api] ${err.stack ?? err}`)
          res.statusCode = 500
          res.end(JSON.stringify({ error: 'Local API error — see the terminal.' }))
        }
      })
    },
  }
}

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  // Expose GEMINI_* from .env.local to the dev API (server side only, never to the browser bundle).
  const env = loadEnv(mode, process.cwd(), 'GEMINI_')
  Object.assign(process.env, env)

  return {
    plugins: [react(), localApi()],
    server: {
      port: 3000,
    },
  }
})
