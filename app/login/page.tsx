'use client';

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/lib/useAuth';
import styles from './login.module.css';

export default function LoginPage() {
  const router = useRouter();
  const { login, loading } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setIsLoading(true);

    try {
      await login(email, password);
      router.push('/admin');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Login failed');
    } finally {
      setIsLoading(false);
    }
  };

  if (loading) {
    return (
      <div className={styles.container}>
        <div className={styles.spinner}>LOADING...</div>
      </div>
    );
  }

  return (
    <div className={styles.container}>
      <div className={styles.card}>
        <h1 className={styles.brand}>
          WILLI<span>.</span>
        </h1>
        <p className={styles.subtitle}>Timing &amp; Management</p>

        <div className={styles.decoration}>
          <div className={styles.decoration_line} style={{ width: 40, height: 1, background: 'var(--border-default)' }} />
          <div className={styles.decoration_dot} style={{ width: 4, height: 4, borderRadius: '50%', background: 'var(--accent)' }} />
          <div className={styles.decoration_line} style={{ width: 40, height: 1, background: 'var(--border-default)' }} />
        </div>

        {error && <div className={styles.error}>{error}</div>}

        <form onSubmit={handleLogin} className={styles.form}>
          <div className={styles.formGroup}>
            <label className={styles.label}>Email</label>
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="engineer@team.com"
              className={styles.input}
              required
              disabled={isLoading}
            />
          </div>

          <div className={styles.formGroup}>
            <label className={styles.label}>Password</label>
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••"
              className={styles.input}
              required
              disabled={isLoading}
            />
          </div>

          <button
            type="submit"
            className={styles.button}
            disabled={isLoading}
          >
            {isLoading ? 'Connecting...' : 'Sign In'}
          </button>
        </form>

        <div className={styles.footer}>
          <p>
            No account?{' '}
            <a href="/register" className={styles.link}>
              Register
            </a>
          </p>
        </div>
      </div>
    </div>
  );
}
