import { useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { login } from '../api/client'
import { safeNext } from '../api/session'
import { EyeIcon, EyeOffIcon } from '../components/icons'
import './LoginPage.css'

export default function LoginPage() {
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const inputRef = useRef<HTMLInputElement>(null)
  const [password, setPassword] = useState('')
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [visible, setVisible] = useState(false)

  async function onSubmit(e: FormEvent) {
    e.preventDefault()
    if (pending) return
    setPending(true)
    setError(null)
    const res = await login(password)
    setPending(false)
    if (res.ok) {
      navigate(safeNext(params.get('next')), { replace: true })
      return
    }
    setPassword('')
    setError(res.error.error === 'unauthorized' ? 'Wrong password' : res.error.message)
    inputRef.current?.focus()
  }

  return (
    <main className="login-page">
      <form className="login-card" onSubmit={onSubmit}>
        <h1 className="login-title">explorer</h1>
        <label className="login-label" htmlFor="login-password">Password</label>
        <div className="login-field">
          <input
            id="login-password"
            ref={inputRef}
            className="login-input"
            type={visible ? 'text' : 'password'}
            autoComplete="current-password"
            autoCapitalize="off"
            autoCorrect="off"
            spellCheck={false}
            autoFocus
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
          <button
            type="button"
            className="login-reveal"
            aria-label={visible ? 'Hide password' : 'Show password'}
            aria-pressed={visible}
            aria-controls="login-password"
            title={visible ? 'Hide password' : 'Show password'}
            onClick={() => {
              setVisible((v) => !v)
              inputRef.current?.focus()
            }}
          >
            {visible ? <EyeOffIcon /> : <EyeIcon />}
          </button>
        </div>
        <p className="login-error" role="alert">{error}</p>
        <button className="login-submit" type="submit" disabled={pending}>
          Log in
        </button>
      </form>
    </main>
  )
}
