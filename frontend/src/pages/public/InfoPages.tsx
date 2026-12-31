import { Link } from 'react-router-dom'
import { useLanguage } from '@/contexts/LanguageContext'
import { SHOP_PHONE, SHOP_PHONE_TEL } from '@/lib/stores'

/** Short placeholder policy pages (the wording is the shop's own; expand when ready). */
function InfoPage({ titleKey, bodyKey }: { titleKey: string; bodyKey: string }) {
  const { t } = useLanguage()
  return (
    <div className="max-w-3xl mx-auto px-4 py-10">
      <h1 className="text-2xl font-bold mb-4">{t(titleKey)}</h1>
      <p className="text-muted-foreground leading-relaxed">{t(bodyKey)}</p>
      <p className="text-muted-foreground mt-4">
        {t('legal.questions')} <a href={SHOP_PHONE_TEL} className="underline underline-offset-2">{SHOP_PHONE}</a>
      </p>
    </div>
  )
}

export function PrivacyPage() {
  return <InfoPage titleKey="legal.privacyTitle" bodyKey="legal.privacyBody" />
}

export function TermsPage() {
  return <InfoPage titleKey="legal.termsTitle" bodyKey="legal.termsBody" />
}

export function NotFoundPage() {
  const { t } = useLanguage()
  return (
    <div className="flex flex-col items-center justify-center min-h-[60vh] text-center px-4">
      <h1 className="text-6xl font-bold text-muted-foreground">404</h1>
      <p className="text-muted-foreground mt-2 mb-6">{t('notFound.body')}</p>
      <Link to="/" className="text-primary hover:underline">← {t('notFound.home')}</Link>
    </div>
  )
}
