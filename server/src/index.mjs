import { createHash, randomBytes } from 'node:crypto'
import { isIP } from 'node:net'
import os from 'node:os'
import path from 'node:path'
import express from 'express'
import { config } from './config.mjs'
import {
  activeCodeOf,
  canonicalDeviceKey,
  findDeviceId,
  loadStore,
  publicRelease,
  saveStore,
  store,
} from './store.mjs'
import {
  cleanVersion,
  clientIp,
  displayDeviceId,
  formatCode,
  formatInvite,
  generateCode,
  generateInvite,
  isProvisionalOrderCandidate,
  newNonce,
  nicknameMatches,
  normalizeCode,
  normalizeDeviceId,
  normalizeInvite,
  normalizeNickname,
  normalizeOrderId,
  parseCookies,
  safeEqual,
} from './util.mjs'

const app = express()
const publicDir = path.join(config.root, 'public')
const challenges = new Map()
const sessions = new Map()
const buckets = new Map()

// 又拍云 Token 防盗链签名（与 Blog 端一致：md5(secret & expire & uri) 的第 12-19 位 + expire）
// 从发布时填写的又拍云地址中取出路径，追加 10 分钟有效的 _upt，避免直链被长期盗链
// 同时带上 _upd 指定下载文件名，让又拍云返回规范的 Content-Disposition
function signReleaseUrl(rawUrl) {
  const secret = String(config.upyunTokenSecret ?? '').trim()
  if (!secret) {
    return rawUrl
  }
  try {
    const parsed = new URL(rawUrl)
    parsed.searchParams.delete('_upt')
    const uri = parsed.pathname
    const expire = Math.floor(Date.now() / 1000) + config.downloadTtlSeconds
    const digest = createHash('md5').update(`${secret}&${expire}&${uri}`, 'utf8').digest('hex')
    parsed.searchParams.set('_upt', `${digest.slice(12, 20)}${expire}`)
    const version = store.release.versionName || 'latest'
    parsed.searchParams.set('_upd', `DeepSeekapi-${version}.apk`)
    return parsed.toString()
  } catch {
    return rawUrl
  }
}
const ONLINE_WINDOW_MS = 25 * 60 * 60 * 1000

const dayFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Shanghai',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
})

const dayKey = (value = Date.now()) => {
  const date = value instanceof Date ? value : new Date(value)
  return Number.isNaN(date.getTime()) ? '' : dayFormatter.format(date)
}

const recentDayKeys = (count) =>
  Array.from({ length: count }, (_, index) =>
    dayKey(Date.now() - (count - 1 - index) * 24 * 60 * 60 * 1000)
  )

const platformOf = (req) => {
  const ua = String(req.headers['user-agent'] ?? '')
  if (/android/i.test(ua)) {
    return 'android'
  }
  if (/iphone|ipad|ipod/i.test(ua)) {
    return 'ios'
  }
  if (/windows|macintosh|linux|cros/i.test(ua)) {
    return 'web'
  }
  return 'other'
}

const metrics = {
  startedAt: Date.now(),
  total: 0,
  totalMs: 0,
  serverErrors: 0,
  clientErrors: 0,
  byRoute: new Map(),
  minutes: new Map(),
  ips: new Map(),
}

const routeOf = (req) => {
  if (req.path === '/api/challenge') return 'challenge'
  if (req.path === '/api/claim') return 'claim'
  if (req.path === '/api/verify') return 'verify'
  if (req.path === '/api/heartbeat') return 'heartbeat'
  if (req.path.startsWith('/admin/api')) return 'admin'
  if (req.path.startsWith('/api')) return 'api'
  return 'page'
}

app.use((req, res, next) => {
  const startedAt = process.hrtime.bigint()
  res.on('finish', () => {
    const durationMs = Number(process.hrtime.bigint() - startedAt) / 1e6
    const route = routeOf(req)
    const isServerError = res.statusCode >= 500
    const isRejected = res.statusCode >= 400
    metrics.total += 1
    metrics.totalMs += durationMs
    if (isServerError) {
      metrics.serverErrors += 1
    }
    if (isRejected) {
      metrics.clientErrors += 1
    }
    const routeEntry = metrics.byRoute.get(route) ?? { count: 0, rejected: 0, totalMs: 0 }
    routeEntry.count += 1
    routeEntry.totalMs += durationMs
    if (isRejected) {
      routeEntry.rejected += 1
    }
    metrics.byRoute.set(route, routeEntry)
    const minute = Math.floor(Date.now() / 60_000)
    const minuteEntry = metrics.minutes.get(minute) ?? { count: 0, errors: 0 }
    minuteEntry.count += 1
    if (isServerError) {
      minuteEntry.errors += 1
    }
    metrics.minutes.set(minute, minuteEntry)
    if (metrics.minutes.size > 240) {
      const cutoff = minute - 180
      for (const key of metrics.minutes.keys()) {
        if (key < cutoff) {
          metrics.minutes.delete(key)
        }
      }
    }
    if (route !== 'page' && req.method !== 'OPTIONS') {
      const ip = clientIp(req)
      if (ip) {
        const ipEntry = metrics.ips.get(ip) ?? { count: 0, lastAt: 0 }
        ipEntry.count += 1
        ipEntry.lastAt = Date.now()
        metrics.ips.set(ip, ipEntry)
      }
    }
  })
  next()
})

const securityEvents = []
const recordSecurity = (req, type, detail = '') => {
  securityEvents.push({
    at: Date.now(),
    ip: clientIp(req),
    type,
    detail: String(detail).slice(0, 160),
  })
  if (securityEvents.length > 800) {
    securityEvents.splice(0, securityEvents.length - 800)
  }
}

const audit = (req, action, detail) => {
  store.audit.unshift({
    at: new Date().toISOString(),
    action,
    detail: String(detail).slice(0, 200),
    ip: clientIp(req),
  })
  store.audit = store.audit.slice(0, 300)
}

app.disable('x-powered-by')
app.set('trust proxy', config.trustProxy)
app.use(express.json({ limit: '64kb' }))

app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('Referrer-Policy', 'same-origin')
  res.setHeader('X-Frame-Options', 'DENY')
  // ECharts 依赖内联 style 属性，仅后台页面放开 style-src；脚本仍只允许同源
  const styleSrc = req.path === '/admin' ? "style-src 'self' 'unsafe-inline'" : "style-src 'self'"
  res.setHeader(
    'Content-Security-Policy',
    `default-src 'none'; script-src 'self'; ${styleSrc}; img-src 'self' data:; connect-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'`
  )
  next()
})

app.use('/api', (req, res, next) => {
  const origin = req.headers.origin
  if (origin && config.allowedOrigins.includes(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin)
    res.setHeader('Vary', 'Origin')
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS')
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type')
    res.setHeader('Access-Control-Max-Age', '86400')
  }
  if (req.method === 'OPTIONS') {
    res.status(204).end()
    return
  }
  next()
})

function rateLimit(name, limit, windowMs) {
  return (req, res, next) => {
    const key = `${name}:${clientIp(req)}`
    const now = Date.now()
    let bucket = buckets.get(key)
    if (!bucket || bucket.resetAt <= now) {
      bucket = { count: 0, resetAt: now + windowMs }
      buckets.set(key, bucket)
    }
    bucket.count += 1
    if (bucket.count > limit) {
      recordSecurity(req, 'rate_limited', name)
      res.status(429).json({ ok: false, code: 'rate_limited', message: '请求过于频繁，请稍后再试' })
      return
    }
    next()
  }
}

const fail = (res, status, code, message) =>
  res.status(status).json({ ok: false, code, message })

const normalizeIp = (value) => {
  const ip = String(value ?? '').trim().replace(/^::ffff:/i, '')
  return isIP(ip) ? ip : null
}

const isIpBlocked = (ip) => Boolean(ip && store.ipBlocks[ip])

const provisionalDeadline = () =>
  new Date(Date.now() + config.provisionalHours * 60 * 60 * 1000).toISOString()

function blockDevice(device, reason) {
  if (!device) {
    return
  }
  device.status = 'blocked'
  device.blockedAt = new Date().toISOString()
  device.blockReason = reason
}

function expireProvisional(record, device) {
  const now = new Date().toISOString()
  if (record.status === 'active') {
    record.status = 'expired'
    record.expiredAt = now
  }
  const order = record.order ? store.orders[record.order] : null
  if (order && order.status === 'provisional') {
    order.status = 'expired'
    order.expiredAt = now
  }
  if (device && device.status !== 'blocked') {
    blockDevice(device, 'provisional_expired')
  }
}

function expireStaleProvisionals() {
  const now = Date.now()
  let changed = false
  for (const entry of Object.values(store.codes)) {
    if (entry.status !== 'active' || !entry.verifyBy) {
      continue
    }
    if (Date.parse(entry.verifyBy) > now) {
      continue
    }
    const deviceKey = findDeviceId(entry.deviceId) ?? entry.deviceId
    expireProvisional(entry, store.devices[deviceKey])
    changed = true
  }
  for (const order of Object.values(store.orders)) {
    if (order.status !== 'provisional' || !order.verifyBy) {
      continue
    }
    if (Date.parse(order.verifyBy) > now) {
      continue
    }
    const bound = order.code ? store.codes[order.code] : null
    if (!bound || bound.status !== 'active') {
      order.status = 'expired'
      order.expiredAt = new Date().toISOString()
      changed = true
    }
  }
  return changed
}

function checkLicense(deviceId, code, req) {
  if (isIpBlocked(clientIp(req))) {
    recordSecurity(req, 'ip_blocked_hit', 'verify')
    return {
      error: [403, 'revoked', '当前网络环境已被停用，应用无法继续使用。请更换网络或联系作者。'],
    }
  }
  const record = store.codes[code]
  if (!record) {
    return { error: [404, 'invalid', '激活码无效，请检查后重试'] }
  }
  if (canonicalDeviceKey(record.deviceId) !== canonicalDeviceKey(deviceId)) {
    return { error: [403, 'device_mismatch', '激活码与当前设备不匹配'] }
  }
  const deviceKey = findDeviceId(record.deviceId) ?? record.deviceId
  const device = store.devices[deviceKey]
  if (record.status === 'active' && record.verifyBy && Date.parse(record.verifyBy) <= Date.now()) {
    expireProvisional(record, device)
    saveStore()
    return {
      error: [
        403,
        'revoked',
        '订单审核未通过，授权已停用。请联系作者并提供订单编号。',
      ],
    }
  }
  if (device?.blockReason === 'order_rejected') {
    return {
      error: [
        403,
        'revoked',
        '订单审核未通过，授权已停用。如已购买请联系作者。',
      ],
    }
  }
  if (record.status !== 'active' || device?.status === 'blocked') {
    return { error: [403, 'revoked', '该设备的授权已被停用，应用无法继续使用'] }
  }
  return { record, device }
}

function touchLicense(record, device, req, version, activate = false) {
  const now = new Date().toISOString()
  const ip = clientIp(req)
  const platform = platformOf(req)
  if (activate && !record.activatedAt) {
    record.activatedAt = now
  }
  record.lastVerifiedAt = now
  record.lastSeenAt = now
  record.lastIp = ip
  record.platform = platform
  if (version) {
    record.lastVersion = version
  }
  if (device) {
    device.lastSeenAt = now
    device.lastIp = ip
    device.platform = platform
    if (version) {
      device.lastVersion = version
    }
  }
}

function issueCode({
  deviceId,
  credential,
  nickname = null,
  requireCredential,
  allowProvisional = true,
  source,
  platform,
}) {
  const claimNickname = normalizeNickname(nickname)
  const existingDeviceId = findDeviceId(deviceId)
  const deviceKey = existingDeviceId ?? deviceId
  const device = existingDeviceId ? store.devices[existingDeviceId] : null
  if (device?.status === 'blocked') {
    return {
      error: {
        status: 403,
        code: 'device_blocked',
        message: '该设备已被停用，无法领取激活码。如有疑问请联系作者。',
      },
    }
  }
  const existing = activeCodeOf(deviceKey)
  if (existing?.verifyBy && Date.parse(existing.verifyBy) <= Date.now()) {
    expireProvisional(existing, device)
    saveStore()
    return {
      error: {
        status: 403,
        code: 'verification_expired',
        message: '订单审核未通过，授权已停用。请联系作者并提供订单编号。',
      },
    }
  }
  if (existing) {
    const boundOrder = existing.order ? store.orders[existing.order] : null
    return {
      code: existing.code,
      existing: true,
      activatedAt: existing.activatedAt,
      deviceId: deviceKey,
      provisional: Boolean(existing.verifyBy),
      verifyBy: existing.verifyBy ?? null,
      nicknameVerified: boundOrder?.nicknameVerified ?? null,
    }
  }
  let grant = null
  let provisional = null
  if (requireCredential) {
    const raw = String(credential ?? '').trim()
    if (!raw) {
      return {
        error: {
          status: 400,
          code: 'credential_required',
          message: '请输入购买凭证：小红书订单编号、卡密或邀请口令',
        },
      }
    }
    const inviteCompact = normalizeInvite(raw)
    const orderKey = normalizeOrderId(raw)
    if (inviteCompact && store.invites[inviteCompact]) {
      grant = { type: 'invite', key: inviteCompact }
    } else if (orderKey && store.orders[orderKey]) {
      grant = { type: 'order', key: orderKey }
    } else if (orderKey && isProvisionalOrderCandidate(orderKey)) {
      if (!allowProvisional) {
        return {
          error: {
            status: 404,
            code: 'order_not_found',
            message: `该订单号尚未同步。请打开 ${config.publicOrigin}/activate 填写订单号和下单账号昵称，可立即获得临时授权。`,
          },
        }
      }
      if (config.provisionalHours <= 0) {
        return {
          error: {
            status: 404,
            code: 'order_not_found',
            message: '未找到该订单号。作者尚未同步该订单，请联系作者核验后再试。',
          },
        }
      }
      if (!claimNickname) {
        return {
          error: {
            status: 400,
            code: 'nickname_required',
            message: '请填写下单账号昵称。订单号和昵称会一起用于核验，昵称可在平台「我的订单」中查看。',
          },
        }
      }
      provisional = {
        key: orderKey,
        display: raw.slice(0, 64),
        nickname: claimNickname,
      }
    } else if (orderKey && inviteCompact) {
      return {
        error: {
          status: 404,
          code: 'credential_not_found',
          message: '卡密或订单号无效，请确认是否复制完整；如果刚购买，请联系作者。',
        },
      }
    } else if (orderKey) {
      return {
        error: {
          status: 404,
          code: 'order_not_found',
          message: '未找到该订单号。请确认订单编号是否正确；刚下单的话，请等作者同步订单后再试。',
        },
      }
    } else if (inviteCompact) {
      return {
        error: {
          status: 403,
          code: 'credential_invalid',
          message: '卡密或邀请口令无效、已使用或已停用',
        },
      }
    } else {
      return {
        error: {
          status: 400,
          code: 'credential_format',
          message: '购买凭证格式不正确，请粘贴小红书订单编号、卡密或邀请口令',
        },
      }
    }
    if (grant?.type === 'invite') {
      const invite = store.invites[grant.key]
      if (invite.status === 'used' || invite.uses >= invite.maxUses) {
        return {
          error: { status: 403, code: 'invite_exhausted', message: '该卡密或邀请口令已被用完' },
        }
      }
      if (invite.status !== 'active') {
        return {
          error: { status: 403, code: 'invite_invalid', message: '卡密或邀请口令无效、已停用' },
        }
      }
    } else if (grant?.type === 'order') {
      const order = store.orders[grant.key]
      if (order.status === 'revoked') {
        return {
          error: { status: 403, code: 'order_revoked', message: '该订单已被停用，请联系作者。' },
        }
      }
      if (order.status === 'rejected') {
        return {
          error: {
            status: 403,
            code: 'order_rejected',
            message: '该订单未通过核验，授权已停用。如已付款请联系作者并提供订单编号。',
          },
        }
      }
      if (order.status === 'expired') {
        return {
          error: {
            status: 403,
            code: 'order_expired',
            message: '该订单的临时授权已过期，请联系作者核验订单号。',
          },
        }
      }
      if (order.status === 'provisional' || order.status === 'used') {
        const boundToDevice =
          canonicalDeviceKey(order.deviceId) === canonicalDeviceKey(deviceKey)
        const boundCode = order.code ? store.codes[order.code] : null
        if (boundToDevice && boundCode) {
          return {
            error: {
              status: 403,
              code: boundCode.status === 'expired' ? 'order_expired' : 'order_code_revoked',
              message:
                boundCode.status === 'expired'
                  ? '该订单的临时授权已过期，请联系作者核验订单号。'
                  : '该订单已用于当前设备，但激活码已被停用，请联系作者处理。',
            },
          }
        }
        return {
          error: {
            status: 403,
            code: 'order_used',
            message: '该订单已激活其他设备。每个订单只能绑定一台设备，更换设备请联系作者。',
          },
        }
      }
      if (order.status === 'unused') {
        const requiredNickname = normalizeNickname(order.nickname)
        if (requiredNickname && !claimNickname) {
          return {
            error: {
              status: 400,
              code: 'nickname_required',
              message: '该订单需要填写下单账号昵称用于核验，请补充后重试。',
            },
          }
        } else if (requiredNickname && !nicknameMatches(requiredNickname, claimNickname)) {
          return {
            error: {
              status: 403,
              code: 'nickname_mismatch',
              message: '订单号与下单账号昵称不匹配，请核对后重试。昵称可在平台「我的订单」中查看。',
            },
          }
        }
      } else {
        return {
          error: {
            status: 403,
            code: 'order_unavailable',
            message: '该订单当前不可领取，请联系作者。',
          },
        }
      }
    }
  }
  const now = new Date().toISOString()
  const verifyBy = provisional ? provisionalDeadline() : null
  if (!existingDeviceId) {
    store.devices[deviceKey] = {
      deviceId: deviceKey,
      status: 'active',
      platform: platform ?? null,
      createdAt: now,
      blockedAt: null,
      blockReason: null,
      lastSeenAt: null,
      lastIp: null,
      lastVersion: null,
    }
  } else if (device && platform) {
    device.platform = platform
  }
  if (provisional) {
    const record = store.orders[provisional.key]
    if (record) {
      record.status = 'provisional'
      record.claimedAt = now
      record.claimedNickname = provisional.nickname
      record.nicknameMismatch = false
      record.nicknameVerified = null
      record.verifyBy = verifyBy
      record.expiredAt = null
      record.usedAt = null
      record.rejectedAt = null
      record.revokedAt = null
      record.deviceId = deviceKey
      record.code = null
      record.source = source
    } else {
      store.orders[provisional.key] = {
        orderId: provisional.display,
        status: 'provisional',
        note: '',
        nickname: provisional.nickname,
        importedNickname: null,
        claimedNickname: provisional.nickname,
        nicknameMismatch: false,
        nicknameVerified: null,
        createdAt: now,
        importedAt: null,
        claimedAt: now,
        verifyBy,
        expiredAt: null,
        usedAt: null,
        deviceId: deviceKey,
        code: null,
        source,
      }
    }
  }
  const compact = generateCode()
  store.codes[compact] = {
    code: compact,
    deviceId: deviceKey,
    status: 'active',
    createdAt: now,
    activatedAt: null,
    lastVerifiedAt: null,
    lastSeenAt: null,
    lastIp: null,
    lastVersion: null,
    invite: grant?.type === 'invite' ? grant.key : null,
    order: provisional ? provisional.key : grant?.type === 'order' ? grant.key : null,
    verifyBy,
    expiredAt: null,
    source,
    revokedAt: null,
  }
  if (grant?.type === 'invite') {
    const invite = store.invites[grant.key]
    invite.uses += 1
    invite.usedBy.push({ deviceId: deviceKey, at: now, source })
    if (invite.uses >= invite.maxUses) {
      invite.status = 'used'
    }
  }
  if (grant?.type === 'order' && !provisional) {
    const order = store.orders[grant.key]
    order.status = 'used'
    order.usedAt = now
    order.claimedAt = order.claimedAt ?? now
    order.claimedNickname = claimNickname ?? order.claimedNickname ?? null
    order.nicknameVerified = order.nickname ? true : null
    order.deviceId = deviceKey
    order.code = compact
    order.source = source
  }
  if (provisional) {
    store.orders[provisional.key].code = compact
  }
  saveStore()
  return {
    code: compact,
    existing: false,
    createdAt: now,
    deviceId: deviceKey,
    credentialType: provisional ? 'order' : grant?.type ?? null,
    provisional: Boolean(provisional),
    verifyBy,
    nicknameVerified:
      !provisional && grant?.type === 'order' && store.orders[grant.key]?.nickname
        ? true
        : null,
  }
}

function revokeDevice(deviceId) {
  const now = new Date().toISOString()
  const device = store.devices[deviceId]
  if (device) {
    device.status = 'blocked'
    device.blockedAt = now
    device.blockReason = 'manual'
  }
  for (const entry of Object.values(store.codes)) {
    if (entry.deviceId === deviceId) {
      entry.status = 'revoked'
      entry.revokedAt = now
    }
  }
}

function restoreDevice(deviceId) {
  const device = store.devices[deviceId]
  if (device) {
    device.status = 'active'
    device.blockedAt = null
    device.blockReason = null
  }
  for (const entry of Object.values(store.codes)) {
    if (entry.deviceId === deviceId && entry.status === 'revoked') {
      entry.status = 'active'
      entry.revokedAt = null
    }
  }
}

function requireAdmin(req, res, next) {
  const token = parseCookies(req.headers.cookie).zu_admin
  const session = token ? sessions.get(token) : null
  if (!session || session.expiresAt <= Date.now()) {
    if (token) {
      sessions.delete(token)
    }
    fail(res, 401, 'unauthorized', '请先登录管理后台')
    return
  }
  req.adminToken = token
  next()
}

app.get('/', (req, res) => res.redirect(302, '/activate'))
app.get('/activate', (req, res) => {
  res.setHeader('Cache-Control', 'no-store')
  res.sendFile(path.join(publicDir, 'activate.html'))
})
app.get('/admin', (req, res) => {
  res.setHeader('Cache-Control', 'no-store')
  res.sendFile(path.join(publicDir, 'admin.html'))
})
// 已废弃：旧的公开无鉴权直链，任何人都能下。改为下发到需要口令的下载页。
app.get('/download/latest.apk', (req, res) => {
  res.setHeader('Cache-Control', 'no-store')
  res.redirect(302, '/download')
})
// 下载页：需要输入下载口令（固定口令，可写死在自动发货模板里）
app.get('/download', (req, res) => {
  res.setHeader('Cache-Control', 'no-store')
  res.sendFile(path.join(publicDir, 'download.html'))
})
// 校验下载口令 + 每 IP 限额，通过后返回又拍云短时签名直链
app.post('/api/download', rateLimit('download', 10, 10 * 60 * 1000), (req, res) => {
  if (!config.downloadPassword) {
    res.status(503).json({ ok: false, code: 'download_disabled', message: '下载暂未开放' })
    return
  }
  if (!safeEqual(String(req.body?.password ?? ''), config.downloadPassword)) {
    recordSecurity(req, 'download_bad_password', '')
    res.status(401).json({ ok: false, code: 'bad_password', message: '下载口令不正确' })
    return
  }
  const url = String(store.release.downloadUrl ?? '').trim()
  if (!/^https?:\/\//i.test(url)) {
    res.status(404).json({ ok: false, code: 'no_release', message: '暂无可用版本' })
    return
  }
  const ip = clientIp(req) || 'unknown'
  const key = `dl:${ip}`
  const now = Date.now()
  let bucket = buckets.get(key)
  if (!bucket || bucket.resetAt <= now) {
    bucket = { count: 0, resetAt: now + config.downloadWindowMs }
    buckets.set(key, bucket)
  }
  if (bucket.count >= config.downloadMaxPerWindow) {
    recordSecurity(req, 'download_limited', '')
    const retryAt = Math.ceil(bucket.resetAt / 1000)
    res.setHeader('Retry-After', String(Math.max(1, Math.ceil((bucket.resetAt - now) / 1000))))
    res.status(429).json({
      ok: false,
      code: 'rate_limited',
      message: `下载过于频繁，请于 ${new Date(bucket.resetAt).toLocaleString('zh-CN', { hour12: false })} 后再试`,
      retryAt,
    })
    return
  }
  bucket.count += 1
  const signed = signReleaseUrl(url)
  res.setHeader('Cache-Control', 'no-store')
  res.json({
    ok: true,
    url: signed,
    versionName: store.release.versionName,
    notes: store.release.notes,
    publishedAt: store.release.publishedAt,
  })
})
app.use(
  express.static(publicDir, {
    index: false,
    extensions: ['html'],
    setHeaders: (res, filePath) => {
      if (filePath.endsWith('.html')) {
        res.setHeader('Cache-Control', 'no-store')
      }
    },
  })
)

app.get('/api/config', (req, res) => {
  // 配置含版本信息，禁止缓存，避免发布新版本后客户端读到旧 release
  res.setHeader('Cache-Control', 'no-store')
  res.json({
    ok: true,
    siteName: config.siteName,
    contact: config.contact,
    inviteRequired: config.inviteRequired,
    countdownSeconds: config.countdownSeconds,
    agreementVersion: config.agreementVersion,
    provisionalHours: config.provisionalHours,
    release: publicRelease(),
  })
})

app.post('/api/challenge', rateLimit('challenge', 30, 60 * 1000), (req, res) => {
  const deviceId = normalizeDeviceId(req.body?.deviceId)
  if (!deviceId) {
    fail(res, 400, 'invalid_device', '机器码格式不正确，请返回 App 重新打开授权网站')
    return
  }
  for (const [key, value] of challenges) {
    if (value.deviceId === deviceId && !value.used) {
      challenges.delete(key)
    }
  }
  const nonce = newNonce()
  const issuedAt = Date.now()
  challenges.set(nonce, { deviceId, issuedAt, used: false, ip: clientIp(req) })
  res.json({
    ok: true,
    nonce,
    issuedAt,
    countdownSeconds: config.countdownSeconds,
    agreementVersion: config.agreementVersion,
  })
})

app.post('/api/claim', rateLimit('claim', 20, 10 * 60 * 1000), (req, res) => {
  const deviceId = normalizeDeviceId(req.body?.deviceId)
  if (!deviceId) {
    fail(res, 400, 'invalid_device', '机器码格式不正确，请返回 App 重新打开授权网站')
    return
  }
  const nonce = String(req.body?.nonce ?? '')
  const challenge = challenges.get(nonce)
  if (!challenge || challenge.used || challenge.deviceId !== deviceId) {
    recordSecurity(req, 'claim_failed', 'challenge_invalid')
    fail(res, 400, 'challenge_invalid', '页面已过期，请刷新后重试')
    return
  }
  if (Date.now() - challenge.issuedAt < config.countdownSeconds * 1000) {
    fail(res, 429, 'too_early', '请完整阅读协议，倒计时结束后再提交')
    return
  }
  if (isIpBlocked(normalizeIp(clientIp(req)))) {
    recordSecurity(req, 'ip_blocked_hit', 'claim')
    fail(res, 403, 'ip_blocked', '当前网络环境已被停用，无法领取授权。请联系作者。')
    return
  }
  challenge.used = true

  const credential = String(req.body?.credential ?? req.body?.inviteCode ?? '').trim()
  const nickname = String(req.body?.nickname ?? '').trim()
  const result = issueCode({
    deviceId,
    credential,
    nickname,
    requireCredential: config.inviteRequired,
    source: 'web',
    platform: platformOf(req),
  })
  if (result.error) {
    recordSecurity(req, 'claim_failed', result.error.code)
    fail(res, result.error.status, result.error.code, result.error.message)
    return
  }
  if (result.existing) {
    res.json({
      ok: true,
      code: formatCode(result.code),
      existing: true,
      activatedAt: result.activatedAt,
      provisional: Boolean(result.provisional),
      verifyBy: result.verifyBy ?? null,
      nicknameVerified: result.nicknameVerified ?? null,
    })
    return
  }
  res.json({
    ok: true,
    code: formatCode(result.code),
    existing: false,
    createdAt: result.createdAt,
    credentialType: result.credentialType,
    provisional: Boolean(result.provisional),
    verifyBy: result.verifyBy ?? null,
    nicknameVerified: result.nicknameVerified ?? null,
  })
})

app.post('/api/verify', rateLimit('verify', 60, 60 * 1000), (req, res) => {
  const deviceId = normalizeDeviceId(req.body?.deviceId)
  const code = normalizeCode(req.body?.code)
  const version = cleanVersion(req.body?.versionName)
  if (!deviceId || !code) {
    fail(res, 400, 'invalid_request', '参数不完整')
    return
  }
  const result = checkLicense(deviceId, code, req)
  if (result.error) {
    const [status, errorCode, message] = result.error
    recordSecurity(req, 'verify_failed', errorCode)
    fail(res, status, errorCode, message)
    return
  }
  touchLicense(result.record, result.device, req, version, true)
  saveStore()
  res.json({
    ok: true,
    code: formatCode(result.record.code),
    deviceId,
    activatedAt: result.record.activatedAt,
    release: publicRelease(),
  })
})

app.post('/api/heartbeat', rateLimit('heartbeat', 20, 60 * 1000), (req, res) => {
  const deviceId = normalizeDeviceId(req.body?.deviceId)
  const code = normalizeCode(req.body?.code)
  const version = cleanVersion(req.body?.versionName)
  if (!deviceId || !code) {
    fail(res, 400, 'invalid_request', '参数不完整')
    return
  }
  const result = checkLicense(deviceId, code, req)
  if (result.error) {
    const [status, errorCode, message] = result.error
    recordSecurity(req, 'verify_failed', errorCode)
    fail(res, status, errorCode, message)
    return
  }
  touchLicense(result.record, result.device, req, version)
  saveStore()
  res.json({ ok: true, serverTime: new Date().toISOString(), release: publicRelease() })
})

app.get('/api/release', (req, res) => {
  // 版本信息必须实时：禁止缓存，否则发布新版本/回滚后客户端会读到旧的 ETag 缓存
  res.setHeader('Cache-Control', 'no-store')
  res.json({ ok: true, release: publicRelease() })
})

app.post('/admin/api/login', rateLimit('login', 8, 15 * 60 * 1000), (req, res) => {
  if (!safeEqual(req.body?.password ?? '', config.adminPassword)) {
    recordSecurity(req, 'login_failed', 'bad_password')
    fail(res, 401, 'bad_password', '密码不正确')
    return
  }
  const token = randomBytes(32).toString('hex')
  sessions.set(token, { expiresAt: Date.now() + config.sessionTtlMs })
  res.cookie('zu_admin', token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: config.cookieSecure,
    maxAge: config.sessionTtlMs,
    path: '/',
  })
  audit(req, 'login', '登录管理后台')
  saveStore()
  res.json({ ok: true })
})

app.post('/admin/api/logout', requireAdmin, (req, res) => {
  sessions.delete(req.adminToken)
  audit(req, 'logout', '退出登录')
  saveStore()
  res.clearCookie('zu_admin', { path: '/' })
  res.json({ ok: true })
})

app.get('/admin/api/me', requireAdmin, (req, res) => {
  res.json({ ok: true })
})

const routeLabels = {
  challenge: '获取挑战',
  claim: '领取授权',
  verify: '激活校验',
  heartbeat: '授权心跳',
  admin: '管理接口',
  api: '其他接口',
  page: '页面访问',
}

function systemSnapshot() {
  const minute = Math.floor(Date.now() / 60_000)
  const byRoute = [...metrics.byRoute.entries()]
    .map(([route, entry]) => ({
      route,
      label: routeLabels[route] ?? route,
      count: entry.count,
      rejected: entry.rejected,
      avgMs: Math.round((entry.totalMs / Math.max(1, entry.count)) * 10) / 10,
    }))
    .sort((a, b) => b.count - a.count)
  const topIps = [...metrics.ips.entries()]
    .sort((a, b) => b[1].count - a[1].count)
    .slice(0, 5)
    .map(([ip, entry]) => ({ ip, count: entry.count }))
  const memory = process.memoryUsage()
  let recentRequests = 0
  let recentServerErrors = 0
  const sinceMinute = Math.floor((Date.now() - 15 * 60 * 1000) / 60_000)
  for (const [minute, bucket] of metrics.minutes) {
    if (minute >= sinceMinute) {
      recentRequests += bucket.count
      recentServerErrors += bucket.errors
    }
  }
  return {
    startedAt: new Date(metrics.startedAt).toISOString(),
    uptimeSeconds: Math.round((Date.now() - metrics.startedAt) / 1000),
    totalRequests: metrics.total,
    serverErrors: metrics.serverErrors,
    clientErrors: metrics.clientErrors,
    recentRequests,
    recentServerErrors,
    avgMs: Math.round((metrics.totalMs / Math.max(1, metrics.total)) * 10) / 10,
    currentMinuteRequests: metrics.minutes.get(minute)?.count ?? 0,
    memoryMb: Math.round(memory.rss / 1_048_576),
    heapMb: Math.round(memory.heapUsed / 1_048_576),
    load1: Math.round(os.loadavg()[0] * 100) / 100,
    cpuCount: os.cpus().length,
    node: process.version,
    byRoute,
    topIps,
    onlineWindowHours: ONLINE_WINDOW_MS / 3_600_000,
  }
}

function buildAlerts(now, pendingOrders) {
  const alerts = []
  const groups = new Map()
  for (const event of securityEvents) {
    if (event.at < now - 30 * 60 * 1000) {
      continue
    }
    const key = `${event.type}|${event.ip}`
    const item = groups.get(key) ?? { type: event.type, ip: event.ip, count: 0 }
    item.count += 1
    groups.set(key, item)
  }
  for (const item of groups.values()) {
    if (item.type === 'claim_failed' && item.count >= 8) {
      alerts.push({
        level: 'warn',
        title: `IP ${item.ip} 领取失败 ${item.count} 次`,
        detail: '近 30 分钟频繁提交无效凭证，可能存在批量试错。',
        target: 'orders',
      })
    } else if (item.type === 'ip_blocked_hit') {
      alerts.push({
        level: 'danger',
        title: `黑名单 IP ${item.ip} 仍在访问`,
        detail: `近 30 分钟被拦截 ${item.count} 次，相关设备会在下次心跳时被停用。`,
        target: 'security',
      })
    } else if (item.type === 'login_failed' && item.count >= 3) {
      alerts.push({
        level: 'danger',
        title: '管理后台密码多次错误',
        detail: `IP ${item.ip} 近 30 分钟失败 ${item.count} 次，如非本人操作请尽快更换密码。`,
        target: 'security',
      })
    } else if (item.type === 'rate_limited' && item.count >= 3) {
      alerts.push({
        level: 'warn',
        title: `IP ${item.ip} 触发接口限流`,
        detail: `近 30 分钟被限流 ${item.count} 次，可能是脚本或异常客户端。`,
        target: 'security',
      })
    } else if (item.type === 'verify_failed' && item.count >= 20) {
      alerts.push({
        level: 'info',
        title: `IP ${item.ip} 校验失败 ${item.count} 次`,
        detail: '失效授权仍在反复请求，请检查对应设备或网络。',
        target: 'codes',
      })
    }
  }
  const orders = Object.values(store.orders)
  const expiring = orders.filter(
    (entry) =>
      entry.status === 'provisional' &&
      entry.verifyBy &&
      Date.parse(entry.verifyBy) > now &&
      Date.parse(entry.verifyBy) <= now + 24 * 60 * 60 * 1000
  ).length
  if (pendingOrders > 0) {
    alerts.push({
      level: 'warn',
      title: `${pendingOrders} 个订单待审核`,
      detail: '临时授权通过审核后才会转为正式授权。',
      target: 'orders',
    })
  }
  if (expiring > 0) {
    alerts.push({
      level: 'info',
      title: `${expiring} 个临时授权 24 小时内到期`,
      detail: '建议在到期前完成订单核验或驳回。',
      target: 'orders',
    })
  }
  let requestCount = 0
  let errorCount = 0
  const sinceMinute = Math.floor((now - 15 * 60 * 1000) / 60_000)
  for (const [minute, bucket] of metrics.minutes) {
    if (minute >= sinceMinute) {
      requestCount += bucket.count
      errorCount += bucket.errors
    }
  }
  if (requestCount >= 30 && errorCount / requestCount > 0.2) {
    alerts.push({
      level: 'danger',
      title: '接口服务端错误率偏高',
      detail: `近 15 分钟 ${requestCount} 次请求中 ${errorCount} 次 5xx，请检查服务日志。`,
      target: 'security',
    })
  }
  const rank = { danger: 0, warn: 1, info: 2 }
  return alerts
    .sort((a, b) => (rank[a.level] ?? 9) - (rank[b.level] ?? 9))
    .slice(0, 6)
}

app.get('/admin/api/overview', requireAdmin, (req, res) => {
  if (expireStaleProvisionals()) {
    saveStore()
  }
  const now = Date.now()
  const today = dayKey(now)
  const yesterday = dayKey(now - 24 * 60 * 60 * 1000)
  const codes = Object.values(store.codes)
  const devices = Object.values(store.devices)
  const invites = Object.values(store.invites)
  const orders = Object.values(store.orders)
  const countOnDay = (items, field, key) =>
    items.filter((entry) => entry[field] && dayKey(entry[field]) === key).length

  const todayActivations = countOnDay(codes, 'activatedAt', today)
  const yesterdayActivations = countOnDay(codes, 'activatedAt', yesterday)
  const todayNewDevices = countOnDay(devices, 'createdAt', today)
  const yesterdayNewDevices = countOnDay(devices, 'createdAt', yesterday)
  const activeDevicesToday = countOnDay(devices, 'lastSeenAt', today)
  const onlineDevices = devices.filter((entry) => {
    if (entry.status === 'blocked' || !entry.lastSeenAt) {
      return false
    }
    const seenAt = Date.parse(entry.lastSeenAt)
    return Number.isFinite(seenAt) && now - seenAt <= ONLINE_WINDOW_MS
  }).length

  const pendingOrders = orders.filter(
    (entry) => entry.status === 'provisional' || entry.status === 'expired'
  ).length
  const expiringSoon = orders.filter(
    (entry) =>
      entry.status === 'provisional' &&
      entry.verifyBy &&
      Date.parse(entry.verifyBy) > now &&
      Date.parse(entry.verifyBy) <= now + 24 * 60 * 60 * 1000
  ).length

  const trendDays = recentDayKeys(7)
  const dayCounts = new Map(
    trendDays.map((day) => [day, { date: day, label: day.slice(5), activations: 0, devices: 0 }])
  )
  for (const entry of codes) {
    const bucket = entry.activatedAt ? dayCounts.get(dayKey(entry.activatedAt)) : null
    if (bucket) {
      bucket.activations += 1
    }
  }
  for (const entry of devices) {
    const bucket = entry.createdAt ? dayCounts.get(dayKey(entry.createdAt)) : null
    if (bucket) {
      bucket.devices += 1
    }
  }

  const platform = { android: 0, ios: 0, web: 0, other: 0, unknown: 0 }
  for (const entry of devices) {
    const key = ['android', 'ios', 'web', 'other'].includes(entry.platform)
      ? entry.platform
      : 'unknown'
    platform[key] += 1
  }

  const recentActivations = codes
    .filter((entry) => entry.activatedAt)
    .sort((a, b) => String(b.activatedAt).localeCompare(String(a.activatedAt)))
    .slice(0, 8)
    .map((entry) => {
      const device = store.devices[entry.deviceId] ?? null
      const order = entry.order ? store.orders[entry.order] ?? null : null
      return {
        code: formatCode(entry.code),
        deviceDisplay: displayDeviceId(entry.deviceId),
        ip: entry.lastIp ?? device?.lastIp ?? null,
        activatedAt: entry.activatedAt,
        status: entry.status,
        provisional: Boolean(entry.verifyBy),
        verifyBy: entry.verifyBy ?? null,
        platform: entry.platform ?? device?.platform ?? null,
        source: entry.order ? 'order' : entry.invite ? 'invite' : entry.source === 'wechat' ? 'wechat' : 'web',
        orderId: order?.orderId ?? null,
        nickname: order?.claimedNickname ?? order?.nickname ?? null,
        lastVersion: entry.lastVersion ?? null,
      }
    })

  res.json({
    ok: true,
    counts: {
      codes: codes.length,
      activeCodes: codes.filter((entry) => entry.status === 'active').length,
      provisionalCodes: codes.filter((entry) => entry.status === 'active' && entry.verifyBy).length,
      revokedCodes: codes.filter((entry) => entry.status === 'revoked').length,
      expiredCodes: codes.filter((entry) => entry.status === 'expired').length,
      devices: devices.length,
      blockedDevices: devices.filter((entry) => entry.status === 'blocked').length,
      invites: invites.length,
      activeInvites: invites.filter((entry) => entry.status === 'active').length,
      orders: orders.length,
      unusedOrders: orders.filter((entry) => entry.status === 'unused').length,
      provisionalOrders: orders.filter((entry) => entry.status === 'provisional').length,
      expiredOrders: orders.filter((entry) => entry.status === 'expired').length,
      rejectedOrders: orders.filter((entry) => entry.status === 'rejected').length,
      pendingOrders,
      noNicknameOrders: orders.filter(
        (entry) => entry.status === 'provisional' && !entry.claimedNickname
      ).length,
      usedOrders: orders.filter((entry) => entry.status === 'used').length,
      blockedIps: Object.keys(store.ipBlocks).length,
      todayActivations,
      yesterdayActivations,
      todayNewDevices,
      yesterdayNewDevices,
      activeDevicesToday,
      onlineDevices,
      expiringSoon,
    },
    provisionalHours: config.provisionalHours,
    release: publicRelease(),
    releaseHistory: store.releases.slice(0, 10),
    trend: [...dayCounts.values()],
    platform,
    recentActivations,
    audit: store.audit.slice(0, 5),
    alerts: buildAlerts(now, pendingOrders),
    system: systemSnapshot(),
    serverTime: new Date().toISOString(),
  })
})

app.get('/admin/api/codes', requireAdmin, (req, res) => {
  const query = String(req.query.query ?? '').trim().toUpperCase()
  const status = String(req.query.status ?? '').trim()
  const list = Object.values(store.codes)
    .filter((entry) => {
      if (status && entry.status !== status) {
        return false
      }
      if (!query) {
        return true
      }
      return (
        entry.code.includes(query.replace(/[^A-Z0-9]/g, '')) ||
        entry.deviceId.toUpperCase().includes(query)
      )
    })
    .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))
    .map((entry) => ({
      ...entry,
      code: formatCode(entry.code),
      deviceDisplay: displayDeviceId(entry.deviceId),
      deviceStatus: store.devices[entry.deviceId]?.status ?? 'unknown',
      deviceBlockReason: store.devices[entry.deviceId]?.blockReason ?? null,
      inviteDisplay: entry.invite ? formatInvite(entry.invite) : null,
      credentialType: entry.order ? 'order' : entry.invite ? 'invite' : null,
      orderId: entry.order ? store.orders[entry.order]?.orderId ?? entry.order : null,
      nickname: entry.order
        ? store.orders[entry.order]?.claimedNickname ??
          store.orders[entry.order]?.nickname ??
          null
        : null,
      verifyBy: entry.verifyBy ?? null,
      source: entry.source === 'wechat' ? 'wechat' : 'web',
      openId: entry.openId ?? null,
    }))
  res.json({ ok: true, codes: list })
})

app.post('/admin/api/codes/:code/revoke', requireAdmin, (req, res) => {
  const compact = normalizeCode(req.params.code)
  const record = compact ? store.codes[compact] : null
  if (!record) {
    fail(res, 404, 'not_found', '激活码不存在')
    return
  }
  revokeDevice(record.deviceId)
  audit(req, 'code.revoke', `停用了激活码 ${formatCode(record.code)}`)
  saveStore()
  res.json({ ok: true })
})

app.post('/admin/api/codes/:code/restore', requireAdmin, (req, res) => {
  const compact = normalizeCode(req.params.code)
  const record = compact ? store.codes[compact] : null
  if (!record) {
    fail(res, 404, 'not_found', '激活码不存在')
    return
  }
  if (record.status === 'expired') {
    fail(
      res,
      409,
      'verification_expired',
      '该临时授权已过期，请到「激活审核」中通过对应订单，或让用户换用有效凭证重新领取'
    )
    return
  }
  restoreDevice(record.deviceId)
  audit(req, 'code.restore', `恢复了激活码 ${formatCode(record.code)}`)
  saveStore()
  res.json({ ok: true })
})

app.post('/admin/api/devices/:deviceId/revoke', requireAdmin, (req, res) => {
  const deviceId = normalizeDeviceId(req.params.deviceId)
  if (!deviceId || !store.devices[deviceId]) {
    fail(res, 404, 'not_found', '设备不存在')
    return
  }
  revokeDevice(deviceId)
  audit(req, 'device.revoke', `拉黑了设备 ${displayDeviceId(deviceId)}`)
  saveStore()
  res.json({ ok: true })
})

app.post('/admin/api/devices/:deviceId/restore', requireAdmin, (req, res) => {
  const deviceId = normalizeDeviceId(req.params.deviceId)
  const device = deviceId ? store.devices[deviceId] : null
  if (!device) {
    fail(res, 404, 'not_found', '设备不存在')
    return
  }
  if (device.blockReason === 'provisional_expired' || device.blockReason === 'order_rejected') {
    fail(
      res,
      409,
      'verification_pending',
      '该设备因订单审核被停用，请到「激活审核」中通过对应订单，或重新处理该订单'
    )
    return
  }
  restoreDevice(deviceId)
  audit(req, 'device.restore', `恢复了设备 ${displayDeviceId(deviceId)}`)
  saveStore()
  res.json({ ok: true })
})

app.get('/admin/api/ip-blocks', requireAdmin, (req, res) => {
  const blocks = Object.values(store.ipBlocks).sort((a, b) =>
    String(b.createdAt).localeCompare(String(a.createdAt))
  )
  res.json({ ok: true, total: blocks.length, blocks })
})

app.post('/admin/api/ip-blocks', requireAdmin, (req, res) => {
  const ip = normalizeIp(req.body?.ip)
  if (!ip) {
    fail(res, 400, 'invalid_ip', 'IP 格式不正确，例如 203.0.113.10')
    return
  }
  if (store.ipBlocks[ip]) {
    res.json({ ok: true, existing: true })
    return
  }
  store.ipBlocks[ip] = {
    ip,
    note: String(req.body?.note ?? '').trim().slice(0, 200),
    createdAt: new Date().toISOString(),
  }
  audit(req, 'ip.block', `封禁了 IP ${ip}${store.ipBlocks[ip].note ? `（${store.ipBlocks[ip].note}）` : ''}`)
  saveStore()
  res.json({ ok: true, existing: false })
})

app.post('/admin/api/ip-blocks/remove', requireAdmin, (req, res) => {
  const ip = normalizeIp(req.body?.ip)
  if (!ip || !store.ipBlocks[ip]) {
    fail(res, 404, 'not_found', '该 IP 不在黑名单中')
    return
  }
  delete store.ipBlocks[ip]
  audit(req, 'ip.unblock', `解封了 IP ${ip}`)
  saveStore()
  res.json({ ok: true })
})

app.get('/admin/api/invites', requireAdmin, (req, res) => {
  const all = Object.values(store.invites).sort((a, b) =>
    String(b.createdAt).localeCompare(String(a.createdAt))
  )
  const invites = all
    .slice(0, 500)
    .map((entry) => ({ ...entry, invite: formatInvite(entry.invite) }))
  res.json({ ok: true, invites, total: all.length, shown: invites.length })
})

app.post('/admin/api/invites', requireAdmin, (req, res) => {
  const count = Math.min(500, Math.max(1, Number(req.body?.count ?? 1) || 1))
  const maxUses = Math.min(1000, Math.max(1, Number(req.body?.maxUses ?? 1) || 1))
  const note = String(req.body?.note ?? '').trim().slice(0, 200)
  const now = new Date().toISOString()
  const created = []
  for (let index = 0; index < count; index += 1) {
    let compact = generateInvite()
    while (store.invites[compact]) {
      compact = generateInvite()
    }
    store.invites[compact] = {
      invite: compact,
      status: 'active',
      maxUses,
      uses: 0,
      usedBy: [],
      createdAt: now,
      note,
    }
    created.push(formatInvite(compact))
  }
  audit(
    req,
    'invite.generate',
    `生成了 ${created.length} 个卡密${note ? `（${note}）` : ''}，每码可用 ${maxUses} 次`
  )
  saveStore()
  res.json({ ok: true, invites: created })
})

app.post('/admin/api/invites/export', requireAdmin, (req, res) => {
  const note = String(req.body?.note ?? '').trim().toLowerCase()
  const unused = Object.values(store.invites)
    .filter((entry) => entry.status === 'active' && entry.uses === 0)
    .filter((entry) => !note || String(entry.note ?? '').toLowerCase().includes(note))
    .sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)))
  const codes = unused.slice(0, 5000).map((entry) => formatInvite(entry.invite))
  res.setHeader('Cache-Control', 'no-store')
  res.json({
    ok: true,
    count: codes.length,
    codes,
    truncated: unused.length > codes.length,
  })
})

app.post('/admin/api/invites/revoke-unused', requireAdmin, (req, res) => {
  const note = String(req.body?.note ?? '').trim().toLowerCase()
  let revoked = 0
  for (const entry of Object.values(store.invites)) {
    if (entry.status !== 'active' || entry.uses !== 0) {
      continue
    }
    if (note && !String(entry.note ?? '').toLowerCase().includes(note)) {
      continue
    }
    entry.status = 'revoked'
    revoked += 1
  }
  if (revoked > 0) {
    audit(req, 'invite.revoke_unused', `停用了 ${revoked} 个未使用卡密${note ? `（${note}）` : ''}`)
    saveStore()
  }
  res.json({ ok: true, revoked })
})

app.post('/admin/api/invites/:invite/revoke', requireAdmin, (req, res) => {
  const compact = normalizeInvite(req.params.invite)
  const invite = compact ? store.invites[compact] : null
  if (!invite) {
    fail(res, 404, 'not_found', '卡密或邀请口令不存在')
    return
  }
  invite.status = 'revoked'
  audit(req, 'invite.revoke', `停用了卡密 ${formatInvite(invite.invite)}`)
  saveStore()
  res.json({ ok: true })
})

const ORDER_LABEL_RE = /^(?:订单号|订单编号|订单)\s*[:：]?\s*/i
const NICKNAME_LABEL_RE = /^(?:下单账号昵称|账号昵称|买家昵称|用户昵称|昵称|下单账号)\s*[:：]?\s*/i
const TIME_TAIL_RE =
  /\s*(?:\d{4}[-/.年]\d{1,2}[-/.月]\d{1,2}日?(?:\s+\d{1,2}:\d{2}(?::\d{2})?)?|\d{1,2}:\d{2}(?::\d{2})?)\s*$/

const looksLikeTimestamp = (value) =>
  /^\d{4}[-/.年]\d{1,2}[-/.月]\d{1,2}日?(?:\s+\d{1,2}:\d{2}(?::\d{2})?)?$/.test(
    value.trim()
  ) || /^\d{1,2}:\d{2}(?::\d{2})?$/.test(value.trim())

function parseOrderImport(text) {
  const lines = String(text ?? '')
    .slice(0, 200000)
    .split(/\r?\n/)
  const entries = []
  const seen = new Set()
  let invalid = 0

  const addOrder = (orderField, nicknameField = '') => {
    const cleaned = String(orderField ?? '')
      .trim()
      .replace(/^["']+|["']+$/g, '')
      .replace(ORDER_LABEL_RE, '')
      .trim()
    if (!cleaned) {
      return
    }
    const compact = normalizeOrderId(cleaned)
    if (!compact) {
      invalid += 1
      return
    }
    if (seen.has(compact)) {
      return
    }
    seen.add(compact)
    const nickname = normalizeNickname(
      String(nicknameField ?? '')
        .replace(/^["']+|["']+$/g, '')
        .replace(NICKNAME_LABEL_RE, '')
        .replace(TIME_TAIL_RE, '')
    )
    entries.push({
      key: compact,
      display: cleaned.slice(0, 64),
      nickname: nickname && !looksLikeTimestamp(nickname) ? nickname : null,
    })
  }

  for (const rawLine of lines) {
    let line = rawLine.replace(/^\uFEFF/, '').trim()
    if (!line) {
      continue
    }
    line = line.replace(ORDER_LABEL_RE, '').trim()
    if (!line) {
      continue
    }
    const tabFields = line
      .split(/\t+/)
      .map((field) => field.trim())
      .filter(Boolean)
    if (tabFields.length > 1) {
      addOrder(tabFields[0], tabFields[1])
      continue
    }
    const spaced = /^(\S+)\s+([\s\S]+)$/.exec(line)
    if (spaced) {
      addOrder(spaced[1], spaced[2])
      continue
    }
    const listFields = line
      .split(/[,，;；、|]+/)
      .map((field) => field.trim())
      .filter(Boolean)
    if (listFields.length > 1) {
      if (listFields.every((field) => Boolean(normalizeOrderId(field)))) {
        for (const field of listFields) {
          addOrder(field)
        }
      } else {
        addOrder(listFields[0], listFields[1] ?? '')
      }
      continue
    }
    addOrder(line)
  }
  return { entries, invalid }
}

app.get('/admin/api/orders', requireAdmin, (req, res) => {
  const rawQuery = String(req.query.query ?? '').trim()
  const query = rawQuery.toUpperCase().replace(/[^A-Z0-9]/g, '')
  const nicknameQuery = rawQuery.toLowerCase()
  const status = String(req.query.status ?? '').trim()
  const noNicknameOnly = req.query.noNickname === '1'
  const all = Object.values(store.orders)
  const rank = { provisional: 0, expired: 1, rejected: 2, unused: 3, used: 4, revoked: 5 }
  const list = all
    .filter((entry) => {
      if (status === 'pending') {
        if (!['provisional', 'expired'].includes(entry.status)) {
          return false
        }
      } else if (status && entry.status !== status) {
        return false
      }
      if (
        noNicknameOnly &&
        (entry.claimedNickname || !['provisional', 'expired'].includes(entry.status))
      ) {
        return false
      }
      if (!query) {
        return true
      }
      const nicknames = [entry.nickname, entry.claimedNickname, entry.importedNickname]
        .map((value) => String(value ?? '').toLowerCase())
        .filter(Boolean)
      const boundCode = entry.code ? store.codes[entry.code] : null
      const boundDevice = entry.deviceId ? store.devices[entry.deviceId] : null
      const lastIp = boundCode?.lastIp ?? boundDevice?.lastIp ?? ''
      return (
        canonicalDeviceKey(entry.orderId).includes(query) ||
        canonicalDeviceKey(entry.deviceId).includes(query) ||
        canonicalDeviceKey(entry.code).includes(query) ||
        String(entry.openId ?? '').toUpperCase().includes(rawQuery.toUpperCase()) ||
        String(lastIp).includes(rawQuery) ||
        nicknames.some((nickname) => nickname.includes(nicknameQuery))
      )
    })
    .sort((a, b) => {
      const diff = (rank[a.status] ?? 9) - (rank[b.status] ?? 9)
      if (diff !== 0) {
        return diff
      }
      if (a.status === 'provisional') {
        const left = Date.parse(a.verifyBy ?? '') || Number.MAX_SAFE_INTEGER
        const right = Date.parse(b.verifyBy ?? '') || Number.MAX_SAFE_INTEGER
        if (left !== right) {
          return left - right
        }
      }
      return String(b.createdAt).localeCompare(String(a.createdAt))
    })
  const limit = 2000
  res.json({
    ok: true,
    total: list.length,
    truncated: list.length > limit,
    stats: {
      total: all.length,
      unused: all.filter((entry) => entry.status === 'unused').length,
      provisional: all.filter((entry) => entry.status === 'provisional').length,
      expired: all.filter((entry) => entry.status === 'expired').length,
      rejected: all.filter((entry) => entry.status === 'rejected').length,
      used: all.filter((entry) => entry.status === 'used').length,
      revoked: all.filter((entry) => entry.status === 'revoked').length,
      pending: all.filter(
        (entry) => entry.status === 'provisional' || entry.status === 'expired'
      ).length,
      noNickname: all.filter(
        (entry) => entry.status === 'provisional' && !entry.claimedNickname
      ).length,
    },
    orders: list.slice(0, limit).map((entry) => {
      const boundCode = entry.code ? store.codes[entry.code] : null
      const boundDevice = entry.deviceId ? store.devices[entry.deviceId] : null
      const lastIp = boundCode?.lastIp ?? boundDevice?.lastIp ?? null
      return {
        ...entry,
        deviceDisplay: entry.deviceId ? displayDeviceId(entry.deviceId) : null,
        deviceStatus: entry.deviceId ? store.devices[entry.deviceId]?.status ?? 'unknown' : null,
        deviceBlockReason: entry.deviceId
          ? store.devices[entry.deviceId]?.blockReason ?? null
          : null,
        codeDisplay: entry.code ? formatCode(entry.code) : null,
        codeStatus: entry.code ? store.codes[entry.code]?.status ?? 'unknown' : null,
        nickname: entry.claimedNickname ?? entry.nickname ?? null,
        importedNickname:
          entry.importedNickname ?? (entry.status === 'unused' ? entry.nickname : null),
        claimedNickname: entry.claimedNickname ?? null,
        verifyBy: entry.verifyBy ?? null,
        activatedAt: boundCode?.activatedAt ?? null,
        lastSeenAt: boundCode?.lastSeenAt ?? boundDevice?.lastSeenAt ?? null,
        lastIp,
        ipBlocked: isIpBlocked(lastIp),
        needsReview: entry.status === 'provisional' && !entry.claimedNickname,
        pending: entry.status === 'provisional' || entry.status === 'expired',
      }
    }),
  })
})

function approveOrder(order, importedNickname = null, force = false) {
  const now = new Date().toISOString()
  const imported =
    normalizeNickname(importedNickname) ?? normalizeNickname(order.importedNickname)
  if (imported) {
    order.importedNickname = imported
  }
  const expected = imported ?? (order.claimedAt ? null : normalizeNickname(order.nickname))
  const claimed = normalizeNickname(order.claimedNickname)
  if (expected && claimed) {
    order.nicknameMismatch = !nicknameMatches(expected, claimed)
  }
  if (order.nicknameMismatch && !force) {
    return { approved: false, mismatch: true }
  }
  order.status = 'used'
  order.usedAt = order.claimedAt ?? now
  order.verifiedAt = now
  order.verifyBy = null
  order.expiredAt = null
  order.nicknameVerified = expected && claimed ? true : order.nicknameVerified ?? null
  if (order.code) {
    const code = store.codes[order.code]
    if (code) {
      code.status = 'active'
      code.verifyBy = null
      code.expiredAt = null
      code.revokedAt = null
    }
  }
  if (order.deviceId) {
    const device = store.devices[order.deviceId]
    if (
      device?.status === 'blocked' &&
      ['provisional_expired', 'order_rejected', 'order_revoked'].includes(device.blockReason)
    ) {
      device.status = 'active'
      device.blockedAt = null
      device.blockReason = null
    }
  }
  return { approved: true, mismatch: false }
}

function releaseOrder(order) {
  const baseNickname =
    order.importedNickname ?? (order.claimedNickname ? null : order.nickname ?? null)
  if (order.code) {
    const code = store.codes[order.code]
    if (code) {
      code.order = null
    }
  }
  const boundDevice = order.deviceId ? store.devices[order.deviceId] : null
  if (
    boundDevice?.status === 'blocked' &&
    ['provisional_expired', 'order_rejected', 'order_revoked'].includes(boundDevice.blockReason)
  ) {
    boundDevice.status = 'active'
    boundDevice.blockedAt = null
    boundDevice.blockReason = null
  }
  order.status = 'unused'
  order.nickname = baseNickname
  order.claimedNickname = null
  order.nicknameMismatch = false
  order.nicknameVerified = null
  order.claimedAt = null
  order.usedAt = null
  order.verifiedAt = null
  order.rejectedAt = null
  order.expiredAt = null
  order.verifyBy = null
  order.deviceId = null
  order.code = null
  order.openId = null
  order.source = null
}

app.post('/admin/api/orders/import', requireAdmin, (req, res) => {
  const { entries, invalid } = parseOrderImport(req.body?.text)
  if (entries.length === 0) {
    fail(
      res,
      400,
      'no_valid_orders',
      '没有识别到有效订单号，请按「订单编号 昵称」每行一单粘贴后重试'
    )
    return
  }
  if (entries.length > 5000) {
    fail(res, 400, 'too_many_orders', '单次最多导入 5000 个订单号')
    return
  }
  const note = String(req.body?.note ?? '').trim().slice(0, 200)
  const now = new Date().toISOString()
  let added = 0
  let existing = 0
  let promoted = 0
  let mismatched = 0
  let reviewRequired = 0
  let changed = expireStaleProvisionals()
  for (const { key, display, nickname } of entries) {
    const order = store.orders[key]
    if (!order) {
      store.orders[key] = {
        orderId: display,
        status: 'unused',
        note,
        nickname: nickname ?? null,
        importedNickname: nickname ?? null,
        claimedNickname: null,
        nicknameMismatch: false,
        nicknameVerified: null,
        createdAt: now,
        importedAt: now,
        claimedAt: null,
        verifyBy: null,
        expiredAt: null,
        usedAt: null,
        deviceId: null,
        code: null,
        openId: null,
        source: null,
      }
      added += 1
      changed = true
      continue
    }
    if (!order.importedAt) {
      order.importedAt = now
      changed = true
    }
    if (nickname) {
      order.importedNickname = nickname
      if (!order.claimedNickname) {
        order.nickname = nickname
      }
      changed = true
    }
    if (order.status === 'provisional' || order.status === 'expired') {
      if (!order.claimedNickname) {
        // 没填昵称的领取无法自动比对，必须由作者在审核页人工确认
        reviewRequired += 1
        continue
      }
      const result = approveOrder(order, nickname)
      if (result.approved) {
        promoted += 1
        changed = true
      } else {
        mismatched += 1
        changed = true
      }
      continue
    }
    existing += 1
  }
  if (changed) {
    audit(
      req,
      'order.import',
      `导入了 ${added} 个订单${note ? `（${note}）` : ''}，自动核验 ${promoted} 个，待人工审核 ${reviewRequired + mismatched} 个`
    )
    saveStore()
  }
  res.json({
    ok: true,
    added,
    existing,
    promoted,
    mismatched,
    reviewRequired,
    invalid,
    total: Object.keys(store.orders).length,
    pending: Object.values(store.orders).filter(
      (entry) => entry.status === 'provisional' || entry.status === 'expired'
    ).length,
  })
})

app.post('/admin/api/orders/:orderId/approve', requireAdmin, (req, res) => {
  const compact = normalizeOrderId(req.params.orderId)
  const order = compact ? store.orders[compact] : null
  if (!order) {
    fail(res, 404, 'not_found', '订单号不存在')
    return
  }
  if (order.status === 'used') {
    fail(res, 409, 'order_used', '该订单已核验通过，无需重复操作')
    return
  }
  if (!['provisional', 'expired', 'rejected'].includes(order.status)) {
    fail(res, 409, 'order_unclaimed', '该订单还没有领取记录，无需核验')
    return
  }
  if (!order.code || !store.codes[order.code]) {
    fail(res, 409, 'order_unclaimed', '该订单没有绑定的临时授权，请让买家重新领取后再核验')
    return
  }
  const force = Boolean(req.body?.force)
  const result = approveOrder(order, null, force)
  if (!result.approved) {
    fail(
      res,
      409,
      'nickname_mismatch',
      `昵称不一致：领取时填「${order.claimedNickname ?? '空'}」，订单记录为「${order.importedNickname ?? '空'}」。核对无误后可强制通过。`
    )
    return
  }
  audit(req, 'order.approve', `通过了订单 ${order.orderId}${force ? '（强制通过）' : ''}`)
  saveStore()
  res.json({ ok: true })
})

app.post('/admin/api/orders/:orderId/reject', requireAdmin, (req, res) => {
  const compact = normalizeOrderId(req.params.orderId)
  const order = compact ? store.orders[compact] : null
  if (!order) {
    fail(res, 404, 'not_found', '订单号不存在')
    return
  }
  if (order.status === 'used') {
    fail(res, 409, 'order_used', '该订单已核验通过，如需停用请先在「激活码」中拉黑绑定设备')
    return
  }
  if (order.status === 'rejected') {
    res.json({ ok: true })
    return
  }
  if (!['provisional', 'expired'].includes(order.status)) {
    fail(res, 409, 'order_invalid_status', '该订单当前状态不支持驳回')
    return
  }
  const now = new Date().toISOString()
  order.status = 'rejected'
  order.rejectedAt = now
  if (order.code) {
    const code = store.codes[order.code]
    if (code) {
      code.status = 'revoked'
      code.revokedAt = now
    }
  }
  if (order.deviceId) {
    const device = store.devices[order.deviceId]
    if (device && device.status !== 'blocked') {
      blockDevice(device, 'order_rejected')
    }
  }
  audit(req, 'order.reject', `驳回了订单 ${order.orderId}，领取设备已停用`)
  saveStore()
  res.json({ ok: true })
})

app.post('/admin/api/orders/:orderId/revoke', requireAdmin, (req, res) => {
  const compact = normalizeOrderId(req.params.orderId)
  const order = compact ? store.orders[compact] : null
  if (!order) {
    fail(res, 404, 'not_found', '订单号不存在')
    return
  }
  if (order.status === 'used') {
    fail(res, 409, 'order_used', '已核验订单不能直接停用，请先在「激活码」中拉黑绑定设备')
    return
  }
  if (order.status === 'revoked') {
    res.json({ ok: true })
    return
  }
  const now = new Date().toISOString()
  order.status = 'revoked'
  order.revokedAt = now
  if (order.code) {
    const code = store.codes[order.code]
    if (code && code.status === 'active') {
      code.status = 'revoked'
      code.revokedAt = now
    }
  }
  if (order.deviceId) {
    const device = store.devices[order.deviceId]
    if (device && device.status !== 'blocked') {
      blockDevice(device, 'order_revoked')
    }
  }
  audit(req, 'order.revoke', `停用了订单 ${order.orderId}`)
  saveStore()
  res.json({ ok: true })
})

app.post('/admin/api/orders/:orderId/restore', requireAdmin, (req, res) => {
  const compact = normalizeOrderId(req.params.orderId)
  const order = compact ? store.orders[compact] : null
  if (!order) {
    fail(res, 404, 'not_found', '订单号不存在')
    return
  }
  if (order.status !== 'revoked') {
    fail(res, 409, 'order_not_revoked', '该订单不是停用状态')
    return
  }
  audit(req, 'order.restore', `恢复了订单 ${order.orderId}`)
  releaseOrder(order)
  saveStore()
  res.json({ ok: true })
})

app.post('/admin/api/orders/:orderId/reset', requireAdmin, (req, res) => {
  const compact = normalizeOrderId(req.params.orderId)
  const order = compact ? store.orders[compact] : null
  if (!order) {
    fail(res, 404, 'not_found', '订单号不存在')
    return
  }
  if (order.status === 'unused') {
    fail(res, 409, 'order_unused', '该订单尚未领取，无需释放')
    return
  }
  if (order.code) {
    const bound = store.codes[order.code]
    const device = order.deviceId ? store.devices[order.deviceId] : null
    if (bound?.status === 'active' && device?.status !== 'blocked') {
      fail(
        res,
        409,
        'order_in_use',
        '该订单绑定的设备仍在使用，请先在「激活码」中拉黑该设备，再释放订单'
      )
      return
    }
  }
  releaseOrder(order)
  audit(req, 'order.reset', `释放了订单 ${order.orderId} 的设备绑定`)
  saveStore()
  res.json({ ok: true })
})

app.get('/admin/api/release', requireAdmin, (req, res) => {
  res.json({ ok: true, release: store.release, history: store.releases.slice(0, 30) })
})

app.put('/admin/api/release', requireAdmin, (req, res) => {
  const versionName = String(req.body?.versionName ?? '').trim()
  const versionCode = Number(req.body?.versionCode)
  const downloadUrl = String(req.body?.downloadUrl ?? '').trim()
  const notes = String(req.body?.notes ?? '').trim().slice(0, 4000)
  const forceUpdate = Boolean(req.body?.forceUpdate)
  if (!/^\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?$/.test(versionName)) {
    fail(res, 400, 'invalid_version', '版本号格式应为 1.0.1')
    return
  }
  if (!Number.isInteger(versionCode) || versionCode < 1 || versionCode > 2_000_000_000) {
    fail(res, 400, 'invalid_version_code', 'versionCode 必须是正整数')
    return
  }
  if (downloadUrl && !/^https?:\/\/\S+$/i.test(downloadUrl)) {
    fail(res, 400, 'invalid_download_url', '下载地址必须是 http(s) 链接')
    return
  }
  if (forceUpdate && !downloadUrl) {
    fail(res, 400, 'missing_download_url', '强制更新时必须填写下载地址')
    return
  }
  const now = new Date().toISOString()
  const previous = store.release
  if (
    previous.versionName &&
    (previous.versionCode !== versionCode || previous.versionName !== versionName)
  ) {
    store.releases = [
      { ...previous, archivedAt: now },
      ...store.releases.filter((entry) => entry.versionCode !== previous.versionCode),
    ].slice(0, 30)
  }
  store.release = {
    versionName,
    versionCode,
    downloadUrl,
    notes,
    forceUpdate,
    publishedAt: now,
  }
  audit(
    req,
    'release.publish',
    `发布了 v${versionName}（versionCode ${versionCode}）${forceUpdate ? '，强制更新' : ''}`
  )
  saveStore()
  res.json({ ok: true, release: publicRelease(), history: store.releases.slice(0, 30) })
})

app.use('/api', (req, res) => fail(res, 404, 'not_found', '接口不存在'))
app.use('/admin/api', (req, res) => fail(res, 404, 'not_found', '接口不存在'))

app.use((error, req, res, next) => {
  if (res.headersSent) {
    next(error)
    return
  }
  if (error?.type === 'entity.parse.failed') {
    fail(res, 400, 'invalid_json', '请求内容不是合法的 JSON')
    return
  }
  console.error('[license]', error)
  fail(res, 500, 'server_error', '服务器内部错误')
})

loadStore()
if (expireStaleProvisionals()) {
  saveStore()
}

setInterval(
  () => {
    const now = Date.now()
    for (const [key, value] of challenges) {
      if (value.used || now - value.issuedAt > 30 * 60 * 1000) {
        challenges.delete(key)
      }
    }
    for (const [key, value] of sessions) {
      if (value.expiresAt <= now) {
        sessions.delete(key)
      }
    }
    for (const [key, value] of buckets) {
      if (value.resetAt <= now) {
        buckets.delete(key)
      }
    }
    if (expireStaleProvisionals()) {
      saveStore()
    }
  },
  10 * 60 * 1000
).unref()

app.listen(config.port, config.host, () => {
  console.log(`[license] 服务已启动: http://${config.host}:${config.port}`)
  console.log(`[license] 激活页: ${config.publicOrigin}/activate`)
  console.log(`[license] 管理后台: ${config.publicOrigin}/admin`)
  console.log(
    `[license] 购买凭证: ${
      config.inviteRequired
        ? config.provisionalHours > 0
          ? `订单号优先（未同步订单可临时授权 ${config.provisionalHours} 小时 / ${Math.max(1, Math.round(config.provisionalHours / 24))} 天），也支持卡密/邀请口令`
          : '必需（订单号/卡密/邀请口令，已关闭临时授权）'
        : '关闭'
    }`
  )
  console.log(
    `[license] 可用卡密/邀请口令: ${
      Object.values(store.invites).filter(
        (entry) => entry.status === 'active' && entry.uses < entry.maxUses
      ).length
    } 个`
  )
  console.log(
    `[license] 激活审核: 已导入 ${Object.keys(store.orders).length} 个订单号，待审核 ${
      Object.values(store.orders).filter(
        (entry) => entry.status === 'provisional' || entry.status === 'expired'
      ).length
    } 个`
  )
  console.log(`[license] 数据目录: ${config.dataDir}`)
})
