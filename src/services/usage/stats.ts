import type { ChatModel, MessageUsage } from '../api/types.js'
import type { Session } from '../chat/types.js'
import { computeUsageCost, DEFAULT_MODEL } from './cost.js'

/**
 * 用量汇总。口径与单轮资费一致：
 * - 输入按「缓存命中 / 缓存未命中（含缓存写入）」分开累计；
 * - 金额复用 computeUsageCost，按每条消息发生时刻判断高峰/空闲价。
 *
 * 统计包含会话里的全部助手消息（含重新生成留下的旧版本），反映真实花费，
 * 而不只是当前显示分支——被覆盖的回答同样产生过计费请求。
 */
export type UsageTotals = {
  /** 缓存未命中的输入 token（含缓存写入） */
  cacheMissInput: number
  /** 缓存命中的输入 token */
  cacheHitInput: number
  /** 输出 token */
  output: number
  /** 以上三项之和 */
  totalTokens: number
  /** 估算金额，单位元 */
  cost: number
  /** 计入统计的助手消息条数（有 usage 的请求数） */
  requests: number
}

export type ModelUsage = UsageTotals & { model: ChatModel }

export type DailyUsage = UsageTotals & {
  /** 本地时区的 YYYY-MM-DD */
  date: string
}

export type SessionUsage = UsageTotals & {
  id: string
  title: string
  updatedAt: number
}

export type UsageStats = {
  total: UsageTotals
  byModel: ModelUsage[]
  byDay: DailyUsage[]
  sessions: SessionUsage[]
}

const emptyTotals = (): UsageTotals => ({
  cacheMissInput: 0,
  cacheHitInput: 0,
  output: 0,
  totalTokens: 0,
  cost: 0,
  requests: 0,
})

const addUsage = (totals: UsageTotals, usage: MessageUsage, cost: number) => {
  const cacheMiss = usage.input_tokens + (usage.cache_creation_input_tokens ?? 0)
  const cacheHit = usage.cache_read_input_tokens ?? 0
  const output = usage.output_tokens ?? 0
  totals.cacheMissInput += cacheMiss
  totals.cacheHitInput += cacheHit
  totals.output += output
  totals.totalTokens += cacheMiss + cacheHit + output
  totals.cost += cost
  totals.requests += 1
}

/** 本地时区的日期键 YYYY-MM-DD（按用户所在时区分天，与官方账单展示一致） */
const dateKey = (time: number): string => {
  const d = new Date(time)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

/** 单条助手消息的用量与费用；没有 usage 时返回 null */
const messageCost = (message: Extract<Session['messages'][number], { role: 'assistant' }>) => {
  const usage = message.usage
  if (!usage) {
    return null
  }
  const cost = computeUsageCost({ usage, model: message.model, createdAt: message.createdAt })
  return { usage, cost: cost?.total ?? 0 }
}

/**
 * 汇总单个会话。传入完整会话对象（含全部分支），因此统计的是该会话真实产生的全部用量。
 */
export const summarizeSession = (session: Session): SessionUsage => {
  const totals = emptyTotals()
  for (const message of session.messages) {
    if (message.role !== 'assistant') {
      continue
    }
    const entry = messageCost(message)
    if (entry) {
      addUsage(totals, entry.usage, entry.cost)
    }
  }
  return {
    ...totals,
    id: session.id,
    title: session.title,
    updatedAt: session.updatedAt,
  }
}

/** 单条消息的 token 合计：输入（含缓存写入与命中）+ 输出 */
const messageTokens = (usage: MessageUsage): number =>
  usage.input_tokens +
  (usage.cache_creation_input_tokens ?? 0) +
  (usage.cache_read_input_tokens ?? 0) +
  (usage.output_tokens ?? 0)

/**
 * 按消息对象身份缓存单条 token 合计。
 * 徽标随流式增量重算，长会话里每次都要遍历全部消息；而流式只替换当前回复对象，
 * 其余消息对象不变，命中缓存后每次重算只剩当前一条需要计算。WeakMap 不阻止旧消息回收。
 */
const tokenCache = new WeakMap<object, number>()

/**
 * 单个会话的 token 合计（不做计价），用于会话头部的轻量徽标。
 * 只累加 usage，开销远小于含计价的 summarizeSession。
 */
export const sumSessionTokens = (session: Session): number => {
  let total = 0
  for (const message of session.messages) {
    if (message.role !== 'assistant' || !message.usage) {
      continue
    }
    const cached = tokenCache.get(message)
    if (cached !== undefined) {
      total += cached
      continue
    }
    const tokens = messageTokens(message.usage)
    tokenCache.set(message, tokens)
    total += tokens
  }
  return total
}

/** 汇总全部会话：总计、按模型、按天、按会话。 */
export const aggregateUsage = (sessions: Session[]): UsageStats => {
  const total = emptyTotals()
  const modelMap = new Map<ChatModel, ModelUsage>()
  const dayMap = new Map<string, DailyUsage>()
  const sessionList: SessionUsage[] = []

  for (const session of sessions) {
    const sessionTotals = emptyTotals()
    for (const message of session.messages) {
      if (message.role !== 'assistant') {
        continue
      }
      const entry = messageCost(message)
      if (!entry) {
        continue
      }
      const { usage, cost } = entry
      addUsage(sessionTotals, usage, cost)
      addUsage(total, usage, cost)

      const model = message.model ?? DEFAULT_MODEL
      const modelUsage = modelMap.get(model) ?? { ...emptyTotals(), model }
      addUsage(modelUsage, usage, cost)
      modelMap.set(model, modelUsage)

      const key = dateKey(message.createdAt)
      const dayUsage = dayMap.get(key) ?? { ...emptyTotals(), date: key }
      addUsage(dayUsage, usage, cost)
      dayMap.set(key, dayUsage)
    }
    if (sessionTotals.requests > 0) {
      sessionList.push({
        ...sessionTotals,
        id: session.id,
        title: session.title,
        updatedAt: session.updatedAt,
      })
    }
  }

  return {
    total,
    byModel: [...modelMap.values()].sort((a, b) => b.cost - a.cost),
    byDay: [...dayMap.values()].sort((a, b) => a.date.localeCompare(b.date)),
    sessions: sessionList.sort((a, b) => b.cost - a.cost),
  }
}
