import { useEffect, useState } from 'react'

/**
 * 元素进入视口（含 rootMargin 预留区）后返回 visible，一旦可见就保持为 true。
 *
 * 离屏消息被 content-visibility 跳过渲染时不产生布局几何，观察器会一直保持 false，
 * 因此可以把代码高亮、公式排版、图表绘制这些昂贵计算推迟到真正要显示的时候。
 * ref 是回调形式：占位元素与最终元素类型不同时可以挂到各自实际渲染的节点上。
 */
export const useLazyVisible = (rootMargin = '400px') => {
  const [node, setNode] = useState<Element | null>(null)
  const [visible, setVisible] = useState(false)

  useEffect(() => {
    if (!node || visible) {
      return
    }
    // 不支持 IntersectionObserver 时直接按可见处理，保持原有行为。
    if (typeof IntersectionObserver === 'undefined') {
      setVisible(true)
      return
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setVisible(true)
        }
      },
      { rootMargin }
    )
    observer.observe(node)
    return () => observer.disconnect()
  }, [node, rootMargin, visible])

  return { ref: setNode, visible }
}
