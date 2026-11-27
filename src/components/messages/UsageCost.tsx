import clsx from 'clsx'
import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useTranslate } from '../../i18n/index.js'
import { IconCoinsOutline16 } from '../base/icons.js'
import { IconButton } from '../base/IconButton.js'
import {
  computeUsageCost,
  formatAmount,
  formatPrice,
  formatTokens,
  type UsageCost,
  type UsageSegment,
} from '../../services/usage/cost.js'
import type { ChatModel, MessageUsage } from '../../services/api/types.js'
import styles from './UsageCost.module.css'

const segmentKey = {
  cacheMissInput: { name: 'usageSegmentInput', note: 'usageSegmentCacheMiss' },
  cacheHitInput: { name: 'usageSegmentInput', note: 'usageSegmentCacheHit' },
  output: { name: 'usageSegmentOutput', note: null },
} as const

const SegmentRow = ({ segment }: { segment: UsageSegment }) => {
  const t = useTranslate()
  const label = segmentKey[segment.kind]
  return (
    <div className={styles.segment}>
      <div className={styles.segmentName}>
        <span>{t(label.name)}</span>
        {label.note ? <span className={styles.segmentNote}>{t(label.note)}</span> : null}
      </div>
      <dl className={styles.fields}>
        <dt>{t('usageUnitPrice')}</dt>
        <dd>{t('usagePricePerMillion', { price: formatPrice(segment.price) })}</dd>
        <dt>{t('usageTokens')}</dt>
        <dd>{formatTokens(segment.tokens)}</dd>
        <dt>{t('usageAmount')}</dt>
        <dd>{formatAmount(segment.amount)}</dd>
      </dl>
    </div>
  )
}

const CostDetail = ({ cost }: { cost: UsageCost }) => {
  const t = useTranslate()
  return (
    <div className={styles.detail}>
      <div className={styles.headline}>
        <div className={styles.headlineLabel}>
          <IconCoinsOutline16 />
          <span>{t('usageRoundCost')}</span>
        </div>
        <div className={styles.headlineValue}>
          {formatAmount(cost.total)}
          <span className={styles.unit}>{t('usageYuan')}</span>
        </div>
      </div>
      <div className={styles.tierNote}>
        {t(cost.tier === 'peak' ? 'usageTierPeak' : 'usageTierIdle')}
      </div>
      <div className={styles.card}>
        {cost.segments.map((segment) => (
          <SegmentRow key={segment.kind} segment={segment} />
        ))}
      </div>
      <div className={styles.footer}>
        <span className={styles.footerDot} aria-hidden="true" />
        <span>{t('usageContextTokens', { tokens: formatTokens(cost.totalTokens) })}</span>
      </div>
    </div>
  )
}

/**
 * 消息操作栏的资费入口：显示本轮消耗额度。
 * 没有用量数据时按钮禁用并给出提示，避免与「免费」混淆。
 */
export const UsageCostButton = ({
  usage,
  model,
  createdAt,
}: {
  usage?: MessageUsage
  model?: ChatModel | null
  createdAt?: number
}) => {
  const t = useTranslate()
  const [open, setOpen] = useState(false)
  /** 浮层相对按钮的定位；用 fixed 定位以免被消息容器裁剪 */
  const [anchor, setAnchor] = useState<{
    left: number
    top: number
    placement: 'top' | 'bottom'
  } | null>(null)
  const rootRef = useRef<HTMLDivElement>(null)
  const panelRef = useRef<HTMLDivElement>(null)
  const panelId = useId()
  const cost = computeUsageCost({ usage, model, createdAt })

  // 打开后按实际尺寸把浮层夹在视口内：手机上按钮靠左，向左展开会溢出，
  // 所以统一以「按钮 + 浮层」的中点做锚，再按视口左右边界收敛。
  useLayoutEffect(() => {
    if (!open) {
      setAnchor(null)
      return
    }
    const place = () => {
      const button = rootRef.current
      const panel = panelRef.current
      if (!button || !panel) {
        return
      }
      const margin = 12
      const gap = 8
      const rect = button.getBoundingClientRect()
      const width = panel.offsetWidth
      const height = panel.offsetHeight
      const viewportWidth = document.documentElement.clientWidth
      const viewportHeight = document.documentElement.clientHeight

      const minLeft = margin
      const maxLeft = viewportWidth - width - margin
      let left = rect.left - 12
      left = Math.min(Math.max(left, minLeft), Math.max(minLeft, maxLeft))

      // 下方空间不够就翻到上方
      const spaceBelow = viewportHeight - rect.bottom - gap
      const spaceAbove = rect.top - gap
      const placement = spaceBelow >= height || spaceBelow >= spaceAbove ? 'bottom' : 'top'
      const top = placement === 'bottom' ? rect.bottom + gap : rect.top - gap - height

      setAnchor({ left, top, placement })
    }
    place()
    window.addEventListener('resize', place)
    window.addEventListener('scroll', place, true)
    return () => {
      window.removeEventListener('resize', place)
      window.removeEventListener('scroll', place, true)
    }
  }, [open])

  useEffect(() => {
    if (!open) {
      return
    }
    const onPointerDown = (event: MouseEvent) => {
      const target = event.target
      if (target instanceof Node && rootRef.current?.contains(target)) {
        return
      }
      setOpen(false)
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false)
      }
    }
    document.addEventListener('mousedown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('mousedown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [open])

  if (!cost || cost.segments.length === 0) {
    return null
  }

  return (
    <div className={styles.root} ref={rootRef}>
      <IconButton
        icon={<IconCoinsOutline16 />}
        tooltip={t('usageShowCost')}
        tooltipPlacement="bottom"
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        className={clsx(open && styles.buttonActive)}
        onClick={() => setOpen((value) => !value)}
      />
      {open
        ? createPortal(
            <div
              id={panelId}
              ref={panelRef}
              className={styles.panel}
              role="dialog"
              aria-label={t('usageRoundCost')}
              style={{
                left: anchor?.left ?? -9999,
                top: anchor?.top ?? -9999,
                // 首帧还未测量时先隐藏，避免出现在左上角
                visibility: anchor ? 'visible' : 'hidden',
              }}
            >
              <CostDetail cost={cost} />
            </div>,
            document.body
          )
        : null}
    </div>
  )
}
