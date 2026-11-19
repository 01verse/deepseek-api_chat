import { useEffect, useState, type ReactNode } from 'react'
import { useTranslate, type TranslationKey } from '../../i18n/index.js'
import { activationUrl, appVersion, compareVersions, HEARTBEAT_INTERVAL_MS } from '../../services/license/config.js'
import { useLicense } from '../../services/license/store.js'
import styles from './LicenseGate.module.css'

const errorKeys: Record<string, TranslationKey> = {
  invalid_format: 'licenseInvalidFormat',
  invalid: 'licenseInvalid',
  device_mismatch: 'licenseDeviceMismatch',
  network: 'licenseNetworkError',
  rate_limited: 'licenseRateLimited',
  server: 'licenseServerError',
  device: 'licenseDeviceError',
}

const displayDeviceId = (value: string): string =>
  value.replace(/[^A-Za-z0-9]/g, '').toUpperCase().match(/.{1,4}/g)?.join(' ') ?? value

const copyText = async (text: string): Promise<boolean> => {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    const area = document.createElement('textarea')
    area.value = text
    area.style.position = 'fixed'
    area.style.opacity = '0'
    document.body.appendChild(area)
    area.select()
    const copied = document.execCommand('copy')
    area.remove()
    return copied
  }
}

export const LicenseGate = ({ children }: { children: ReactNode }) => {
  const status = useLicense((state) => state.status)
  const init = useLicense((state) => state.init)
  const heartbeat = useLicense((state) => state.heartbeat)
  const lastVerifiedAt = useLicense((state) => state.lastVerifiedAt)

  useEffect(() => {
    void init()
  }, [init])

  // 使用期间每 24 小时心跳一次；从后台回到前台时也检查一次
  useEffect(() => {
    if (status !== 'active') {
      return
    }
    const check = () => {
      if (Date.now() - lastVerifiedAt >= HEARTBEAT_INTERVAL_MS) {
        void heartbeat()
      }
    }
    const timer = window.setInterval(check, 60 * 60 * 1000)
    const onVisible = () => {
      if (document.visibilityState === 'visible') {
        check()
      }
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [status, lastVerifiedAt, heartbeat])

  if (status === 'loading') {
    return <LoadingView />
  }
  if (status === 'active') {
    return (
      <>
        {children}
        <UpdateNotice />
      </>
    )
  }
  if (status === 'revoked' || status === 'device-error') {
    return <BlockedView />
  }
  return <ActivationView />
}

const LoadingView = () => {
  const t = useTranslate()
  return (
    <div className={styles.page}>
      <div className={styles.loading} role="status" aria-live="polite">
        {t('licenseLoading')}
      </div>
    </div>
  )
}

const ActivationView = () => {
  const t = useTranslate()
  const status = useLicense((state) => state.status)
  const deviceId = useLicense((state) => state.deviceId)
  const error = useLicense((state) => state.error)
  const activate = useLicense((state) => state.activate)
  const [input, setInput] = useState('')
  const [copied, setCopied] = useState(false)
  const submitting = status === 'activating'
  const errorKey = error ? errorKeys[error.code] : undefined

  const onCopy = async () => {
    if (await copyText(deviceId)) {
      setCopied(true)
      setTimeout(() => setCopied(false), 1600)
    }
  }

  return (
    <div className={styles.page}>
      <div className={styles.card}>
        <div className={styles.brand}>
          <div className={styles.logo}>零</div>
          <div>
            <h1 className={styles.title}>{t('licenseTitle')}</h1>
            <p className={styles.subtitle}>{t('licenseSubtitle')}</p>
          </div>
        </div>

        <p className={styles.intro}>{t('licenseIntro')}</p>
        <p className={styles.note}>{t('licenseNotFree')}</p>

        <h2 className={styles.sectionTitle}>{t('licenseStepsTitle')}</h2>
        <ol className={styles.steps}>
          <li>{t('licenseStep1')}</li>
          <li>{t('licenseStep2')}</li>
          <li>{t('licenseStep3')}</li>
        </ol>

        <div className={styles.fieldLabel}>{t('licenseMachineCode')}</div>
        <div className={styles.codeRow}>
          <code className={styles.code}>{displayDeviceId(deviceId)}</code>
          <button type="button" className={styles.copyButton} onClick={() => void onCopy()}>
            {copied ? t('licenseCopied') : t('licenseCopy')}
          </button>
        </div>

        <a className={styles.siteLink} href={activationUrl(deviceId)} rel="noreferrer">
          {t('licenseOpenSite')}
        </a>

        <form
          onSubmit={(event) => {
            event.preventDefault()
            if (!submitting) {
              void activate(input)
            }
          }}
        >
          <label className={styles.fieldLabel} htmlFor="activation-code">
            {t('licenseCodeLabel')}
          </label>
          <input
            id="activation-code"
            className={styles.input}
            value={input}
            onChange={(event) => setInput(event.target.value)}
            placeholder={t('licenseCodePlaceholder')}
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck={false}
            disabled={submitting}
          />
          <button
            type="submit"
            className={styles.primary}
            disabled={submitting || input.trim().length === 0}
          >
            {submitting ? t('licenseActivating') : t('licenseActivate')}
          </button>
        </form>

        {errorKey || error?.text ? (
          <p className={styles.error} role="alert">
            {errorKey ? t(errorKey) : error?.text}
          </p>
        ) : null}

        <div className={styles.contact}>
          <div>{t('licenseContact')}</div>
          <a className={styles.contactLink} href="https://141352.xyz" rel="noreferrer">
            {t('licenseWebsite')}
          </a>
        </div>
      </div>
    </div>
  )
}

const BlockedView = () => {
  const t = useTranslate()
  const status = useLicense((state) => state.status)
  const deviceId = useLicense((state) => state.deviceId)
  const error = useLicense((state) => state.error)
  const retry = useLicense((state) => state.retry)
  const [checking, setChecking] = useState(false)
  const [copied, setCopied] = useState(false)

  if (status === 'device-error') {
    return (
      <div className={styles.page}>
        <div className={styles.card}>
          <div className={styles.brand}>
            <div className={styles.logo}>零</div>
            <div>
              <h1 className={styles.title}>{t('licenseTitle')}</h1>
              <p className={styles.subtitle}>{t('licenseSubtitle')}</p>
            </div>
          </div>
          <p className={styles.intro}>{t('licenseDeviceError')}</p>
          <button
            type="button"
            className={styles.primary}
            disabled={checking}
            onClick={() => {
              setChecking(true)
              void retry().finally(() => setChecking(false))
            }}
          >
            {checking ? t('licenseLoading') : t('licenseRetry')}
          </button>
        </div>
      </div>
    )
  }

  const errorText = error?.code === 'device_mismatch' ? t('licenseDeviceMismatch') : null

  return (
    <div className={styles.page}>
      <div className={styles.card}>
        <div className={styles.brand}>
          <div className={styles.logo}>零</div>
          <div>
            <h1 className={styles.title}>{t('licenseRevokedTitle')}</h1>
            <p className={styles.subtitle}>{t('licenseSubtitle')}</p>
          </div>
        </div>
        <p className={styles.intro}>{t('licenseRevokedDescription')}</p>
        {errorText ? <p className={styles.error}>{errorText}</p> : null}
        <p className={styles.hint}>{t('licenseRevokedHint')}</p>

        <div className={styles.fieldLabel}>{t('licenseMachineCode')}</div>
        <div className={styles.codeRow}>
          <code className={styles.code}>{displayDeviceId(deviceId)}</code>
          <button
            type="button"
            className={styles.copyButton}
            onClick={() => {
              void copyText(deviceId).then((ok) => {
                if (ok) {
                  setCopied(true)
                  setTimeout(() => setCopied(false), 1600)
                }
              })
            }}
          >
            {copied ? t('licenseCopied') : t('licenseCopy')}
          </button>
        </div>

        <button
          type="button"
          className={styles.primary}
          disabled={checking}
          onClick={() => {
            setChecking(true)
            void retry().finally(() => setChecking(false))
          }}
        >
          {checking ? t('licenseLoading') : t('licenseRetry')}
        </button>

        <div className={styles.contact}>
          <div>{t('licenseContact')}</div>
          <a className={styles.contactLink} href="https://141352.xyz" rel="noreferrer">
            {t('licenseWebsite')}
          </a>
        </div>
      </div>
    </div>
  )
}

const UpdateNotice = () => {
  const t = useTranslate()
  const release = useLicense((state) => state.release)
  const dismissedVersion = useLicense((state) => state.dismissedVersion)
  const dismissUpdate = useLicense((state) => state.dismissUpdate)
  const current = appVersion()

  if (!release || !release.versionName || !release.downloadUrl) {
    return null
  }
  if (compareVersions(release.versionName, current) <= 0) {
    return null
  }
  if (!release.forceUpdate && dismissedVersion === release.versionName) {
    return null
  }

  return (
    <div className={styles.overlay} role="dialog" aria-modal="true" aria-labelledby="update-title">
      <div className={styles.updateCard}>
        <h2 id="update-title" className={styles.updateTitle}>
          {release.forceUpdate ? t('updateRequiredTitle') : t('updateAvailableTitle')}
        </h2>
        <p className={styles.updateText}>
          {release.forceUpdate
            ? t('updateRequired')
            : t('updateAvailableDescription', {
                current: current || '—',
                latest: release.versionName,
              })}
        </p>
        {release.notes ? (
          <>
            <div className={styles.updateNotesLabel}>{t('updateNotesLabel')}</div>
            <div className={styles.updateNotes}>{release.notes}</div>
          </>
        ) : null}
        <div className={styles.updateActions}>
          {release.forceUpdate ? null : (
            <button type="button" className={styles.secondary} onClick={dismissUpdate}>
              {t('updateLater')}
            </button>
          )}
          <a className={styles.primaryLink} href={release.downloadUrl} rel="noreferrer">
            {t('updateDownload')}
          </a>
        </div>
      </div>
    </div>
  )
}
