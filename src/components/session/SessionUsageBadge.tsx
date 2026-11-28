import { useMemo } from 'react'
import { useTranslate } from '../../i18n/index.js'
import { useChatStore } from '../../services/chat/store.js'
import { sumSessionTokens } from '../../services/usage/stats.js'
import { formatCompactTokens } from '../../services/usage/cost.js'
import { openSettings } from '../settings/settingsDialogState.js'
import styles from './SessionUsageBadge.module.css'

/**
 * 会话头部的本会话用量入口：显示本会话累计 token，点击打开设置里的「用量统计」。
 * 数据直接来自已加载的会话对象，随对话实时更新；没有用量时不渲染。
 */
export const SessionUsageBadge = () => {
  const t = useTranslate()
  const session = useChatStore((state) =>
    state.activeId !== null && Object.hasOwn(state.sessionCache, state.activeId)
      ? state.sessionCache[state.activeId]
      : undefined
  )
  const tokens = useMemo(() => {
    if (!session) {
      return null
    }
    const total = sumSessionTokens(session)
    return total > 0 ? formatCompactTokens(total) : null
  }, [session])

  if (tokens === null) {
    return null
  }

  return (
    <button
      type="button"
      className={styles.badge}
      title={t('sessionUsageBadgeTooltip')}
      aria-label={t('sessionUsageBadgeTooltip')}
      onClick={() => openSettings('usage')}
    >
      {t('sessionUsageBadge', { tokens })}
    </button>
  )
}
