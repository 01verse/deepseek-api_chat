import type { ChatModel, MessageUsage } from '../api/types.js'

/**
 * 价目表：单位「元 / 百万 tokens」，与官方定价页一致。
 * 分时定价只为 deepseek 系列引入，空闲时段为高峰时段的一半。
 */
export type PriceTier = {
  /** 命中缓存的输入 */
  cacheHitInput: number
  /** 未命中缓存的输入；含缓存写入 */
  cacheMissInput: number
  /** 输出 */
  output: number
}

export type ModelPrice = {
  peak: PriceTier
  idle: PriceTier
}

/**
 * 官方定价（元 / 百万 tokens）。
 * deepseek-flash 与 deepseek-v4-pro 均按北京时间区分高峰与空闲。
 */
export const PRICES: Record<ChatModel, ModelPrice> = {
  'deepseek-flash': {
    peak: { cacheHitInput: 0.04, cacheMissInput: 2, output: 8 },
    idle: { cacheHitInput: 0.02, cacheMissInput: 1, output: 4 },
  },
  'deepseek-v4-pro': {
    peak: { cacheHitInput: 0.3, cacheMissInput: 9, output: 27 },
    idle: { cacheHitInput: 0.15, cacheMissInput: 4.5, output: 13.5 },
  },
}

/** 未记录模型的旧消息按当前默认模型计价 */
export const DEFAULT_MODEL: ChatModel = 'deepseek-flash'

/**
 * 高峰时段（北京时间）：周一至周五 9:00-12:00、14:00-18:00。
 * 周末与中国法定节假日全天为空闲时段。
 *
 * 这里只按「星期 + 时刻」判断，不内置法定节假日表：节假日表每年变动且需要联网更新，
 * 内置一份很快会过期，反而引入难以察觉的错价。调用方可在节假日通过 idleOverride 强制按空闲价。
 */
export const isPeakHour = (date: Date): boolean => {
  const day = date.getDay()
  if (day === 0 || day === 6) {
    return false
  }
  const hour = date.getHours()
  return (hour >= 9 && hour < 12) || (hour >= 14 && hour < 18)
}

export type UsageSegment = {
  kind: 'cacheHitInput' | 'cacheMissInput' | 'output'
  price: number
  tokens: number
  amount: number
}

export type UsageCost = {
  model: ChatModel
  /** 该费用的计价时段 */
  tier: 'peak' | 'idle'
  /** 各分段明细，金额为 0 的分段不返回 */
  segments: UsageSegment[]
  /** 总计，单位元 */
  total: number
  /** 本轮计入上下文的 token 总量 */
  totalTokens: number
}

const amount = (tokens: number, price: number): number => (tokens * price) / 1_000_000

/**
 * 计算一轮回答的费用。
 *
 * 口径与官方一致：缓存命中与未命中的输入分开计价，缓存写入（cache_creation）按未命中价计入输入；
 * 输出按 output_tokens 计价。
 *
 * 返回 null 表示这条消息没有可用的用量数据（旧消息、请求失败、未完成），此时不应显示资费。
 */
export const computeUsageCost = ({
  usage,
  model,
  createdAt,
  idleOverride,
}: {
  usage?: MessageUsage
  model?: ChatModel | null
  /** 请求发生时刻，用于判断高峰/空闲；缺省按当前时间 */
  createdAt?: number
  /** 强制按空闲价计算，用于已知的法定节假日 */
  idleOverride?: boolean
}): UsageCost | null => {
  if (!usage) {
    return null
  }
  const resolved = model ?? DEFAULT_MODEL
  const price = PRICES[resolved]
  if (!price) {
    return null
  }
  const when = typeof createdAt === 'number' ? new Date(createdAt) : new Date()
  const tier = idleOverride || !isPeakHour(when) ? 'idle' : 'peak'
  const rates = price[tier]

  // 缓存写入部分同样按「未命中输入」计费，与官方账单口径一致
  const cacheMissTokens = usage.input_tokens + (usage.cache_creation_input_tokens ?? 0)
  const cacheHitTokens = usage.cache_read_input_tokens ?? 0
  const outputTokens = usage.output_tokens ?? 0

  const candidates: Omit<UsageSegment, 'amount'>[] = [
    { kind: 'cacheMissInput', price: rates.cacheMissInput, tokens: cacheMissTokens },
    { kind: 'cacheHitInput', price: rates.cacheHitInput, tokens: cacheHitTokens },
    { kind: 'output', price: rates.output, tokens: outputTokens },
  ]
  // 用量为零的分段不展示，避免出现「0 tokens / 0 元」的噪声行
  const segments: UsageSegment[] = candidates
    .filter((segment) => segment.tokens > 0)
    .map((segment) => ({ ...segment, amount: amount(segment.tokens, segment.price) }))

  return {
    model: resolved,
    tier,
    segments,
    total: segments.reduce((sum, segment) => sum + segment.amount, 0),
    totalTokens: cacheMissTokens + cacheHitTokens + outputTokens,
  }
}

/**
 * 金额展示：官方 App 固定 6 位小数（0.000528 元）。
 * 但极小费用四舍五入后会变成 0.000000，此时退化为「< 0.000001」，避免显示成免费。
 */
export const formatAmount = (value: number): string => {
  if (value > 0 && value < 0.0000005) {
    return '<0.000001'
  }
  return value.toFixed(6)
}

/** token 数量带千分位；用于明细里的「用量」 */
export const formatTokens = (value: number): string => Math.round(value).toLocaleString('en-US')

/**
 * 紧凑 token 数量：用于空间有限的位置（会话头部徽标）。
 * 小于 1k 显示原值，1k 以上保留一位小数，100 万以上保留两位小数并带 M。
 */
export const formatCompactTokens = (value: number): string => {
  const n = Math.round(value)
  if (n < 1_000) {
    return String(n)
  }
  if (n < 1_000_000) {
    const k = n / 1_000
    return `${k >= 100 ? Math.round(k) : k.toFixed(1)}k`
  }
  return `${(n / 1_000_000).toFixed(2)}M`
}

/** 单价展示：官方用「2 元 / 百万 tokens」，去掉多余小数 */
export const formatPrice = (value: number): string => String(Number(value.toPrecision(12)))
