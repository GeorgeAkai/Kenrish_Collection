import { useState, type FormEvent } from 'react'
import { Link, useNavigate, useLocation } from 'react-router-dom'
import { useAuth } from '@/contexts/AuthContext'
import api from '@/lib/axios'
import { Eye, EyeOff, Sparkles } from 'lucide-react'
import { LOGO_URL } from '@/lib/brand'
import { returnPath } from '@/lib/loginRedirect'
import { useLanguage } from '@/contexts/LanguageContext'

export default function LoginPage() {
  const { login } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()
  const { t } = useLanguage()
  // Where the customer was before being sent here (see lib/loginRedirect).
  const from = returnPath(location.state)

  const [form, setForm] = useState({ username: '', password: '' })
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const [showPw, setShowPw] = useState(false)

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    setError('')
    setLoading(true)
    try {
      const { data } = await api.post('/auth/login/', form)
      const me = await api.get('/auth/me/', {
        headers: { Authorization: `Bearer ${data.access}` },
      })
      login(me.data, data.access, data.refresh)
      navigate(from ?? (me.data.is_staff ? '/admin' : '/'), { replace: true })
    } catch (err: unknown) {
      const status = (err as { response?: { status?: number } }).response?.status
      setError(t(status === 429 ? 'auth.tooMany' : status === 401 ? 'login.invalid' : 'auth.genericError'))
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="min-h-[80vh] flex">
      {/* Left decorative panel, hidden on small screens */}
      <div className="hidden lg:flex w-1/2 bg-primary items-center justify-center relative overflow-hidden">
        <div className="relative text-center text-primary-foreground px-12">
          <Sparkles size={40} className="text-primary-foreground/80 mx-auto mb-6" />
          <h2 className="text-3xl font-bold mb-3 font-heading">{t('login.welcome')}</h2>
          <p className="text-primary-foreground/70 text-sm leading-relaxed">{t('login.welcomeBody')}</p>
        </div>
      </div>

      {/* Right form */}
      <div className="flex-1 flex items-center justify-center px-4 py-12">
        <div className="w-full max-w-sm">
          <div className="text-center mb-8">
            <div className="mb-4">
              <img src={LOGO_URL} alt="Kenrish Collection" className="h-24 w-auto object-contain mx-auto" />
            </div>
            <h1 className="text-2xl font-bold">{t('login.title')}</h1>
            <p className="text-muted-foreground text-sm mt-1">{t('login.subtitle')}</p>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label htmlFor="login-username" className="block text-sm font-medium mb-1.5">{t('auth.identifier')} <span className="text-danger" aria-hidden="true">*</span></label>
              <input
                id="login-username"
                type="text"
                required
                autoCapitalize="none"
                autoComplete="username"
                className="input-field"
                value={form.username}
                onChange={e => setForm(f => ({ ...f, username: e.target.value }))}
                placeholder="you@example.com"
              />
            </div>
            <div>
              <div className="flex items-baseline justify-between mb-1.5">
                <label htmlFor="login-password" className="block text-sm font-medium">{t('signup.password')} <span className="text-danger" aria-hidden="true">*</span></label>
                <Link to="/forgot-password" state={{ identifier: form.username }} className="text-xs font-medium text-primary hover:underline underline-offset-2">
                  {t('auth.forgotLink')}
                </Link>
              </div>
              <div className="relative">
                <input
                  id="login-password"
                  type={showPw ? 'text' : 'password'}
                  required
                  autoComplete="current-password"
                  className="input-field pr-11"
                  value={form.password}
                  onChange={e => setForm(f => ({ ...f, password: e.target.value }))}
                  placeholder="••••••••"
                />
                <button
                  type="button"
                  onClick={() => setShowPw(s => !s)}
                  aria-label={showPw ? t('auth.hidePassword') : t('auth.showPassword')}
                  className="absolute right-1 top-1/2 -translate-y-1/2 w-9 h-9 flex items-center justify-center text-muted-foreground hover:text-foreground"
                >
                  {showPw ? <EyeOff size={16} /> : <Eye size={16} />}
                </button>
              </div>
            </div>

            {error && (
              <div role="alert" className="bg-destructive/10 border border-destructive/20 rounded-xl px-4 py-3 text-sm text-destructive">
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full h-11 bg-primary text-primary-foreground rounded-xl text-sm font-semibold hover:opacity-90 disabled:opacity-60 transition-all active:scale-[0.99]"
            >
              {loading ? t('login.signingIn') : t('auth.signIn')}
            </button>
          </form>

          <p className="text-center text-sm text-muted-foreground mt-6">
            {t('login.noAccount')}{' '}
            <Link to="/signup" state={location.state} className="text-primary hover:underline font-medium underline-offset-2">
              {t('login.createFree')}
            </Link>
          </p>
        </div>
      </div>
    </div>
  )
}
