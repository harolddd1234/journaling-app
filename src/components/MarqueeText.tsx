import { useEffect, useRef, useState } from 'react'

interface MarqueeTextProps {
  text: string
  className?: string
}

// 標準的なシームレスループよりやや遅め(UI/UXレビューで「動きがハイライト
// 入力欄より目を引く可能性」と指摘され、2026-09-15ユーザー確認により低速側
// に倒した)。
const MARQUEE_SPEED_PX_PER_SEC = 30
// 複製したコピー同士の間隔(px)。tailwindのmr-8(2rem/32px)と対応させる。
const MARQUEE_GAP_PX = 32

// 1行に収まる間は現行どおりtruncate(省略記号)で静止表示し、収まらない時だけ
// シームレスループでスクロールする(UI/UXレビュー: 常時アニメーションさせる
// と「最小限の見た目」という既存の設計意図を損なうため)。
export function MarqueeText({ text, className = '' }: MarqueeTextProps) {
  const containerRef = useRef<HTMLDivElement>(null)
  const measureRef = useRef<HTMLSpanElement>(null)
  const [overflowing, setOverflowing] = useState(false)
  const [duration, setDuration] = useState(0)

  useEffect(() => {
    const container = containerRef.current
    const measure = measureRef.current
    if (!container || !measure) return

    function check() {
      if (!container || !measure) return
      const width = measure.scrollWidth
      const over = width > container.clientWidth
      setOverflowing(over)
      if (over) setDuration((width + MARQUEE_GAP_PX) / MARQUEE_SPEED_PX_PER_SEC)
    }

    check()
    // コンテナ幅の変化(画面回転・レイアウト変更)や文言自体の変化に追従する。
    const observer = new ResizeObserver(check)
    observer.observe(container)
    return () => observer.disconnect()
  }, [text])

  return (
    <div
      ref={containerRef}
      className={`relative overflow-hidden ${
        overflowing ? '[mask-image:linear-gradient(to_right,transparent,black_16px,black_calc(100%-16px),transparent)]' : ''
      } ${className}`}
    >
      {/* 常時マウントしておく計測専用の非表示要素。表示切り替え(truncate⇄
          マーキー)の影響を受けずにテキストの自然幅を測るためのもの。 */}
      <span ref={measureRef} className="invisible absolute whitespace-nowrap" aria-hidden="true">
        {text}
      </span>
      {overflowing ? (
        <div className="flex w-max animate-marquee" style={{ animationDuration: `${duration}s` }}>
          <span className="mr-8 shrink-0 whitespace-nowrap">{text}</span>
          {/* スクリーンリーダーが同じ文言を2回読み上げないよう複製側は隠す。 */}
          <span aria-hidden="true" className="mr-8 shrink-0 whitespace-nowrap">
            {text}
          </span>
        </div>
      ) : (
        <span className="block truncate">{text}</span>
      )}
    </div>
  )
}
