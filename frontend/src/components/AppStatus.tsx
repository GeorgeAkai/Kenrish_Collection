import { useEffect, useState } from 'react'
import { RefreshCw, WifiOff } from 'lucide-react'
import { useLanguage } from '@/contexts/LanguageContext'
import { applyUpdate, onUpdateReady } from '@/lib/serviceWorker'

/**
 * Small pill at the top of the screen for app-level state:
 * "new version ready" (with a Refresh button) or "you're offline".
 */
export default function AppStatus() {
  const { t } = useLanguage()
  const [updateReady, setUpdateReady] = useState(false)
  const [offline, setOffline] = useState(() => typeof navigator !== 'undefined' && !navigator.onLine)

  useEffect(() => onUpdateReady(w => setUpdateReady(!!w)), [])

  useEffect(() => {
    const on = () => setOffline(false)
    const off = () => setOffline(true)
    window.addEventListener('online', on)
    window.addEventListener('offline', off)
    return () => { window.removeEventListener('online', on); window.removeEventListener('offline', off) }
  }, [])

  if (!updateReady && !offline) return null

  return (
    <div
      role="status"
      className="fixed left-1/2 -translate-x-1/2 z-[90] top-[calc(env(safe-area-inset-top)+0.5rem)] w-max max-w-[calc(100vw-1.5rem)]
        flex items-center gap-2.5 pl-4 pr-1.5 py-1.5 rounded-full bg-inverse text-inverse-foreground shadow-2xl text-sm animate-in fade-in slide-in-from-top-2"
    >
      {offline ? (
        <>
          <WifiOff size={15} className="shrink-0" />
          <span className="pr-2.5 py-1 leading-snug">{t('app.offline')}</span>
        </>
      ) : (
        <>
          <RefreshCw size={15} className="shrink-0" />
          <span className="leading-snug">{t('app.updateReady')}</span>
          <button
            onClick={applyUpdate}
            className="h-8 px-3.5 rounded-full bg-primary text-primary-foreground text-[13px] font-semibold hover:opacity-90"
          >
            {t('app.updateCta')}
          </button>
        </>
      )}
    </div>
  )
}
