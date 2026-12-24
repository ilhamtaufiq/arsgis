import { useEffect, useRef, useState, type FormEvent } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { login, loginSso } from './api'

// Hanya path di dalam aplikasi yang boleh dituju setelah masuk, supaya tidak bisa diarahkan ke situs lain.
function aman(next: string | null): string {
  return next && next.startsWith('/') && !next.startsWith('//') ? next : '/'
}

const PORTAL_ARUMANIS = 'https://arumanis.cianjur.space'

/** Halaman masuk. SSO arumanis seperti pengawasan: masuk di portal,
 * kembali dengan ?code= handoff, kode ditukar menjadi sesi arsgis.
 * Akun lokal/KPSPAM tetap bisa masuk dengan username dan password. */
export function LoginPage() {
  const queryClient = useQueryClient()
  const params = new URLSearchParams(window.location.search)
  const next = aman(params.get('next'))
  const code = params.get('code') || params.get('handoff')
  const [mode, setMode] = useState<'arumanis' | 'lokal'>('arumanis')
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(Boolean(code))
  const ditukar = useRef<string | null>(null)

  useEffect(() => {
    if (!code || ditukar.current === code) return
    ditukar.current = code
    // Kode sekali pakai tidak boleh tertinggal di URL/riwayat.
    window.history.replaceState(null, '', window.location.pathname)
    loginSso(code)
      .then(async () => {
        await queryClient.invalidateQueries({ queryKey: ['me'] })
        window.location.replace(next)
      })
      .catch((err: Error) => {
        setError(err.message)
        setBusy(false)
      })
  }, [code, next, queryClient])

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError(null)
    try {
      await login(username.trim(), password)
      await queryClient.invalidateQueries({ queryKey: ['me'] })
      window.location.replace(next)
    } catch (err) {
      setError((err as Error).message)
      setPassword('')
      setBusy(false)
    }
  }

  const urlPortal = `${PORTAL_ARUMANIS}/sign-in?redirect=${encodeURIComponent(`${window.location.origin}/masuk`)}`

  return (
    <div className="gate">
      <div className="gate-card">
        <p className="gate-title">Masuk ke arsgis</p>
        <p className="gate-sub">arumanis Geographic Information System</p>
        {mode === 'arumanis' ? (
          <>
            <p className="gate-sub">
              Satu akun untuk ekosistem arumanis. Anda diarahkan masuk di portal arumanis,
              lalu kembali ke arsgis dalam keadaan terautentikasi.
            </p>
            {error && <p className="modal-error" role="alert">{error}</p>}
            {busy && code ? (
              <p className="gate-sub" role="status">Menukar kode masuk arumanis…</p>
            ) : (
              <a className="modal-submit" href={urlPortal}>Masuk dengan akun arumanis</a>
            )}
            <button type="button" className="gate-back" onClick={() => { setMode('lokal'); setError(null) }}>
              Masuk dengan akun lokal arsgis
            </button>
          </>
        ) : (
          <form onSubmit={handleSubmit}>
            <p className="gate-sub">Akun lokal arsgis, untuk masa transisi dan akun KPSPAM.</p>
            <label className="field">
              <span>Username</span>
              <input autoFocus autoComplete="username" value={username} onChange={(e) => setUsername(e.target.value)} required />
            </label>
            <label className="field">
              <span>Password</span>
              <input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
            </label>
            {error && <p className="modal-error" role="alert">{error}</p>}
            <button type="submit" className="modal-submit" disabled={busy}>
              {busy ? 'Memproses…' : 'Masuk'}
            </button>
            <button type="button" className="gate-back" onClick={() => { setMode('arumanis'); setError(null) }}>
              Masuk dengan akun arumanis
            </button>
          </form>
        )}
        <a href={next} className="gate-back">Kembali</a>
      </div>
    </div>
  )
}
