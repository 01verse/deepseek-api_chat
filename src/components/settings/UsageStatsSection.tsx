import { useEffect, useMemo, useState } from 'react'
import clsx from 'clsx'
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

/** 补零的本地日期键 */
const dayKey = (d: Date) => {
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

const emptyDay = (date: string): DailyUsage => ({
  date,
  cacheMissInput: 0,
  cacheHitInput: 0,
  output: 0,
  totalTokens: 0,
  cost: 0,
  requests: 0,
})

/** 近 N 天用量柱状图：自绘，每根柱子可点击查看当天明细。 */
const TrendChart = ({ days }: { days: DailyUsage[] }) => {
  const t = useTranslate()
  // 补齐缺失的日期，保证横轴连续
  const series = useMemo(() => {
    const byDate = new Map(days.map((d) => [d.date, d]))
    const result: DailyUsage[] = []
    const today = new Date()
    for (let i = TREND_DAYS - 1; i >= 0; i -= 1) {
      const d = new Date(today)
      d.setDate(today.getDate() - i)
      const key = dayKey(d)
      result.push(byDate.get(key) ?? emptyDay(key))
    }
    return result
  }, [days])

  const max = Math.max(1, ...series.map((s) => s.totalTokens))
  // 默认选中最近一天；数据刷新后若选中日不在窗口内则回退
  const [selected, setSelected] = useState(() => series.at(-1)?.date ?? '')
  const active = series.find((s) => s.date === selected) ?? series.at(-1)

  return (
    <div className={styles.trend}>
      <div className={styles.trendTitle}>{t('usageStatsTrend', { days: TREND_DAYS })}</div>
      <div
        className={styles.trendBars}
        role="group"
        aria-label={t('usageStatsTrend', { days: TREND_DAYS })}
      >
        {series.map((point) => {
          const pct = (point.totalTokens / max) * 100
          const isActive = active?.date === point.date
          return (
            <button
              key={point.date}
              type="button"
              className={clsx(styles.trendBar, isActive && styles.trendBarActive)}
              aria-pressed={isActive}
              aria-label={`${point.date}: ${formatTokens(point.totalTokens)} tokens`}
              onClick={() => setSelected(point.date)}
            >
              <span
                className={point.totalTokens > 0 ? styles.trendBarFill : styles.trendBarEmpty}
                style={{ height: `${point.totalTokens > 0 ? Math.max(pct, 4) : 2}%` }}
              />
            </button>
          )
        })}
      </div>
      {active ? (
        <div className={styles.trendDetail}>
          <div className={styles.trendDetailHead}>
            <span className={styles.trendDetailDate}>{active.date.slice(5)}</span>
            <span className={styles.trendDetailCost}>
              {formatAmount(active.cost)}
              <span className={styles.unit}>{t('usageYuan')}</span>
            </span>
          </div>
          <div className={styles.trendDetailMeta}>
            {formatTokens(active.totalTokens)} tokens · {active.requests}
          </div>
          <Breakdown totals={active} />
        </div>
      ) : null}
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
