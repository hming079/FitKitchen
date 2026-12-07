import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import {
  ArrowLeft,
  ArrowRight,
  Eye,
  EyeOff,
  Leaf,
  LockKeyhole,
  Mail,
  UserRound,
} from "lucide-react";
import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ApiError, setAccessToken } from "@/lib/admin-api";
import { register } from "@/lib/auth-api";
import heroImage from "@/assets/fitfuel-meal-hero.jpg";

export const Route = createFileRoute("/signup")({
  head: () => ({
    meta: [
      { title: "Create your account | Fit Kitchen" },
      { name: "description", content: "Create a Fit Kitchen customer account." },
      { name: "robots", content: "noindex, nofollow, noarchive" },
    ],
  }),
  component: SignupPage,
});

function SignupPage() {
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmation, setShowConfirmation] = useState(false);
  const [message, setMessage] = useState("");
  const [pending, setPending] = useState(false);
  const navigate = useNavigate();

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage("");
    if (password !== confirmPassword) {
      setMessage("Passwords do not match.");
      return;
    }

    setPending(true);
    try {
      const response = await register(fullName, email, password);
      setAccessToken(response.data.token);
      await navigate({ to: "/dashboard" });
    } catch (error) {
      setMessage(
        error instanceof ApiError
          ? error.message
          : "Could not create your account. Please try again.",
      );
    } finally {
      setPending(false);
    }
  }

  return (
    <main className="min-h-screen bg-background p-3 sm:p-5 lg:p-7">
      <div className="mx-auto grid min-h-[calc(100dvh-2.5rem)] max-w-[1440px] overflow-hidden border border-border bg-card lg:min-h-[calc(100dvh-3.5rem)] lg:grid-cols-[1.04fr_.96fr]">
        <section className="relative isolate flex min-h-[230px] flex-col justify-between overflow-hidden bg-foreground p-5 text-primary-foreground sm:min-h-[300px] sm:p-8 lg:min-h-[680px] lg:p-12 xl:p-16">
          <img
            src={heroImage}
            alt="Freshly prepared chicken, grains and vegetables ready for a nourishing meal"
            className="absolute inset-0 -z-20 size-full object-cover object-[62%_50%]"
          />
          <div className="absolute inset-0 -z-10 bg-gradient-to-b from-foreground/40 via-foreground/15 to-foreground/75" />
          <Link
            to="/"
            className="flex w-fit items-center gap-2.5"
            aria-label="Back to Fit Kitchen home"
          >
            <span className="grid size-9 place-items-center rounded-sm bg-brand-highlight text-brand-highlight-foreground">
              <Leaf size={19} aria-hidden="true" />
            </span>
            <span className="font-display text-lg font-bold">
              fit kitchen<span className="text-coral">.</span>
            </span>
          </Link>
          <div className="max-w-lg py-5 sm:py-8 lg:py-10">
            <p className="mb-3 text-sm font-bold uppercase tracking-[.16em] text-brand-highlight">
              Good food. Strong days.
            </p>
            <h1 className="font-display text-3xl font-bold leading-tight tracking-[-.04em] sm:text-4xl xl:text-5xl">
              Make room for feeling good.
            </h1>
            <p className="mt-3 max-w-sm text-sm leading-relaxed text-white/85">
              Real ingredients, chef-made meals, and one less thing between you and your goals.
            </p>
          </div>
          <p className="hidden text-sm text-white/75 lg:block">Freshly prepared. Ready when you are.</p>
        </section>

        <section className="flex min-h-[620px] flex-col bg-card px-5 py-6 sm:px-10 sm:py-9 lg:min-h-[680px] lg:px-12 xl:px-20">
          <Link
            to="/"
            className="inline-flex min-h-11 w-fit items-center gap-2 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground"
          >
            <ArrowLeft size={16} aria-hidden="true" /> Back to home
          </Link>
          <div className="mx-auto flex w-full max-w-[390px] flex-1 flex-col justify-center py-7">
            <div className="mb-6">
              <div className="mb-4 grid size-10 place-items-center rounded-md bg-secondary text-secondary-foreground">
                <UserRound size={18} aria-hidden="true" />
              </div>
              <p className="mb-2 text-sm font-bold uppercase tracking-[.14em] text-muted-foreground">
                Join Fit Kitchen
              </p>
              <h2 className="font-display text-3xl font-bold tracking-[-.04em]">
                Create your account.
              </h2>
              <p className="mt-2 text-sm text-muted-foreground">
                Sign up to explore meals and manage your orders.
              </p>
            </div>

            <form onSubmit={submit} className="space-y-4">
              <div className="space-y-1.5">
                <Label htmlFor="signup-name">Full name</Label>
                <div className="relative">
                  <UserRound
                    size={16}
                    aria-hidden="true"
                    className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground"
                  />
                  <Input
                    id="signup-name"
                    name="full_name"
                    type="text"
                    autoComplete="name"
                    required
                    maxLength={150}
                    value={fullName}
                    onChange={(event) => setFullName(event.target.value)}
                    className="h-11 pl-10"
                  />
                </div>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="signup-email">Email address</Label>
                <div className="relative">
                  <Mail
                    size={16}
                    aria-hidden="true"
                    className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground"
                  />
                  <Input
                    id="signup-email"
                    name="email"
                    type="email"
                    autoComplete="email"
                    required
                    maxLength={255}
                    value={email}
                    onChange={(event) => setEmail(event.target.value)}
                    className="h-11 pl-10"
                  />
                </div>
              </div>
              <PasswordField
                id="signup-password"
                label="Password"
                value={password}
                onChange={setPassword}
                visible={showPassword}
                onToggleVisibility={() => setShowPassword((value) => !value)}
                autoComplete="new-password"
              />
              <PasswordField
                id="signup-confirm-password"
                label="Confirm password"
                value={confirmPassword}
                onChange={setConfirmPassword}
                visible={showConfirmation}
                onToggleVisibility={() => setShowConfirmation((value) => !value)}
                autoComplete="new-password"
              />
              <p className="-mt-2 text-xs text-muted-foreground">Use 8–128 characters.</p>
              {message && (
                <p
                  role="alert"
                  className="rounded-md border border-destructive/30 bg-destructive-muted px-3 py-2 text-sm text-destructive"
                >
                  {message}
                </p>
              )}
              <Button type="submit" disabled={pending} className="min-h-11 w-full justify-center">
                {pending ? "Creating account…" : "Create account"}
                <ArrowRight size={16} aria-hidden="true" />
              </Button>
            </form>

            <p className="mt-5 text-center text-sm text-muted-foreground">
              Already have an account?{" "}
              <Link
                to="/login"
                className="font-semibold text-primary underline underline-offset-4 hover:text-primary/80"
              >
                Sign in
              </Link>
            </p>
          </div>
          <div className="flex items-center justify-between border-t border-border pt-4 text-xs text-muted-foreground">
            <span>© 2026 Fit Kitchen</span>
            <span>Good food for your next great thing.</span>
          </div>
        </section>
      </div>
    </main>
  );
}

function PasswordField({
  id,
  label,
  value,
  onChange,
  visible,
  onToggleVisibility,
  autoComplete,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  visible: boolean;
  onToggleVisibility: () => void;
  autoComplete: "new-password";
}) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      <div className="relative">
        <LockKeyhole
          size={16}
          aria-hidden="true"
          className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground"
        />
        <Input
          id={id}
          name={id}
          type={visible ? "text" : "password"}
          autoComplete={autoComplete}
          required
          minLength={8}
          maxLength={128}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          className="h-11 px-10"
        />
        <button
          type="button"
          aria-label={visible ? `Hide ${label.toLowerCase()}` : `Show ${label.toLowerCase()}`}
          onClick={onToggleVisibility}
          className="absolute right-0 top-1/2 grid size-11 -translate-y-1/2 place-items-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-accent-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
        >
          {visible ? <EyeOff size={16} aria-hidden="true" /> : <Eye size={16} aria-hidden="true" />}
        </button>
      </div>
    </div>
  );
}
