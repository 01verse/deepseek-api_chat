/** 固定授权服务地址：更换服务器时只需修改 DNS 解析，App 无需重新打包 */
export const ACTIVATION_ORIGIN = __ACTIVATION_ORIGIN__

export const HEARTBEAT_INTERVAL_MS = 24 * 60 * 60 * 1000

export const appVersion = (): string =>
  document.querySelector('meta[name="application-version"]')?.getAttribute('content')?.trim() ?? ''

export const activationUrl = (deviceId: string): string =>
  `${ACTIVATION_ORIGIN}/activate?device=${encodeURIComponent(deviceId)}`

export const compareVersions = (left: string, right: string): number => {
  const parse = (value: string) =>
    value
      .split(/[.\-+]/)
      .slice(0, 3)
      .map((part) => Number.parseInt(part, 10) || 0)
  const a = parse(left || '0.0.0')
  const b = parse(right || '0.0.0')
  for (let index = 0; index < 3; index += 1) {
    if (a[index] !== b[index]) {
      return a[index] - b[index]
    }
  }
  return 0
}
