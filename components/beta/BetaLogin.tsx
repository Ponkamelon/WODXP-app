'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { createClient } from '@/lib/supabase/client';
import { B } from './theme';

export default function BetaLogin() {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    const { error: err } = await createClient().auth.signInWithPassword({ email, password });
    if (err) {
      setError(err.message);
      setLoading(false);
      return;
    }
    router.refresh();
  };

  const input = { borderColor: B.border, backgroundColor: B.surface, color: B.text } as const;

  return (
    <div className="flex min-h-screen w-full flex-col items-center justify-center px-6" style={{ backgroundColor: B.bg, color: B.text, fontFamily: "'Inter', sans-serif" }}>
      <div className="w-full max-w-sm">
        <div className="mb-8 text-center">
          <img src="/beta/icon-512.png" alt="WODXP Beta" width={160} height={160} className="mx-auto mb-3 rounded-3xl" />
          <h1 className="text-4xl font-bold" style={{ fontFamily: "'Oswald', sans-serif", backgroundImage: `linear-gradient(90deg, ${B.pink}, ${B.yellow})`, WebkitBackgroundClip: 'text', color: 'transparent' }}>
            WODXP BETA
          </h1>
          <p className="mt-2 text-sm" style={{ color: B.muted }}>Log in to start training.</p>
        </div>
        <form onSubmit={handleLogin} className="flex flex-col gap-4">
          <div>
            <label className="mb-1.5 block text-xs font-medium uppercase tracking-wider" style={{ color: B.muted }}>Email</label>
            <input type="email" required value={email} onChange={(e: React.ChangeEvent<HTMLInputElement>) => setEmail(e.target.value)} className="w-full rounded-xl border px-4 py-3 text-sm outline-none" style={input} autoComplete="email" />
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-medium uppercase tracking-wider" style={{ color: B.muted }}>Password</label>
            <input type="password" required value={password} onChange={(e: React.ChangeEvent<HTMLInputElement>) => setPassword(e.target.value)} className="w-full rounded-xl border px-4 py-3 text-sm outline-none" style={input} autoComplete="current-password" />
          </div>
          {error && <p className="text-sm" style={{ color: B.pink }}>{error}</p>}
          <button type="submit" disabled={loading} className="rounded-2xl py-3.5 text-base font-bold disabled:opacity-50" style={{ backgroundImage: `linear-gradient(90deg, ${B.pink}, ${B.purple})`, color: '#fff', fontFamily: "'Oswald', sans-serif" }}>
            {loading ? 'Logging in…' : 'Log in'}
          </button>
        </form>
        <p className="mt-6 text-center text-xs" style={{ color: B.muted }}>
          No account yet? <a href="/signup" className="underline" style={{ color: B.yellow }}>Create one</a>, then come back to this page.
        </p>
      </div>
    </div>
  );
}
