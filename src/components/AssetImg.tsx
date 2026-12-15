import { useEffect, useRef, useState } from 'react'
import { ImageOff } from 'lucide-react'
import { dropAssetObjectUrl, getAssetObjectUrl, peekAssetObjectUrl } from '@/lib/objectUrlCache'

interface AssetImgProps extends React.ImgHTMLAttributes<HTMLImageElement> {
  assetId: string
  variant?: 'thumb' | 'full'
  fallbackClassName?: string
}

export function AssetImg({
  assetId,
  variant = 'thumb',
  className = '',
  fallbackClassName = '',
  alt = '',
  onError,
  ...rest
}: AssetImgProps) {
  const cachedExact = peekAssetObjectUrl(assetId, variant)
  const cachedThumbFallback =
    !cachedExact && variant === 'full' ? peekAssetObjectUrl(assetId, 'thumb') : null

  const [asyncState, setAsyncState] = useState<{
    id: string
    variant: 'thumb' | 'full'
    url: string | null
    missing: boolean
  }>({
    id: assetId,
    variant,
    url: cachedExact,
    missing: false,
  })
  const [retryCount, setRetryCount] = useState(0)
  const mountedKeyRef = useRef(`${assetId}:${variant}`)
  const currentKey = `${assetId}:${variant}`
  if (mountedKeyRef.current !== currentKey) {
    mountedKeyRef.current = currentKey
    if (retryCount !== 0) setRetryCount(0)
  }

  useEffect(() => {
    const syncHit = peekAssetObjectUrl(assetId, variant)
    if (syncHit) {
      setAsyncState({ id: assetId, variant, url: syncHit, missing: false })
      return
    }
    let alive = true
    const hasThumbPlaceholder = variant === 'full' && !!peekAssetObjectUrl(assetId, 'thumb')
    setAsyncState((prev) => {
      if (prev.id === assetId && prev.url) return prev
      return { id: assetId, variant, url: null, missing: false }
    })
    void getAssetObjectUrl(assetId, variant).then((resolved) => {
      if (!alive) return
      if (!resolved) {
        setAsyncState({ id: assetId, variant, url: null, missing: true })
        return
      }
      if (hasThumbPlaceholder && typeof Image !== 'undefined') {
        const pre = new Image()
        pre.src = resolved
        const commit = () => {
          if (alive) setAsyncState({ id: assetId, variant, url: resolved, missing: false })
        }
        if (typeof pre.decode === 'function') {
          void pre.decode().then(commit, commit)
        } else {
          pre.onload = commit
          pre.onerror = commit
        }
        return
      }
      setAsyncState({ id: assetId, variant, url: resolved, missing: false })
    })
    return () => {
      alive = false
    }
  }, [assetId, variant, retryCount])

  const effectiveUrl =
    cachedExact ||
    (asyncState.id === assetId && asyncState.variant === variant ? asyncState.url : null) ||
    (asyncState.id === assetId ? asyncState.url : null) ||
    cachedThumbFallback
  const isMissing =
    !effectiveUrl && asyncState.id === assetId && asyncState.variant === variant && asyncState.missing

  if (isMissing) {
    return (
      <div
        className={`flex items-center justify-center bg-[var(--surface-2)] text-[var(--fg-subtle)] ${fallbackClassName || className}`}
      >
        <ImageOff className="h-5 w-5" />
      </div>
    )
  }

  if (!effectiveUrl) {
    return (
      <div
        className={`animate-pulse bg-[var(--surface-2)] ${fallbackClassName || className}`}
        aria-hidden="true"
      />
    )
  }

  return (
    <img
      src={effectiveUrl}
      alt={alt}
      className={className}
      loading="lazy"
      onError={(e) => {
        onError?.(e)
        if (retryCount < 1) {
          dropAssetObjectUrl(assetId, variant)
          setAsyncState({ id: assetId, variant, url: null, missing: false })
          setRetryCount((c) => c + 1)
        } else {
          setAsyncState({ id: assetId, variant, url: null, missing: true })
        }
      }}
      {...rest}
    />
  )
}
