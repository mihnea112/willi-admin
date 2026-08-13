'use client';

import React, { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/lib/useAuth';

export default function AdminLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const router = useRouter();
  const { user, loading } = useAuth();
  const [isMounted, setIsMounted] = useState(false);

  useEffect(() => { setIsMounted(true); }, []);

  useEffect(() => {
    if (isMounted && !loading && !user) router.push('/login');
  }, [user, loading, isMounted, router]);

  if (!isMounted || loading) {
    return <div className="loading-state">WILLI.</div>;
  }

  if (!user) return null;

  return <>{children}</>;
}
