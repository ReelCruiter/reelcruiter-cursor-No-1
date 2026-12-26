import { useState } from "react";
import { Link, Navigate, useLocation } from "react-router-dom";
import { Eye, EyeOff } from "lucide-react";
import AuthLayout from "@/components/AuthLayout";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { supabase } from "@/integrations/supabase/client";
import { clearAuthStorage, useAuth } from "@/lib/authCache";
import { formatAuthError, oauthEnabled } from "@/lib/authErrors";
import ResendConfirmationButton from "@/components/ResendConfirmationButton";
import { isEmailNotConfirmed, rememberVerifyEmail } from "@/lib/verifyEmail";
import { noteAuthLanding } from "@/lib/tabNavigation";
import { postLoginReturnPath } from "@/lib/modeSwitch";
import { toast } from "sonner";

const POST_LOGIN_PATH = "/feed";
const RETURN_STORAGE_KEY = "post_login_return";

/**
 * Where sign-in lands: the page the visitor was heading to
 * (deep links keep their ?mode= parameter), else the feed.
 * OAuth round-trips lose router state, so the return path is
 * also kept in session storage for that leg.
 */
function resolveReturnPath(stateFrom: unknown): string {
  const fromState = postLoginReturnPath(stateFrom);
  if (fromState) return fromState;
  try {
    const stored = postLoginReturnPath(sessionStorage.getItem(RETURN_STORAGE_KEY));
    if (stored) return stored;
  } catch { /* best effort: ignore failure */ }
  return POST_LOGIN_PATH;
}

const SignIn = () => {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [unconfirmedEmail, setUnconfirmedEmail] = useState("");
  const { ready, userId } = useAuth();
  const location = useLocation();
  const returnPath = resolveReturnPath(
    (location.state as { from?: unknown } | null)?.from,
  );

  if (ready && userId) {
    noteAuthLanding();
    try {
      sessionStorage.removeItem(RETURN_STORAGE_KEY);
    } catch { /* best effort: ignore failure */ }
    return <Navigate to={returnPath} replace />;
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loading) return;
    setLoading(true);
    try {
      await clearAuthStorage();
      const { error } = await supabase.auth.signInWithPassword({ email, password });
      if (error) {
        if (isEmailNotConfirmed(error)) {
          rememberVerifyEmail(email);
          setUnconfirmedEmail(email);
        }
        toast.error(formatAuthError(error));
        return;
      }
      window.location.replace(returnPath);
    } catch (err) {
      toast.error(err instanceof Error ? formatAuthError(err) : "Something went wrong. Please try again.");
    } finally {
      setLoading(false);
    }
  };

  const handleOAuthSignIn = async (provider: "google" | "apple") => {
    await clearAuthStorage();
    try {
      if (returnPath !== POST_LOGIN_PATH) {
        sessionStorage.setItem(RETURN_STORAGE_KEY, returnPath);
      }
    } catch { /* best effort: ignore failure */ }
    const { error } = await supabase.auth.signInWithOAuth({
      provider,
      options: { redirectTo: window.location.origin + "/signin" },
    });
    if (error) {
      const label = provider === "google" ? "Google" : "Apple";
      toast.error(formatAuthError(error, label));
    }
  };

  return (
    <AuthLayout
      title="Welcome back"
      subtitle="Sign in to manage your profile, videos, and applications."
      footer={
        <p className="text-center text-sm text-muted-foreground">
          New to Reelcruiter?{" "}
          <Link to="/signup" className="text-primary font-semibold hover:underline">
            Create account
          </Link>
        </p>
      }
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="space-y-1.5">
          <Label htmlFor="email">Email</Label>
          <Input
            id="email"
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
            className="h-12"
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="password">Password</Label>
          <div className="relative">
            <Input
              id="password"
              type={showPassword ? "text" : "password"}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              className="h-12 pr-12"
            />
            <button
              type="button"
              onClick={() => setShowPassword(!showPassword)}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-primary font-semibold text-sm flex items-center gap-1"
            >
              {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              {showPassword ? "Hide" : "Show"}
            </button>
          </div>
        </div>

        <Link to="/forgot-password" className="block text-sm font-semibold text-primary hover:underline">
          Forgot password?
        </Link>

        {unconfirmedEmail && (
          <div className="rounded-xl border border-border bg-muted/40 p-4 text-center space-y-3">
            <p className="text-sm text-muted-foreground leading-relaxed">
              Please confirm your email first. We sent a link to{" "}
              <span className="font-semibold text-foreground break-all">
                {unconfirmedEmail}
              </span>
              . Tap the link, then sign in. No email? Check spam.
            </p>
            <ResendConfirmationButton email={unconfirmedEmail} />
          </div>
        )}

        <Button type="submit" disabled={loading} className="w-full h-12 rounded-full text-base font-semibold">
          {loading ? "Signing in…" : "Sign in"}
        </Button>
      </form>

      {oauthEnabled && (
        <>
          <div className="flex items-center gap-3">
            <div className="flex-1 h-px bg-border" />
            <span className="text-sm text-muted-foreground">or</span>
            <div className="flex-1 h-px bg-border" />
          </div>
          <Button type="button" variant="outline" onClick={() => handleOAuthSignIn("google")} className="w-full h-12 rounded-full gap-3">
            Sign in with Google
          </Button>
          <Button type="button" variant="outline" onClick={() => handleOAuthSignIn("apple")} className="w-full h-12 rounded-full gap-3">
            Sign in with Apple
          </Button>
        </>
      )}
    </AuthLayout>
  );
};

export default SignIn;
