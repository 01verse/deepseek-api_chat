import { ACTIVATION_ORIGIN } from './config.js'

export type ReleaseInfo = {
  versionName: string
  versionCode: number
  downloadUrl: string
  notes: string
  forceUpdate: boolean
  publishedAt: string | null
}

type VerifyResponse = {
  ok: true
  code: string
  deviceId: string
  activatedAt: string | null
  release: ReleaseInfo
}

type HeartbeatResponse = {
  ok: true
  serverTime: string
  release: ReleaseInfo
}

export class LicenseRequestError extends Error {
  code: string

  constructor(code: string, message: string) {
    super(message)
    this.code = code
  }
}

const request = async <T>(path: string, body: unknown): Promise<T> => {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 12_000)
  try {
    let response: Response
    try {
      response = await fetch(`${ACTIVATION_ORIGIN}${path}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        signal: controller.signal,
      })
    } catch {
      throw new LicenseRequestError('network', 'Network request failed')
    }
    let data: { ok?: boolean; code?: string; message?: string } & Partial<T> = {}
    try {
      data = await response.json()
    } catch {
      data = {}
    }
    if (!response.ok || data.ok === false) {
      throw new LicenseRequestError(data.code ?? 'server', data.message ?? 'License request failed')
    }
    return data as T
  } finally {
    clearTimeout(timer)
  }
}

export const verifyActivation = (deviceId: string, code: string, versionName: string) =>
  request<VerifyResponse>('/api/verify', { deviceId, code, versionName })

export const sendHeartbeat = (deviceId: string, code: string, versionName: string) =>
  request<HeartbeatResponse>('/api/heartbeat', { deviceId, code, versionName })

/** 手动检查更新：读取公开的最新版本信息，不涉及授权心跳 */
export const fetchLatestRelease = async (): Promise<ReleaseInfo | null> => {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 12_000)
  try {
    let response: Response
    try {
      response = await fetch(`${ACTIVATION_ORIGIN}/api/release`, {
        cache: 'no-store',
        signal: controller.signal,
      })
    } catch {
      throw new LicenseRequestError('network', 'Network request failed')
    }
    let data: { ok?: boolean; release?: ReleaseInfo } = {}
    try {
      data = await response.json()
    } catch {
      data = {}
    }
    if (!response.ok || data.ok === false) {
      throw new LicenseRequestError('server', 'Release request failed')
    }
    return data.release ?? null
  } finally {
    clearTimeout(timer)
  }
}

const CODE_PATTERN = /^ZU[A-HJ-NP-Z2-9]{12}$/

export const normalizeActivationCode = (input: string): string | null => {
  const compact = input.toUpperCase().replace(/[^A-Z0-9]/g, '')
  return CODE_PATTERN.test(compact) ? compact : null
}

export const formatActivationCode = (input: string): string =>
  `${input.slice(0, 2)}-${input.slice(2, 6)}-${input.slice(6, 10)}-${input.slice(10, 14)}`
