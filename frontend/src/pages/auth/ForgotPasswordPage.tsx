import { useState, type FormEvent } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { MailCheck, KeyRound } from 'lucide-react'
import api from '@/lib/axios'
import { useLanguage } from '@/contexts/LanguageContext'
import { SHOP_PHONE, SHOP_PHONE_TEL } from '@/lib/stores'

/** Step 1 of "forgot password": ask for the account, email a reset link. */
export default function ForgotPasswordPage() {
  const { t } = useLanguage()
  const location = useLocation()
  // Prefilled from whatever was typed on the sign-in page.
  const [identifier, setIdentifier] = useState(
    () => (location.state as { identifier?: string } | null)?.identifier ?? '',
  )
  const [sending, setSending] = useState(false)
  const [sent, setSent] = useState(false)
  const [error, setError] = useState('')
  // Translated sentence with the phone number turned into a tap-to-call link.
  const [helpBefore, helpAfter = ''] = t('auth.noEmailHelp', { phone: '\u0000' }).split('\u0000')

  async function submit(e: FormEvent) {
    e.preventDefault()
    setSending(true)
    setError('')
    try {
      await api.post('/auth/password-reset/request/', { identifier: identifier.trim() })
      setSent(true)
    } catch (err: unknown) {
      const status = (err as { response?: { status?: number } }).response?.status
      setError(t(status === 429 ? 'auth.tooMany' : 'auth.genericError'))
    } finally {
      setSending(false)
    }
  }

  return (
    <div className="min-h-[70vh] flex items-center justify-center px-4 py-12">
      <div className="w-full max-w-sm">
        {sent ? (
          <div className="text-center" role="status">
            <div className="w-14 h-14 rounded-full bg-success-tint text-success flex items-center justify-center mx-auto mb-4">
              <MailCheck size={26} />
            </div>
            <h1 className="text-2xl font-bold mb-2">{t('auth.checkEmail')}</h1>
            <p className="text-sm text-muted-foreground leading-relaxed mb-6">{t('auth.checkEmailBody')}</p>
            <Link to="/login" className="inline-flex h-11 px-6 items-center rounded-xl bg-primary text-primary-foreground text-sm font-semibold hover:opacity-90">
              {t('auth.backToSignIn')}
            </Link>
          </div>
        ) : (
          <>
            <div className="text-center mb-8">
              <div className="w-14 h-14 rounded-full bg-gold-tint text-gold-ink flex items-center justify-center mx-auto mb-4">
                <KeyRound size={24} />
              </div>
              <h1 className="text-2xl font-bold">{t('auth.forgotTitle')}</h1>
              <p className="text-muted-foreground text-sm mt-2 leading-relaxed">{t('auth.forgotBody')}</p>
            </div>
            <form onSubmit={submit} className="space-y-4">
              <div>
                <label htmlFor="reset-identifier" className="block text-sm font-medium mb-1.5">{t('auth.identifier')}</label>
                <input
                  id="reset-identifier"
                  type="text"
                  required
                  autoComplete="username"
                  autoFocus
                  className="input-field"
                  value={identifier}
                  onChange={e => setIdentifier(e.target.value)}
                  placeholder="you@example.com"
                />
              </div>
              {error && (
                <div role="alert" className="bg-destructive/10 border border-destructive/20 rounded-xl px-4 py-3 text-sm text-destructive">{error}</div>
              )}
              <button
                type="submit"
                disabled={sending || !identifier.trim()}
                className="w-full h-11 bg-primary text-primary-foreground rounded-xl text-sm font-semibold hover:opacity-90 disabled:opacity-60 transition-all"
              >
                {sending ? t('auth.sending') : t('auth.sendLink')}
              </button>
            </form>
            <p className="text-center text-sm mt-6">
              <Link to="/login" className="text-primary hover:underline font-medium underline-offset-2">{t('auth.backToSignIn')}</Link>
            </p>
            <p className="text-center text-xs text-muted-foreground mt-4 leading-relaxed">
              {helpBefore}
              <a href={SHOP_PHONE_TEL} className="underline underline-offset-2">{SHOP_PHONE}</a>
              {helpAfter}
            </p>
          </>
        )}
      </div>
    </div>
  )
}
