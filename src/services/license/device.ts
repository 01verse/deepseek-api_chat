import { Device } from '@capacitor/device'

const WEB_KEY = 'zero-universe-device-id'

let cached: string | null = null

const fallbackId = (): string => {
  try {
    const saved = localStorage.getItem(WEB_KEY)
    if (saved) {
      return saved
    }
    const created = crypto.randomUUID().replace(/-/g, '')
    localStorage.setItem(WEB_KEY, created)
    return created
  } catch {
    return crypto.randomUUID().replace(/-/g, '')
  }
}

/** Android 上是应用签名 + 用户 + 设备组合的稳定标识，Web 上回退为本地生成的 UUID */
export const getDeviceId = async (): Promise<string> => {
  if (cached) {
    return cached
  }
  try {
    const { identifier } = await Device.getId()
    if (identifier) {
      cached = identifier
      return identifier
    }
  } catch {
    // 插件不可用时使用本地标识
  }
  cached = fallbackId()
  return cached
}
