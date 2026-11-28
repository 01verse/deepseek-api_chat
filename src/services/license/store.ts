import { create } from 'zustand'
import {
  LicenseRequestError,
  fetchLatestRelease,
  formatActivationCode,
  normalizeActivationCode,
  sendHeartbeat,
  verifyActivation,
  type ReleaseInfo,
} from './api.js'
import { appVersion, compareVersions } from './config.js'
import { getDeviceId } from './device.js'

export type LicenseStatus = 'loading' | 'inactive' | 'activating' | 'active' | 'revoked' | 'device-error'

type CachedLicense = {
  code: string
  deviceId: string
  activatedAt: string | null
  lastVerifiedAt: number
  revoked?: boolean
}

type LicenseError = { code: string; text?: string }

const LICENSE_KEY = 'zero-universe-license'
const DISMISS_KEY = 'zero-universe-update-dismissed'

const readLicense = (): CachedLicense | null => {
  try {
    const raw = localStorage.getItem(LICENSE_KEY)
    if (!raw) {
      return null
    }
    const parsed = JSON.parse(raw) as Partial<CachedLicense>
    if (typeof parsed.code !== 'string' || typeof parsed.deviceId !== 'string') {
      return null
    }
    return {
      code: parsed.code,
      deviceId: parsed.deviceId,
      activatedAt: typeof parsed.activatedAt === 'string' ? parsed.activatedAt : null,
      lastVerifiedAt: typeof parsed.lastVerifiedAt === 'number' ? parsed.lastVerifiedAt : 0,
      revoked: parsed.revoked === true,
    }
  } catch {
    return null
  }
}

const writeLicense = (license: CachedLicense) => {
  try {
    localStorage.setItem(LICENSE_KEY, JSON.stringify(license))
  } catch {
    // 本地存储不可用时保持当前会话可用
  }
}

const clearLicense = () => {
  try {
    localStorage.removeItem(LICENSE_KEY)
  } catch {
    // 忽略
  }
}

const readDismissed = (): string => {
  try {
    return localStorage.getItem(DISMISS_KEY) ?? ''
  } catch {
    return ''
  }
}

const writeDismissed = (version: string) => {
  try {
    localStorage.setItem(DISMISS_KEY, version)
  } catch {
    // 忽略
  }
}

type LicenseState = {
  status: LicenseStatus
  deviceId: string
  code: string | null
  error: LicenseError | null
  release: ReleaseInfo | null
  dismissedVersion: string
  lastVerifiedAt: number
  init: () => Promise<void>
  activate: (input: string) => Promise<void>
  heartbeat: () => Promise<boolean>
  retry: () => Promise<void>
  checkUpdate: () => Promise<'update' | 'latest' | 'failed'>
  dismissUpdate: () => void
}

export const useLicense = create<LicenseState>((set, get) => ({
  status: 'loading',
  deviceId: '',
  code: null,
  error: null,
  release: null,
  dismissedVersion: readDismissed(),
  lastVerifiedAt: 0,

  init: async () => {
    set({ status: 'loading', error: null })
    let deviceId: string
    try {
      deviceId = await getDeviceId()
    } catch {
      set({ status: 'device-error', error: { code: 'device' } })
      return
    }
    const cached = readLicense()
    if (!cached || cached.deviceId !== deviceId) {
      if (cached) {
        clearLicense()
      }
      set({ status: 'inactive', deviceId, code: null, lastVerifiedAt: 0 })
      return
    }
    set({
      status: cached.revoked ? 'revoked' : 'active',
      deviceId,
      code: cached.code,
      lastVerifiedAt: cached.lastVerifiedAt,
      error: null,
    })
    void get().heartbeat()
  },

  activate: async (input) => {
    const { deviceId } = get()
    if (!deviceId) {
      set({ status: 'device-error', error: { code: 'device' } })
      return
    }
    const compact = normalizeActivationCode(input)
    if (!compact) {
      set({ status: 'inactive', error: { code: 'invalid_format' } })
      return
    }
    set({ status: 'activating', error: null })
    try {
      const data = await verifyActivation(deviceId, compact, appVersion())
      const now = Date.now()
      const code = data.code || formatActivationCode(compact)
      writeLicense({ code, deviceId, activatedAt: data.activatedAt, lastVerifiedAt: now })
      set({
        status: 'active',
        code,
        lastVerifiedAt: now,
        release: data.release ?? null,
        error: null,
      })
    } catch (error) {
      const code = error instanceof LicenseRequestError ? error.code : 'server'
      const text = error instanceof Error && code !== 'network' ? error.message : undefined
      if (code === 'revoked') {
        set({ status: 'revoked', code: null, error: { code, text } })
      } else {
        set({ status: 'inactive', error: { code, text } })
      }
    }
  },

  heartbeat: async () => {
    const { deviceId, code } = get()
    if (!deviceId || !code) {
      return false
    }
    try {
      const data = await sendHeartbeat(deviceId, code, appVersion())
      const now = Date.now()
      const cached = readLicense()
      if (cached && cached.code === code && cached.deviceId === deviceId) {
        writeLicense({ ...cached, lastVerifiedAt: now, revoked: false })
      }
      set({
        status: 'active',
        lastVerifiedAt: now,
        release: data.release ?? null,
        error: null,
      })
      return true
    } catch (error) {
      const code = error instanceof LicenseRequestError ? error.code : 'server'
      if (code === 'revoked' || code === 'device_mismatch') {
        const cached = readLicense()
        if (cached) {
          writeLicense({ ...cached, revoked: true })
        }
        set({ status: 'revoked', error: { code } })
      } else if (code === 'invalid') {
        clearLicense()
        set({ status: 'inactive', code: null, error: { code } })
      }
      // 网络异常时不阻断：聊天本身也需要网络
      return false
    }
  },

  retry: async () => {
    const { code } = get()
    if (!code) {
      await get().init()
      return
    }
    set({ status: 'loading', error: null })
    if (await get().heartbeat()) {
      return
    }
    if (get().status === 'loading') {
      const cached = readLicense()
      set({ status: cached ? (cached.revoked ? 'revoked' : 'active') : 'inactive' })
    }
  },

  dismissUpdate: () => {
    const release = get().release
    if (!release) {
      return
    }
    writeDismissed(release.versionName)
    set({ dismissedVersion: release.versionName })
  },

  /**
   * 手动检查更新：即便该版本被「稍后再说」忽略过，也要清掉忽略记录，
   * 让更新弹窗重新出现，否则用户点了稍后就再也看不到提示。
   */
  checkUpdate: async () => {
    try {
      const release = await fetchLatestRelease()
      if (!release || !release.versionName || !release.downloadUrl) {
        set({ release: release ?? null })
        return 'latest'
      }
      const current = appVersion()
      const newer = compareVersions(release.versionName, current) > 0
      if (newer) {
        writeDismissed('')
        set({ release, dismissedVersion: '' })
        return 'update'
      }
      set({ release })
      return 'latest'
    } catch {
      return 'failed'
    }
  },
}))
