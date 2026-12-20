"use client";

import { AlertCircle, Loader2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useId, useRef, useState } from "react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { authClient } from "@/lib/auth-client";

interface DemoAccount {
  email: string;
  role: string;
  detail: string;
}

export function LoginForm({ nextPath, demoAccounts }: { nextPath: string; demoAccounts: DemoAccount[] }) {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const passwordRef = useRef<HTMLInputElement>(null);
  const errorId = useId();

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setPending(true);
    const { error: signInError } = await authClient.signIn.email({ email, password });
    if (signInError) {
      setPending(false);
      setError(
        signInError.status === 429
          ? "Too many attempts. Wait a minute and try again."
          : "That email and password combination did not match an account.",
      );
      passwordRef.current?.focus();
      return;
    }
    router.replace(nextPath as "/app");
    router.refresh();
  }

  return (
    <div className="flex flex-col gap-6">
      <form onSubmit={onSubmit} noValidate aria-describedby={error ? errorId : undefined}>
        <FieldGroup>
          {error && (
            <Alert variant="destructive" id={errorId} aria-live="assertive">
              <AlertCircle />
              <AlertTitle>Sign-in failed</AlertTitle>
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          )}
          <Field>
            <FieldLabel htmlFor="email">Email</FieldLabel>
            <Input
              id="email"
              name="email"
              type="email"
              autoComplete="username"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              aria-invalid={error ? true : undefined}
              className="max-sm:h-10"
            />
          </Field>
          <Field>
            <FieldLabel htmlFor="password">Password</FieldLabel>
            <Input
              id="password"
              name="password"
              type="password"
              autoComplete="current-password"
              required
              ref={passwordRef}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              aria-invalid={error ? true : undefined}
              className="max-sm:h-10"
            />
          </Field>
          <Button type="submit" size="lg" disabled={pending || !email || !password} className="max-sm:h-10">
            {pending && <Loader2 className="animate-spin" aria-hidden="true" />}
            {pending ? "Signing in…" : "Sign in"}
          </Button>
        </FieldGroup>
      </form>

      {demoAccounts.length > 0 && (
        <section aria-labelledby="demo-accounts" className="flex flex-col gap-3 rounded-lg border p-4">
          <div className="flex flex-col gap-1">
            <h3 id="demo-accounts" className="text-sm font-medium">
              Demo accounts (synthetic)
            </h3>
            <p className="text-xs text-muted-foreground">
              Password for all: <code className="font-mono text-foreground">leadops-demo-password</code>{" "}
              unless changed with <code className="font-mono">SEED_DEMO_PASSWORD</code>.
            </p>
          </div>
          <ul className="flex flex-col gap-1">
            {demoAccounts.map((account) => (
              <li key={account.email}>
                <button
                  type="button"
                  onClick={() => {
                    setEmail(account.email);
                    passwordRef.current?.focus();
                  }}
                  className="flex w-full flex-col items-start gap-0.5 rounded-md px-2 py-1.5 text-left text-sm outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50 max-sm:min-h-10 sm:flex-row sm:items-center sm:justify-between sm:gap-3"
                >
                  <span className="min-w-0 font-mono text-xs break-all sm:truncate">{account.email}</span>
                  <span className="shrink-0 text-xs text-muted-foreground">
                    {account.role} · {account.detail}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
