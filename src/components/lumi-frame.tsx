import { Link, useRouteContext } from '@tanstack/react-router';
import { cn } from 'cn';
import { ChevronDown, KeyRound, LogOut } from 'lucide-react';
import { useState, type ReactNode } from 'react';

import { Logo } from '@/components/logo';
import { PrivacyChoices } from '@/components/privacy-choices';
import { Button, buttonVariants } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { toast } from '@/components/ui/toast';
import { useSignInChange } from '@/hooks/use-sign-in-change';
import { authClient, authErrorMessage } from '@/lib/auth-client';

export function LumiFrame({
  children,
  account = false,
}: {
  children: ReactNode;
  account?: boolean;
}) {
  const { viewer } = useRouteContext({ from: '__root__' });
  const signInChange = useSignInChange();
  const [busy, setBusy] = useState(false);
  async function signOut() {
    setBusy(true);
    try {
      const result = await authClient.signOut();
      if (result.error) throw result.error;
      await signInChange('signed_out', '/');
    } catch (error) {
      toast.add({ type: 'error', title: authErrorMessage(error) });
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="flex min-h-svh flex-col">
      <header
        className={cn('relative border-b', { 'border-transparent': !account })}
      >
        <div className="mx-auto flex min-h-16 max-w-[1168px] items-center justify-between gap-3 px-5 sm:px-6">
          <Link
            to="/"
            aria-label="Lumi home"
            className="inline-flex min-h-11 items-center"
          >
            <Logo />
          </Link>
          {!account && (
            <nav
              aria-label="Main menu"
              className="absolute left-1/2 hidden -translate-x-1/2 items-center gap-8 text-sm text-muted-foreground sm:flex"
            >
              <Link
                to="/"
                hash="pricing"
                className="inline-flex min-h-11 items-center hover:text-foreground"
              >
                Pricing
              </Link>
              <Link
                to="/"
                hash="faq"
                className="inline-flex min-h-11 items-center hover:text-foreground"
              >
                FAQ
              </Link>
            </nav>
          )}
          {viewer ? (
            <DropdownMenu>
              <DropdownMenuTrigger
                render={<Button variant="ghost" size="lg" loading={busy} />}
              >
                <span className="grid size-6 shrink-0 place-items-center rounded-full bg-secondary text-xs text-lumi-blue">
                  {viewer.name.trim().slice(0, 1).toUpperCase() || 'L'}
                </span>
                <span className="max-w-[22vw] truncate">
                  {viewer.name || 'Account'}
                </span>
                <ChevronDown aria-hidden />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem
                  render={<Link to="/licenses" preload={false} />}
                >
                  <KeyRound /> My licenses
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => void signOut()}>
                  <LogOut /> Sign out
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          ) : (
            <div className="flex items-center gap-1 sm:gap-2">
              <Link
                to="/sign-in"
                className={buttonVariants({ variant: 'ghost', size: 'xl' })}
              >
                Sign in
              </Link>
              {!account && (
                <Link
                  to="/sign-up"
                  search={{ next: '/licenses' }}
                  className={buttonVariants({ size: 'xl' })}
                >
                  Get Lumi
                </Link>
              )}
            </div>
          )}
        </div>
      </header>
      {children}
      <footer className="mt-auto border-t">
        <div className="mx-auto flex max-w-[1168px] flex-wrap items-center justify-between gap-x-8 px-5 py-5 text-sm text-muted-foreground sm:px-6">
          <p>Lumi for Windows</p>
          <nav
            aria-label="Footer"
            className="flex flex-wrap items-center gap-x-5"
          >
            <Link
              to="/"
              hash="pricing"
              className="inline-flex min-h-11 items-center hover:text-foreground"
            >
              Pricing
            </Link>
            <Link
              to="/"
              hash="faq"
              className="inline-flex min-h-11 items-center hover:text-foreground"
            >
              FAQ
            </Link>
            <Link
              to="/licenses"
              preload={false}
              className="inline-flex min-h-11 items-center hover:text-foreground"
            >
              My licenses
            </Link>
            <PrivacyChoices className="min-h-11 hover:text-foreground" />
          </nav>
        </div>
      </footer>
    </div>
  );
}
