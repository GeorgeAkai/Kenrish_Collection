import { useLanguage } from '@/contexts/LanguageContext'

/** Centered spinner shown while a lazily loaded page downloads. */
export default function PageSpinner() {
  const { t } = useLanguage()
  return (
    <div className="flex items-center justify-center min-h-[50vh]" role="status" aria-label={t('common.loading')}>
      <div className="w-8 h-8 border-2 border-primary/30 border-t-primary rounded-full animate-spin" />
    </div>
  )
}
