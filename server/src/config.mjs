import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

// 宝塔/PM2 也可以直接注入环境变量，这里只补 .env 中缺省的项
const envFile = path.join(root, '.env')
if (existsSync(envFile)) {
  for (const line of readFileSync(envFile, 'utf8').split(/\r?\n/)) {
    if (line.trimStart().startsWith('#')) {
      continue
    }
    const match = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/.exec(line)
    if (!match) {
      continue
    }
    let value = match[2]
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1)
    }
    process.env[match[1]] ??= value
  }
}

const list = (value, fallback) =>
  (value ?? fallback)
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean)

const number = (value, fallback) => {
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : fallback
}

export const config = {
  root,
  host: process.env.HOST ?? '127.0.0.1',
  port: number(process.env.PORT, 8790),
  dataDir: path.resolve(root, process.env.DATA_DIR ?? 'data'),
  adminPassword: process.env.ADMIN_PASSWORD ?? '',
  inviteRequired: (process.env.INVITE_REQUIRED ?? 'true') !== 'false',
  countdownSeconds: Math.min(60, Math.max(5, number(process.env.COUNTDOWN_SECONDS, 10))),
  cookieSecure: (process.env.COOKIE_SECURE ?? 'true') !== 'false',
  publicOrigin: (process.env.PUBLIC_ORIGIN ?? 'https://activate.01cosmos.top').replace(/\/$/, ''),
  siteName: process.env.SITE_NAME ?? '零一宇宙',
  contact: process.env.CONTACT ?? '微信公众号：梅花青石',
  agreementVersion: process.env.AGREEMENT_VERSION ?? '2026-11-19',
  allowedOrigins: list(
    process.env.ALLOWED_ORIGINS,
    'https://localhost,http://localhost:8090,https://activate.01cosmos.top,http://localhost:8790'
  ),
  sessionTtlMs: 12 * 60 * 60 * 1000,
  trustProxy: number(process.env.TRUST_PROXY, 1),
  provisionalHours: Math.min(720, Math.max(0, number(process.env.PROVISIONAL_HOURS, 168))),
}

if (!config.adminPassword) {
  console.error('[license] 缺少 ADMIN_PASSWORD，请在 server/.env 中设置管理员密码后重启。')
  process.exit(1)
}
