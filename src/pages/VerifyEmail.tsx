import { Link, useLocation } from "react-router-dom";
import AuthLayout from "@/components/AuthLayout";
import { Mail } from "lucide-react";
import { Button } from "@/components/ui/button";
import ResendConfirmationButton from "@/components/ResendConfirmationButton";
import { recalledVerifyEmail } from "@/lib/verifyEmail";

export default function VerifyEmail() {
  const location = useLocation();
  const email =
    (location.state as { email?: string } | null)?.email ??
    recalledVerifyEmail();

  return (
    <AuthLayout
      title="Check your email"
      subtitle="Tap the link in the email to finish signing up."
      footer={
        <p className="text-center text-sm text-muted-foreground">
          Already verified?{" "}
          <Link to="/signin" className="text-primary font-semibold hover:underline">
            Sign in
          </Link>
        </p>
      }
    >
      <div className="rounded-xl border border-border bg-muted/40 p-8 text-center space-y-4">
        <div className="w-14 h-14 rounded-2xl bg-primary/10 flex items-center justify-center mx-auto">
          <Mail className="w-7 h-7 text-primary" />
        </div>
        {email ? (
          <p className="text-sm text-muted-foreground leading-relaxed">
            We sent a link to{" "}
            <span className="font-semibold text-foreground break-all">{email}</span>
            . Open that email and tap the link.
          </p>
        ) : (
          <p className="text-sm text-muted-foreground leading-relaxed">
            We sent a link to your email. Open that email and tap the link.
          </p>
        )}
        <p className="text-sm text-muted-foreground leading-relaxed">
          No email? Check spam. The link stops working after 24 hours.
        </p>
        <div className="flex flex-wrap justify-center gap-3">
          {email && <ResendConfirmationButton email={email} />}
          <Button variant="outline" asChild className="rounded-full">
            <Link to="/signin">Back to sign in</Link>
          </Button>
        </div>
      </div>
    </AuthLayout>
  );
}
