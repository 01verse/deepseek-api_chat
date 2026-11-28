import fs from 'node:fs'
import path from 'node:path'
import { config } from './config.mjs'

const file = path.join(config.dataDir, 'license.json')

const emptyRelease = () => ({
  versionName: '',
  versionCode: 0,
  downloadUrl: '',
  notes: '',
  forceUpdate: false,
  publishedAt: null,
})

export const store = {
  format: 1,
  devices: {},
  codes: {},
  invites: {},
  orders: {},
  ipBlocks: {},
  audit: [],
  releases: [],
  release: emptyRelease(),
}

export function loadStore() {
  fs.mkdirSync(config.dataDir, { recursive: true })
  if (fs.existsSync(file)) {
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8'))
    for (const key of ['devices', 'codes', 'invites', 'orders', 'ipBlocks']) {
      if (parsed[key] && typeof parsed[key] === 'object') {
        store[key] = parsed[key]
      }
    }
    if (Array.isArray(parsed.audit)) {
      store.audit = parsed.audit.slice(0, 300)
    }
    if (Array.isArray(parsed.releases)) {
      store.releases = parsed.releases.slice(0, 30)
    }
    if (parsed.release && typeof parsed.release === 'object') {
      store.release = { ...emptyRelease(), ...parsed.release }
    }
  }
  return store
}

export function saveStore() {
  const tmp = `${file}.tmp`
  fs.writeFileSync(tmp, JSON.stringify(store, null, 2))
  fs.renameSync(tmp, file)
}

export function publicRelease() {
  const { versionName, versionCode, notes, forceUpdate, publishedAt } = store.release
  // 只暴露 App 更新用的下载端点：无页面、无口令，302 后的又拍云短时签名直链才是真实文件。
  // 真实直链不对客户端公开，避免被长期盗用；限额按版本号隔离，发布新版本即清零。
  const downloadUrl = store.release.versionName ? `${config.publicOrigin}/api/download` : ''
  return { versionName, versionCode, downloadUrl, notes, forceUpdate, publishedAt }
}

export const canonicalDeviceKey = (value) =>
  String(value ?? '').replace(/[^A-Za-z0-9]/g, '').toUpperCase()

export function findDeviceId(deviceId) {
  if (store.devices[deviceId]) {
    return deviceId
  }
  const key = canonicalDeviceKey(deviceId)
  if (!key) {
    return null
  }
  return Object.keys(store.devices).find((id) => canonicalDeviceKey(id) === key) ?? null
}

export function activeCodeOf(deviceId) {
  const key = canonicalDeviceKey(deviceId)
  return Object.values(store.codes).find(
    (entry) => canonicalDeviceKey(entry.deviceId) === key && entry.status === 'active'
  )
}

export function findOrder(orderId) {
  const key = canonicalDeviceKey(orderId)
  return key ? store.orders[key] ?? null : null
}
