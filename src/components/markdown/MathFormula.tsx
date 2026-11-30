import { memo, useEffect, useMemo, useRef, useState } from 'react'
import { useLazyVisible } from '../base/lazyVisible.js'
import { ensureKatex, type Katex } from '../../services/markdown/katex.js'

/** renderToString 外层包裹的标签，组件自己渲染外层，这里切掉 */
const KATEX_WRAPPER = {
  inline: ['<span class="katex">', '</span>'],
  display: ['<span class="katex-display"><span class="katex">', '</span></span>'],
} as const

type MathHtmlResult = {
  html: string
  renderMode: 'katex' | 'fallback'
}

const noop = () => {}

/**
 * KaTeX 渲染公式；出错时保留上次成功的结果（流式中公式未写完），没有则展示原文。
 * 未进入视口时跳过排版，直接展示原文：长会话里公式多时首帧不必逐个同步排版。
 */
const useMathHtml = (input: string, isInline: boolean, visible: boolean): MathHtmlResult => {
  const previousResultRef = useRef<MathHtmlResult | null>(null)
  const katexRef = useRef(ensureKatex())
  const [katex, setKatex] = useState<Katex | null>(
    katexRef.current instanceof Promise ? null : katexRef.current
  )

  useEffect(() => {
    if (katexRef.current instanceof Promise) {
      katexRef.current.then(setKatex, noop)
    }
  }, [])

  return useMemo((): MathHtmlResult => {
    if (!katex || !visible) {
      return { html: input, renderMode: 'fallback' }
    }
    try {
      const [prefix, suffix] = KATEX_WRAPPER[isInline ? 'inline' : 'display']
      const html = katex
        .renderToString(input, { throwOnError: true, strict: false, displayMode: !isInline })
        .slice(prefix.length, -suffix.length)
      const result = { html, renderMode: 'katex' } as const
      previousResultRef.current = result
      return result
    } catch {
      return previousResultRef.current ?? { html: input, renderMode: 'fallback' }
    }
  }, [input, isInline, katex, visible])
}

export const MathBlock = memo(function MathBlock({ value }: { value: string }) {
  const { ref, visible } = useLazyVisible()
  const { html, renderMode } = useMathHtml(value, false, visible)
  if (renderMode === 'fallback') {
    return (
      <p className="ds-markdown-paragraph" ref={ref}>
        {html}
      </p>
    )
  }
  return (
    <span className="katex-display ds-markdown-math" ref={ref}>
      <span className="katex" dangerouslySetInnerHTML={{ __html: html }}></span>
    </span>
  )
})

export const InlineMath = memo(function InlineMath({ value }: { value: string }) {
  const { ref, visible } = useLazyVisible()
  const { html, renderMode } = useMathHtml(value, true, visible)
  if (renderMode === 'fallback') {
    return <span ref={ref}>{html}</span>
  }
  return <span className="katex" ref={ref} dangerouslySetInnerHTML={{ __html: html }}></span>
})
