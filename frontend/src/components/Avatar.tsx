import { useEffect, useState } from 'react'
import { api } from '../api'
import { avatarColor, avatarInitial } from '../utils'

interface AvatarProps {
  name: string
  uid?: string | null
  qq?: string | null
  isGroup?: boolean
  size?: number
  className?: string
  round?: boolean
}

export function Avatar({
  name,
  uid,
  qq,
  isGroup = false,
  size = 36,
  className = '',
  round = true,
}: AvatarProps) {
  // 0 = local cache (/api/media/avatar), 1 = public QQ avatar (qlogo.cn), 2 = default monogram
  const [stage, setStage] = useState<0 | 1 | 2>(uid || qq ? 0 : 2)

  useEffect(() => {
    setStage(uid || qq ? 0 : 2)
  }, [uid, qq, isGroup])

  const radius = round ? 'rounded-full' : 'rounded-lg'

  let src: string | null = null
  if (stage === 0 && (uid || qq)) {
    src = api.avatarUrl(uid, qq, isGroup)
  } else if (stage === 1 && qq && /^\d+$/.test(qq)) {
    src = isGroup
      ? `https://p.qlogo.cn/gh/${qq}/${qq}/100/`
      : `https://q1.qlogo.cn/g?b=qq&nk=${qq}&s=100`
  }

  if (src) {
    return (
      <img
        src={src}
        alt={name}
        width={size}
        height={size}
        loading="lazy"
        referrerPolicy="no-referrer"
        onError={() => setStage((s) => (s === 0 && qq && /^\d+$/.test(qq) ? 1 : 2))}
        style={{ width: size, height: size }}
        className={`${radius} object-cover shrink-0 select-none bg-black/5 ${className}`}
      />
    )
  }

  return (
    <div
      style={{
        width: size,
        height: size,
        backgroundColor: avatarColor(uid || qq || name || 'qq'),
        fontSize: Math.max(12, Math.round(size * 0.4)),
      }}
      className={`${radius} shrink-0 flex items-center justify-center text-white font-semibold select-none ${className}`}
      title={name}
    >
      {avatarInitial(name)}
    </div>
  )
}
