import { useState, type FormEvent } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { returnPath } from '@/lib/loginRedirect'
import { useAuth } from '@/contexts/AuthContext'
import { useLanguage } from '@/contexts/LanguageContext'
import api from '@/lib/axios'
import { Eye, EyeOff, CheckCircle2 } from 'lucide-react'
import { LOGO_URL } from '@/lib/brand'

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/

/** Server messages we know, mapped to translated text; anything else is shown as sent. */
function translateServerError(field: string, message: string, t: (k: string) => string) {
  if (field === 'username' && /already exists/i.test(message)) return t('signup.usernameTaken')
  if (field === 'email' && /already/i.test(message)) return t('signup.emailTaken')
  if (field === 'email' && /disposable/i.test(message)) return t('signup.emailDisposable')
  if (field === 'email' && /valid email/i.test(message)) return t('signup.emailInvalid')
  return message
}

export default function SignupPage() {
  const { login } = useAuth()
  const { t } = useLanguage()
  const navigate = useNavigate()
  const location = useLocation()

  const [form, setForm] = useState({ username: '', email: '', password: '', confirm: '' })
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [loading, setLoading] = useState(false)
  const [showPw, setShowPw] = useState(false)

  const pwStrength = form.password.length >= 12 ? 3 : form.password.length >= 8 ? 2 : form.password.length >= 4 ? 1 : 0
  const strengthLabel = ['', t('signup.weak'), t('signup.fair'), t('signup.strong')][pwStrength]
  const strengthColor = ['', 'bg-red-400', 'bg-amber-400', 'bg-green-500'][pwStrength]

  function validate() {
    const e: Record<string, string> = {}
    if (!form.username.trim()) e.username = t('signup.usernameRequired')
    if (!form.email.trim()) {
      e.email = t('signup.emailRequired')
    } else if (!EMAIL_RE.test(form.email.trim())) {
      e.email = t('signup.emailInvalid')
    }
    if (form.password.length < 8) e.password = t('auth.passwordMin')
    if (form.password !== form.confirm) e.confirm = t('auth.passwordMismatch')
    return e
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    const errs = validate()
    if (Object.keys(errs).length) { setErrors(errs); return }
    setErrors({})
    setLoading(true)
    try {
      const { data } = await api.post('/auth/register/', {
        username: form.username,
        email: form.email,
        password: form.password,
      })
      login(data.user, data.access, data.refresh)
      navigate(returnPath(location.state) ?? '/', { replace: true })
    } catch (err: unknown) {
      const response = (err as { response?: { status?: number; data?: Record<string, string[]> } }).response
      if (response?.status === 429) {
        setErrors({ general: t('auth.tooMany') })
      } else if (response?.data && typeof response.data === 'object') {
        const mapped: Record<string, string> = {}
        for (const [k, v] of Object.entries(response.data)) {
          mapped[k] = translateServerError(k, Array.isArray(v) ? v[0] : String(v), t)
        }
        setErrors(mapped)
      } else {
        setErrors({ general: t('signup.failed') })
      }
    } finally {
      setLoading(false)
    }
  }

  const fieldError = (name: string) => errors[name] && (
    <p id={`signup-${name}-error`} className="text-xs text-destructive mt-1">{errors[name]}</p>
  )
  const describedBy = (name: string) => (errors[name] ? `signup-${name}-error` : undefined)
  const required = <span className="text-danger" aria-hidden="true">*</span>

  return (
    <div className="min-h-[85vh] flex items-center justify-center px-4 py-12">
      <div className="w-full max-w-sm">
        <div className="text-center mb-8">
          <div className="mb-4">
            <img src={LOGO_URL} alt="Kenrish Collection" className="h-24 w-auto object-contain mx-auto" />
          </div>
          <h1 className="text-2xl font-bold">{t('signup.title')}</h1>
          <p className="text-muted-foreground text-sm mt-1">{t('signup.subtitle')}</p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4" noValidate>
          <div>
            <label htmlFor="signup-username" className="block text-sm font-medium mb-1.5">{t('signup.username')} {required}</label>
            <input id="signup-username" type="text" required autoComplete="username" autoCapitalize="none"
              className={`input-field ${errors.username ? 'border-destructive' : ''}`}
              aria-invalid={!!errors.username} aria-describedby={describedBy('username')}
              value={form.username} onChange={e => setForm(f => ({ ...f, username: e.target.value }))}
              placeholder="your_username" />
            {fieldError('username')}
          </div>

          <div>
            <label htmlFor="signup-email" className="block text-sm font-medium mb-1.5">{t('signup.email')} {required}</label>
            <input id="signup-email" type="email" required autoComplete="email" inputMode="email"
              className={`input-field ${errors.email ? 'border-destructive' : ''}`}
              aria-invalid={!!errors.email} aria-describedby={describedBy('email')}
              value={form.email} onChange={e => setForm(f => ({ ...f, email: e.target.value }))}
              placeholder="you@example.com" />
            {fieldError('email')}
          </div>

          <div>
            <label htmlFor="signup-password" className="block text-sm font-medium mb-1.5">{t('signup.password')} {required}</label>
            <div className="relative">
              <input id="signup-password" type={showPw ? 'text' : 'password'} required autoComplete="new-password"
                className={`input-field pr-11 ${errors.password ? 'border-destructive' : ''}`}
                aria-invalid={!!errors.password} aria-describedby={describedBy('password')}
                value={form.password} onChange={e => setForm(f => ({ ...f, password: e.target.value }))}
                placeholder="••••••••" />
              <button type="button" onClick={() => setShowPw(s => !s)}
                aria-label={showPw ? t('auth.hidePassword') : t('auth.showPassword')}
                className="absolute right-1 top-1/2 -translate-y-1/2 w-9 h-9 flex items-center justify-center text-muted-foreground hover:text-foreground">
                {showPw ? <EyeOff size={16} /> : <Eye size={16} />}
              </button>
            </div>
            {form.password && (
              <div className="mt-1.5 flex items-center gap-2">
                <div className="flex-1 h-1 rounded-full bg-muted overflow-hidden">
                  <div className={`h-full rounded-full transition-all ${strengthColor}`}
                    style={{ width: `${(pwStrength / 3) * 100}%` }} />
                </div>
                <span className="text-xs text-muted-foreground">{strengthLabel}</span>
              </div>
            )}
            {fieldError('password')}
          </div>

          <div>
            <label htmlFor="signup-confirm" className="block text-sm font-medium mb-1.5">{t('auth.confirmPasswordShort')} {required}</label>
            <div className="relative">
              <input id="signup-confirm" type={showPw ? 'text' : 'password'} required autoComplete="new-password"
                className={`input-field pr-10 ${errors.confirm ? 'border-destructive' : ''}`}
                aria-invalid={!!errors.confirm} aria-describedby={describedBy('confirm')}
                value={form.confirm} onChange={e => setForm(f => ({ ...f, confirm: e.target.value }))}
                placeholder="••••••••" />
              {form.confirm && form.confirm === form.password && (
                <CheckCircle2 size={15} className="absolute right-3 top-1/2 -translate-y-1/2 text-green-500" aria-hidden="true" />
              )}
            </div>
            {fieldError('confirm')}
          </div>

          {(errors.general || errors.detail || errors.non_field_errors) && (
            <div role="alert" className="bg-destructive/10 border border-destructive/20 rounded-xl px-4 py-3 text-sm text-destructive">
              {errors.general || errors.detail || errors.non_field_errors}
            </div>
          )}

          <button type="submit" disabled={loading}
            className="w-full h-11 bg-primary text-primary-foreground rounded-xl text-sm font-semibold hover:opacity-90 disabled:opacity-60 transition-all active:scale-[0.99]">
            {loading ? t('signup.creating') : t('signup.create')}
          </button>
        </form>

        <p className="text-center text-sm text-muted-foreground mt-6">
          {t('signup.haveAccount')}{' '}
          <Link to="/login" state={location.state} className="text-primary hover:underline font-medium underline-offset-2">{t('auth.signIn')}</Link>
        </p>
      </div>
    </div>
  )
}
