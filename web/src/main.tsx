import { Suspense, lazy, useEffect, useState, type FormEvent } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Navigate, NavLink, Route, Routes } from 'react-router';
import { BookOpen, ClipboardList, LayoutGrid, LogOut, ShieldCheck } from 'lucide-react';
import type { User } from '../../shared/models.js';
import { api, ApiError, message } from './api.js';
import { Brand, ErrorBanner } from './ui.js';
import { Catalog, History } from './participant.js';
import { AttemptPage } from './tryout.js';
import './style.css';

const Admin = lazy(() => import('./admin.js'));

function Auth({ onAuth }: { onAuth: (user: User) => void }) {
  const [signup, setSignup] = useState(false);
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setError('');
    const values = Object.fromEntries(new FormData(event.currentTarget));
    try {
      const { user } = await api<{ user: User }>('/auth/' + (signup ? 'signup' : 'login'), 'POST', values);
      onAuth(user);
    } catch (error) { setError(message(error)); }
    finally { setPending(false); }
  }

  return <main className="auth-layout">
    <section className="auth-intro">
      <Brand />
      <div className="auth-copy">
        <BookOpen size={34} />
        <h1>Latihan hari ini.<br />Lebih siap besok.</h1>
        <p>Kerjakan latihan, ukur kemampuan numerasi, dan persiapkan diri untuk tryout kedinasan.</p>
      </div>
    </section>
    <section className="auth-form">
      <div className="auth-card">
        <h2>{signup ? 'Buat akun' : 'Masuk ke akun'}</h2>
        <p>{signup ? 'Daftar untuk mulai latihan.' : 'Lanjutkan latihan dan lihat perkembanganmu.'}</p>
        <ErrorBanner>{error}</ErrorBanner>
        <form onSubmit={submit}>
          {signup && <label>Nama lengkap<input required name="name" autoComplete="name" maxLength={100} /></label>}
          <label>Email<input required name="email" type="email" autoComplete="email" maxLength={254} /></label>
          <label>Password<input required name="password" type="password" minLength={8} maxLength={128}
            autoComplete={signup ? 'new-password' : 'current-password'} /></label>
          <button disabled={pending}>{pending ? 'Memproses…' : signup ? 'Daftar' : 'Masuk'}</button>
        </form>
        <p>{signup ? 'Sudah punya akun?' : 'Belum punya akun?'}{' '}
          <button className="text-button" disabled={pending} onClick={() => { setSignup(!signup); setError(''); }}>
            {signup ? 'Masuk' : 'Daftar'}
          </button>
        </p>
      </div>
    </section>
  </main>;
}

function App() {
  const [user, setUser] = useState<User | null | undefined>(undefined);
  const [error, setError] = useState('');
  useEffect(() => {
    void api<{ user: User }>('/auth/me').then(result => setUser(result.user)).catch(error => {
      if (!(error instanceof ApiError) || error.status !== 401) setError(message(error));
      setUser(null);
    });
  }, []);

  async function logout() {
    try { await api('/auth/logout', 'POST'); setUser(null); }
    catch (error) { setError(message(error)); }
  }

  if (user === undefined) return <div className="loading">Memuat SmartTryout…</div>;
  if (!user) return <><ErrorBanner>{error}</ErrorBanner><Auth onAuth={setUser} /></>;

  return <div className="shell">
    <aside className="sidebar">
      <Brand />
      <nav aria-label="Navigasi utama">
        <NavLink to="/" end><LayoutGrid size={19} /> Paket tryout</NavLink>
        <NavLink to="/results"><ClipboardList size={19} /> Riwayat hasil</NavLink>
        {user.role === 'admin' && <NavLink to="/admin"><ShieldCheck size={19} /> Dashboard admin</NavLink>}
      </nav>
      <div className="account">
        <span className="avatar">{user.name[0].toUpperCase()}</span>
        <span><strong>{user.name}</strong><small>{user.role === 'admin' ? 'Admin' : 'Peserta'}</small></span>
        <button aria-label="Keluar" title="Keluar" className="icon-button" onClick={() => void logout()}><LogOut size={18} /></button>
      </div>
    </aside>
    <main className="workspace">
      <ErrorBanner>{error}</ErrorBanner>
      <Suspense fallback={<div className="loading">Memuat dashboard…</div>}>
        <Routes>
          <Route path="/" element={<Catalog user={user} />} />
          <Route path="/results" element={<History />} />
          <Route path="/attempts/:id" element={<AttemptPage />} />
          {user.role === 'admin' && <Route path="/admin/*" element={<Admin />} />}
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </Suspense>
    </main>
  </div>;
}

createRoot(document.getElementById('root')!).render(<BrowserRouter><App /></BrowserRouter>);
