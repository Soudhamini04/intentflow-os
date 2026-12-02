"use client";

import { AlertCircle, ArrowRight, Lock, Mail, Shield } from "lucide-react";
import { Suspense, useState, useTransition } from "react";
import { useSearchParams } from "next/navigation";
import { focusRing } from "@/components/shell/focus";
import { signInAction } from "@/lib/actions/auth";
import { cn } from "@/lib/cn";

function LoginForm() {
  const searchParams = useSearchParams();
  const redirectTo = searchParams.get("redirect") || "/";

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const handleSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setError(null);

    const formData = new FormData();
    formData.append("email", email);
    formData.append("password", password);
    formData.append("redirectTo", redirectTo);

    startTransition(async () => {
      const result = await signInAction(formData);
      if (result && !result.success && result.error) {
        setError(result.error);
      }
    });
  };

  return (
    <div className="flex min-h-dvh flex-col items-center justify-center bg-canvas px-4 py-12 sm:px-6 lg:px-8">
      <div className="w-full max-w-sm">
        {/* Brand Header */}
        <div className="flex flex-col items-center text-center">
          <div className="flex items-center gap-2">
            <svg
              width="22"
              height="22"
              viewBox="0 0 16 16"
              fill="none"
              aria-hidden="true"
              className="shrink-0"
            >
              <rect
                x="1"
                y="1"
                width="14"
                height="14"
                rx="3"
                stroke="#27272A"
                strokeWidth="1"
              />
              <path d="M4 8H8.25" stroke="#A1A1AA" strokeWidth="1.25" />
              <path
                d="M7.75 5.25 11.25 8 7.75 10.75"
                stroke="#818CF8"
                strokeWidth="1.25"
              />
            </svg>
            <span className="text-base font-medium tracking-tight text-ink">
              IntentFlow
              <span className="ml-1 font-mono text-xs font-normal text-muted">
                OS
              </span>
            </span>
          </div>
          <h1 className="mt-4 text-lg font-medium text-ink">
            Sign in to SpectoV Workspace
          </h1>
          <p className="mt-1 text-[12px] text-muted">
            Intent-native project operating system · SNH&apos;26 Edition
          </p>
        </div>

        {/* Login Form */}
        <div className="mt-6 rounded-[6px] border border-line bg-surface p-5 shadow-xl">
          {error && (
            <div className="mb-4 flex items-start gap-2.5 rounded-[4px] border border-error/30 bg-error/10 p-3 text-[12px] text-error">
              <AlertCircle className="size-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label
                htmlFor="email"
                className="block text-[12px] font-medium text-muted"
              >
                Email Address
              </label>
              <div className="relative mt-1">
                <Mail className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" />
                <input
                  id="email"
                  name="email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="name@spectov.internal"
                  className={cn(
                    "h-9 w-full rounded-[4px] border border-line bg-canvas pl-9 pr-3 text-[13px] text-ink placeholder:text-muted/60",
                    focusRing,
                  )}
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="password"
                className="block text-[12px] font-medium text-muted"
              >
                Password
              </label>
              <div className="relative mt-1">
                <Lock className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" />
                <input
                  id="password"
                  name="password"
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className={cn(
                    "h-9 w-full rounded-[4px] border border-line bg-canvas pl-9 pr-3 text-[13px] text-ink placeholder:text-muted/60",
                    focusRing,
                  )}
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={isPending}
              className={cn(
                "flex h-9 w-full items-center justify-center gap-2 rounded-[4px] bg-accent px-4 text-[13px] font-medium text-canvas transition-opacity hover:opacity-95 disabled:opacity-50",
                focusRing,
              )}
            >
              <span>{isPending ? "Authenticating..." : "Sign in"}</span>
              <ArrowRight className="size-3.5" />
            </button>
          </form>

          {/* Secure Demo Accounts Info */}
          <div className="mt-5 border-t border-line pt-4">
            <div className="flex items-center gap-1.5 text-[11px] font-medium text-muted">
              <Shield className="size-3.5 text-accent" />
              <span>Role-Based Access Control (RBAC)</span>
            </div>
            <p className="mt-1 text-[11px] leading-relaxed text-muted">
              Three authorized roles are enforced via database Row Level Security:
            </p>
            <ul className="mt-2 space-y-1 text-[11px] text-muted">
              <li>
                <strong className="text-ink">Manager:</strong> Full workspace and task reassignment authority.
              </li>
              <li>
                <strong className="text-ink">Member:</strong> Can update assigned tasks and execute read-only objectives.
              </li>
              <li>
                <strong className="text-ink">Viewer:</strong> Workspace read-only audit and observation privileges.
              </li>
            </ul>
          </div>
        </div>

        {/* Workspace Brand Footer */}
        <p className="mt-4 text-center text-[11px] text-muted">
          IntentFlow OS · SpectoV SNH&apos;26 Workspace
        </p>
      </div>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense fallback={null}>
      <LoginForm />
    </Suspense>
  );
}
