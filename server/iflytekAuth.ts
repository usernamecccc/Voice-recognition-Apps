import crypto from 'node:crypto'

const IFLYTEK_HOST = 'iat-api.xfyun.cn'
const IFLYTEK_PATH = '/v2/iat'

export type IflytekCredentials = {
  appId: string
  apiKey: string
  apiSecret: string
}

export function buildIflytekSignedUrl(credentials: IflytekCredentials): string {
  const date = new Date().toUTCString()
  const requestLine = `GET ${IFLYTEK_PATH} HTTP/1.1`
  const signatureOrigin = `host: ${IFLYTEK_HOST}\ndate: ${date}\n${requestLine}`
  const signature = crypto
    .createHmac('sha256', credentials.apiSecret)
    .update(signatureOrigin)
    .digest('base64')

  const authorizationOrigin = `api_key="${credentials.apiKey}", algorithm="hmac-sha256", headers="host date request-line", signature="${signature}"`
  const authorization = Buffer.from(authorizationOrigin).toString('base64')

  const params = new URLSearchParams({
    host: IFLYTEK_HOST,
    date,
    authorization,
  })

  return `wss://${IFLYTEK_HOST}${IFLYTEK_PATH}?${params.toString()}`
}
