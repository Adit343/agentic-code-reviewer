'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { LogOut, ShieldCheck } from 'lucide-react';
import { useState, useEffect } from 'react';
import { ThemeToggle } from './ThemeToggle';

const links = [
  { href: '/', label: 'Reviews' },
  { href: '/optimize', label: 'Optimizer' },
];

export function Navbar() {
  const pathname = usePathname();
  const [healthy, setHealthy] = useState<boolean | null>(null);

  useEffect(() => {
    fetch('/api/health')
      .then((res) => res.json())
      .then((data) => setHealthy(data?.status === 'ok'))
      .catch(() => setHealthy(false));
  }, []);

  const isActive = (href: string) => (href === '/' ? pathname === '/' || pathname.startsWith('/reviews') : pathname.startsWith(href));

  async function signOut() {
    await fetch('/api/auth/logout', { method: 'POST' });
    window.location.assign('/login');
  }

  return (
    <header className="sticky top-0 z-40 border-b border-zinc-800 bg-zinc-950">
      <div className="mx-auto flex h-14 max-w-[90rem] items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
        <div className="flex min-w-0 items-center gap-6">
          <Link href="/" className="flex shrink-0 items-center gap-2 text-sm font-semibold text-zinc-100">
            <ShieldCheck className="h-5 w-5 text-indigo-400" aria-hidden />
            Agentic Reviewer
          </Link>
          <nav className="flex items-center gap-1" aria-label="Main">
            {links.map((l) => (
              <Link
                key={l.href}
                href={l.href}
                aria-current={isActive(l.href) ? 'page' : undefined}
                className={`rounded-md px-3 py-1.5 text-sm transition-colors ${
                  isActive(l.href) ? 'bg-zinc-800 text-zinc-100' : 'text-zinc-400 hover:bg-zinc-900 hover:text-zinc-100'
                }`}
              >
                {l.label}
              </Link>
            ))}
          </nav>
        </div>

        <div className="flex items-center gap-3">
        <div className="flex items-center gap-2 text-xs text-zinc-400" title="Scan engine status">
          <span
            className={`h-2 w-2 rounded-full ${healthy === null ? 'bg-zinc-600' : healthy ? 'bg-emerald-500' : 'bg-rose-500'}`}
          />
          <span className="hidden sm:inline">{healthy === null ? 'Checking…' : healthy ? 'Engine online' : 'Engine offline'}</span>
        </div>
        <ThemeToggle />
        <button onClick={signOut} className="rounded-md p-2 text-zinc-400 hover:bg-zinc-900 hover:text-zinc-100" aria-label="Sign out" title="Sign out">
          <LogOut className="h-4 w-4" aria-hidden />
        </button>
        </div>
      </div>
    </header>
  );
}
