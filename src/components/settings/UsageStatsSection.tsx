import { useEffect, useMemo, useState } from 'react'
import { useTranslate } from '../../i18n/index.js'
import { useChatStore, selectSession } from '../../services/chat/store.js'
import * as db from '../../services/chat/db.js'
import type { Session } from '../../services/chat/types.js'
import { formatAmount, formatTokens, formatCompactTokens } from '../../services/usage/cost.js'
import type { UsageStats, UsageTotals, ModelUsage, DailyUsage } from '../../services/usage/stats.js'
import { aggregateUsage } from '../../services/usage/stats.js'
import { closeSettings } from './settingsDialogState.js'
import styles from './UsageStats.module.css'

/** 趋势图展示的天数 */
const TREND_DAYS = 14

/**
 * 读取全部会话并汇总。内存缓存里较新的会话（尚未落盘的流式更新）优先，
 * 避免刚结束的对话用量在统计里暂时缺失。
 */
const loadStats = async (): Promise<UsageStats> => {
  const stored = await db.loadAllSessions()
  const cache = useChatStore.getState().sessionCache
  const merged = stored.map((session: Session) => {
    const live = cache[session.id]
    return live ?? session
  })
  return aggregateUsage(merged)
}

type LoadState =
  | { status: 'loading' }
  | { status: 'error' }
  | { status: 'ready'; stats: UsageStats }

/** 打开「用量统计」分组时加载一次；会话增删或更新后重新统计。 */
const useUsageStats = () => {
  const [state, setState] = useState<LoadState>({ status: 'loading' })
  const sessions = useChatStore((s) => s.sessions)
  // 会话列表指纹（数量 + 最后更新时间）变化时重新统计
  const fingerprint = useMemo(
    () => sessions.map((s) => `${s.id}:${s.updatedAt}`).join(','),
    [sessions]
  )

  useEffect(() => {
    let alive = true
    setState({ status: 'loading' })
    loadStats()
      .then((stats) => {
        if (alive) {
          setState({ status: 'ready', stats })
        }
      })
      .catch(() => {
        if (alive) {
          setState({ status: 'error' })
        }
      })
    return () => {
      alive = false
    }
  }, [fingerprint])

  return state
}

const Breakdown = ({ totals }: { totals: UsageTotals }) => {
  const t = useTranslate()
  return (
    <div className={styles.breakdown}>
      <div className={styles.breakdownItem}>
        <span className={styles.breakdownLabel}>{t('usageStatsCacheHit')}</span>
        <span className={styles.breakdownValue}>{formatTokens(totals.cacheHitInput)}</span>
      </div>
      <div className={styles.breakdownItem}>
        <span className={styles.breakdownLabel}>{t('usageStatsCacheMiss')}</span>
        <span className={styles.breakdownValue}>{formatTokens(totals.cacheMissInput)}</span>
      </div>
      <div className={styles.breakdownItem}>
        <span className={styles.breakdownLabel}>{t('usageStatsOutput')}</span>
        <span className={styles.breakdownValue}>{formatTokens(totals.output)}</span>
      </div>
    </div>
  )
}

/** 近 N 天用量柱状图：自绘 SVG，不引入图表依赖。 */
const TrendChart = ({ days }: { days: DailyUsage[] }) => {
  const t = useTranslate()
  // 补齐缺失的日期，保证横轴连续
  const series = useMemo(() => {
    const byDate = new Map(days.map((d) => [d.date, d]))
    const result: { date: string; tokens: number; cost: number }[] = []
    const today = new Date()
    for (let i = TREND_DAYS - 1; i >= 0; i -= 1) {
      const d = new Date(today)
      d.setDate(today.getDate() - i)
      const pad = (n: number) => String(n).padStart(2, '0')
      const key = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
      const hit = byDate.get(key)
      result.push({ date: key, tokens: hit?.totalTokens ?? 0, cost: hit?.cost ?? 0 })
    }
    return result
  }, [days])

  const max = Math.max(1, ...series.map((s) => s.tokens))
  const width = 100
  const height = 40
  const gap = 2
  const barWidth = (width - gap * (series.length - 1)) / series.length

  return (
    <div className={styles.trend}>
      <div className={styles.trendTitle}>{t('usageStatsTrend', { days: TREND_DAYS })}</div>
      <svg
        className={styles.trendSvg}
        viewBox={`0 0 ${width} ${height}`}
        preserveAspectRatio="none"
        role="img"
        aria-label={t('usageStatsTrend', { days: TREND_DAYS })}
      >
        {series.map((point, index) => {
          const h = (point.tokens / max) * height
          const x = index * (barWidth + gap)
          const y = height - h
          return (
            <rect
              key={point.date}
              className={point.tokens > 0 ? styles.bar : styles.barEmpty}
              x={x}
              y={point.tokens > 0 ? y : height - 0.6}
              width={barWidth}
              height={point.tokens > 0 ? h : 0.6}
              rx={0.6}
            >
              <title>
                {point.date}: {formatTokens(point.tokens)} tokens · {formatAmount(point.cost)}
              </title>
            </rect>
          )
        })}
      </svg>
    </div>
  )
}

const ModelRow = ({ entry, max }: { entry: ModelUsage; max: number }) => {
  const t = useTranslate()
  const label =
    entry.model === 'deepseek-v4-pro' ? t('usageStatsModelV4Pro') : t('usageStatsModelFlash')
  const pct = max > 0 ? Math.max(2, (entry.cost / max) * 100) : 0
  return (
    <div className={styles.modelRow}>
      <div className={styles.modelHead}>
        <span className={styles.modelName}>{label}</span>
        <span className={styles.modelCost}>
          {formatAmount(entry.cost)} <span className={styles.unit}>{t('usageYuan')}</span>
        </span>
      </div>
      <div className={styles.modelTrack}>
        <span style={{ width: `${pct}%` }} />
      </div>
      <div className={styles.modelMeta}>
        {formatTokens(entry.totalTokens)} tokens · {entry.requests}
      </div>
    </div>
  )
}

const SessionRow = ({ session }: { session: UsageStats['sessions'][number] }) => {
  const t = useTranslate()
  return (
    <button
      type="button"
      className={styles.sessionRow}
      onClick={() => {
        selectSession(session.id)
        closeSettings()
      }}
    >
      <span className={styles.sessionTitle}>{session.title || t('untitledChat')}</span>
      <span className={styles.sessionCost}>
        {formatAmount(session.cost)}
        <span className={styles.unit}>{t('usageYuan')}</span>
      </span>
      <span className={styles.sessionTokens}>{formatCompactTokens(session.totalTokens)}</span>
    </button>
  )
}

/** 设置里的「用量统计」：总计、近 N 天趋势、按模型、按会话。 */
export const UsageStatsSection = () => {
  const t = useTranslate()
  const state = useUsageStats()

  if (state.status === 'loading') {
    return <div className={styles.state}>{t('usageStatsLoading')}</div>
  }
  if (state.status === 'error') {
    return <div className={styles.state}>{t('usageStatsLoadFailed')}</div>
  }

  const { stats } = state
  if (stats.total.requests === 0) {
    return (
      <div className={styles.state}>
        <div className={styles.emptyTitle}>{t('usageStatsEmpty')}</div>
      </div>
    )
  }

  const maxModelCost = Math.max(1, ...stats.byModel.map((m) => m.cost))

  return (
    <div className={styles.container}>
      <div className={styles.hero}>
        <div className={styles.heroTop}>
          <div className={styles.heroBlock}>
            <div className={styles.heroLabel}>{t('usageStatsTotalCost')}</div>
            <div className={styles.heroValue}>
              {formatAmount(stats.total.cost)}
              <span className={styles.unit}>{t('usageYuan')}</span>
            </div>
          </div>
          <div className={styles.heroBlock}>
            <div className={styles.heroLabel}>{t('usageStatsTotalTokens')}</div>
            <div className={styles.heroValue}>{formatTokens(stats.total.totalTokens)}</div>
          </div>
          <div className={styles.heroBlock}>
            <div className={styles.heroLabel}>{t('usageStatsRequests')}</div>
            <div className={styles.heroValue}>{stats.total.requests}</div>
          </div>
        </div>
        <Breakdown totals={stats.total} />
      </div>

      <TrendChart days={stats.byDay} />

      <section className={styles.section}>
        <div className={styles.sectionTitle}>{t('usageStatsByModel')}</div>
        <div className={styles.modelList}>
          {stats.byModel.map((entry) => (
            <ModelRow key={entry.model} entry={entry} max={maxModelCost} />
          ))}
        </div>
      </section>

      <section className={styles.section}>
        <div className={styles.sectionTitle}>{t('usageStatsSessions')}</div>
        <div className={styles.sessionList}>
          {stats.sessions.map((session) => (
            <SessionRow key={session.id} session={session} />
          ))}
        </div>
      </section>

      <div className={styles.hint}>{t('usageStatsHint')}</div>
    </div>
  )
}
