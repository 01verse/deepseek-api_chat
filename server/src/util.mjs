import { randomBytes, randomInt, timingSafeEqual } from 'node:crypto'

export const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
const DEVICE_RE = /^[A-Za-z0-9_-]{8,128}$/
const CODE_COMPACT_RE = /^ZU[A-HJ-NP-Z2-9]{12}$/
const INVITE_COMPACT_RE = /^[A-HJ-NP-Z2-9]{12}$/
const ORDER_COMPACT_RE = /^[A-Z0-9]{10,64}$/
const PROVISIONAL_ORDER_RE = /^[A-Z0-9]{15,64}$/

export function normalizeDeviceId(value) {
  const id = String(value ?? '').trim()
  return DEVICE_RE.test(id) ? id : null
}

export function normalizeCode(value) {
  const compact = String(value ?? '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
  return CODE_COMPACT_RE.test(compact) ? compact : null
}

export const formatCode = (compact) =>
  `${compact.slice(0, 2)}-${compact.slice(2, 6)}-${compact.slice(6, 10)}-${compact.slice(10, 14)}`

export function normalizeInvite(value) {
  const compact = String(value ?? '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
  return INVITE_COMPACT_RE.test(compact) ? compact : null
}

export const formatInvite = (compact) => compact.match(/.{1,4}/g)?.join('-') ?? compact

export function normalizeOrderId(value) {
  const compact = String(value ?? '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
  const digits = compact.replace(/[^0-9]/g, '').length
  return ORDER_COMPACT_RE.test(compact) && digits >= 6 ? compact : null
}

export function isProvisionalOrderCandidate(value) {
  const compact = String(value ?? '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
  const digits = compact.replace(/[^0-9]/g, '').length
  return PROVISIONAL_ORDER_RE.test(compact) && digits >= 6
}

export function normalizeNickname(value) {
  const text = String(value ?? '')
    .normalize('NFKC')
    .replace(/[\u0000-\u001F\u007F\u200B-\u200D\uFEFF]/g, ' ')
    .trim()
    .replace(/^@+/, '')
    .replace(/\s+/g, ' ')
  return text ? text.slice(0, 40) : null
}

export function nicknameMatches(left, right) {
  const a = normalizeNickname(left)
  const b = normalizeNickname(right)
  return Boolean(a && b && a.toLowerCase() === b.toLowerCase())
}

export const displayDeviceId = (deviceId) =>
  deviceId.replace(/[^A-Za-z0-9]/g, '').toUpperCase().match(/.{1,4}/g)?.join(' ') ?? deviceId

export function randomString(length) {
  let result = ''
  for (let index = 0; index < length; index += 1) {
    result += ALPHABET[randomInt(ALPHABET.length)]
  }
  return result
}

export const generateCode = () => `ZU${randomString(12)}`
export const generateInvite = () => randomString(12)
export const newNonce = () => randomBytes(16).toString('hex')

export function safeEqual(left, right) {
  const a = Buffer.from(String(left))
  const b = Buffer.from(String(right))
  return a.length === b.length && timingSafeEqual(a, b)
}

export const clientIp = (req) => String(req.ip ?? '').replace(/^::ffff:/, '')

export function parseCookies(header) {
  const result = {}
  for (const part of String(header ?? '').split(';')) {
    const index = part.indexOf('=')
    if (index > 0) {
      result[part.slice(0, index).trim()] = decodeURIComponent(part.slice(index + 1).trim())
    }
  }
  return result
}

export function cleanVersion(value) {
  const text = String(value ?? '').trim()
  return /^[0-9A-Za-z.+_-]{1,32}$/.test(text) ? text : null
}
