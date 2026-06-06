import 'dotenv/config'
import express from 'express'
import { buildIflytekSignedUrl } from './iflytekAuth'

const app = express()
app.use(express.json())

const port = Number(process.env.PORT ?? 8787)

const appId = process.env.IFLYTEK_APP_ID?.trim() ?? ''
const apiKey = process.env.IFLYTEK_API_KEY?.trim() ?? ''
const apiSecret = process.env.IFLYTEK_API_SECRET?.trim() ?? ''

if (!appId || !apiKey || !apiSecret) {
  console.warn(
    '[iflytek] Missing env vars. Set IFLYTEK_APP_ID, IFLYTEK_API_KEY, IFLYTEK_API_SECRET.',
  )
}

app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    provider: 'iflytek',
    envReady: Boolean(appId && apiKey && apiSecret),
  })
})

app.get('/api/iflytek/auth', (_req, res) => {
  if (!appId || !apiKey || !apiSecret) {
    return res.status(500).json({
      ok: false,
      message: 'Server is missing iFlytek env configuration.',
    })
  }

  const wsUrl = buildIflytekSignedUrl({
    appId,
    apiKey,
    apiSecret,
  })

  return res.json({
    ok: true,
    appId,
    wsUrl,
  })
})

app.listen(port, () => {
  console.log(`[iflytek-server] listening on http://localhost:${port}`)
})
