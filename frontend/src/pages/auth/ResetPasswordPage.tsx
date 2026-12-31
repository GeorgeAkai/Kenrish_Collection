import { useState, type FormEvent } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Eye, EyeOff, CheckCircle2, LinkIcon } from 'lucide-react'
import api from '@/lib/axios'
import { useLanguage } from '@/contexts/LanguageContext'

const MIN_LENGTH = 8

/** Step 2 of "forgot password": the emailed link lands here (?uid=…&token=…). */
export default function ResetPasswordPage() {
  const { t } = useLanguage()
  const [params] = useSearchParams()
  const uid = params.get('uid') ?? ''
  const token = params.get('token') ?? ''

  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [show, setShow] = useState(false)
  const [saving, setSaving] = useState(false)
  const [done, setDone] = useState(false)
  const [linkInvalid, setLinkInvalid] = useState(!uid || !token)
  const [error, setError] = useState('')

  const tooShort = password.length > 0 && password.length < MIN_LENGTH
  const mismatch = confirm.length > 0 && confirm !== password

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (password.length < MIN_LENGTH || password !== confirm) return
    setSaving(true)
    setError('')
    try {
      await api.post('/auth/password-reset/confirm/', { uid, token, new_password: password })
      setDone(true)
    } catch (err: unknown) {
      const res = (err as { response?: { status?: number; data?: { error?: string } } }).response
      if (res?.status === 429) setError(t('auth.tooMany'))
      else if (res?.status === 400 && /link/i.test(res.data?.error ?? '')) setLinkInvalid(true)
      else setError(res?.data?.error ?? t('auth.genericError'))
    } finally {
      setSaving(false)
    }
  }

  const shell = (children: React.ReactNode) => (
    <div className="min-h-[70vh] flex items-center justify-center px-4 py-12">
      <div className="w-full max-w-sm">{children}</div>
    </div>
  )

  if (done) return shell(
    <div className="text-center" role="status">
      <div className="w-14 h-14 rounded-full bg-success-tint text-success flex items-center justify-center mx-auto mb-4">
        <CheckCircle2 size={26} />
      </div>
      <h1 className="text-2xl font-bold mb-2">{t('auth.resetDone')}</h1>
      <p className="text-sm text-muted-foreground mb-6">{t('auth.resetDoneBody')}</p>
      <Link to="/login" replace className="inline-flex h-11 px-8 items-center rounded-xl bg-primary text-primary-foreground text-sm font-semibold hover:opacity-90">
        {t('auth.signIn')}
      </Link>
    </div>,
  )

  if (linkInvalid) return shell(
    <div className="text-center" role="alert">
      <div className="w-14 h-14 rounded-full bg-danger-tint text-danger flex items-center justify-center mx-auto mb-4">
        <LinkIcon size={24} />
      </div>
      <h1 className="text-xl font-bold mb-6">{t('auth.linkInvalid')}</h1>
      <Link to="/forgot-password" replace className="inline-flex h-11 px-6 items-center rounded-xl bg-primary text-primary-foreground text-sm font-semibold hover:opacity-90">
        {t('auth.requestNew')}
      </Link>
    </div>,
  )

  return shell(
    <>
      <h1 className="text-2xl font-bold text-center mb-8">{t('auth.newPasswordTitle')}</h1>
      <form onSubmit={submit} className="space-y-4" noValidate>
        <div>
          <label htmlFor="new-password" className="block text-sm font-medium mb-1.5">{t('auth.newPassword')}</label>
          <div className="relative">
            <input
              id="new-password"
              type={show ? 'text' : 'password'}
              autoComplete="new-password"
              autoFocus
              className="input-field pr-11"
              value={password}
              onChange={e => setPassword(e.target.value)}
              aria-describedby="new-password-hint"
              aria-invalid={tooShort}
            />
            <button
              type="button"
              onClick={() => setShow(s => !s)}
              aria-label={show ? t('auth.hidePassword') : t('auth.showPassword')}
              className="absolute right-1 top-1/2 -translate-y-1/2 w-9 h-9 flex items-center justify-center text-muted-foreground hover:text-foreground"
            >
              {show ? <EyeOff size={16} /> : <Eye size={16} />}
            </button>
          </div>
          <p id="new-password-hint" className={`text-xs mt-1.5 ${tooShort ? 'text-danger' : 'text-muted-foreground'}`}>{t('auth.passwordMin')}</p>
        </div>
        <div>
          <label htmlFor="confirm-password" className="block text-sm font-medium mb-1.5">{t('auth.confirmPassword')}</label>
          <input
            id="confirm-password"
            type={show ? 'text' : 'password'}
            autoComplete="new-password"
            className="input-field"
            value={confirm}
            onChange={e => setConfirm(e.target.value)}
            aria-invalid={mismatch}
            aria-describedby={mismatch ? 'confirm-password-error' : undefined}
          />
          {mismatch && <p id="confirm-password-error" className="text-xs mt-1.5 text-danger">{t('auth.passwordMismatch')}</p>}
        </div>
        {error && (
          <div role="alert" className="bg-destructive/10 border border-destructive/20 rounded-xl px-4 py-3 text-sm text-destructive">{error}</div>
        )}
        <button
          type="submit"
          disabled={saving || password.length < MIN_LENGTH || password !== confirm}
          className="w-full h-11 bg-primary text-primary-foreground rounded-xl text-sm font-semibold hover:opacity-90 disabled:opacity-60 transition-all"
        >
          {saving ? t('auth.saving') : t('auth.savePassword')}
        </button>
      </form>
    </>,
  )
}
