import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { formatAuthError } from "@/lib/authErrors";
import { resendCooldownLeft } from "@/lib/verifyEmail";
import { toast } from "sonner";

/**
 * "Send the link again" with a 60 second cooldown, shared by the
 * verify-email page and the unconfirmed sign-in message. Plain
 * words only, never the raw Supabase message.
 */
export default function ResendConfirmationButton({ email }: { email: string }) {
  const [sending, setSending] = useState(false);
  const [lastSentAt, setLastSentAt] = useState<number | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const cooldown = resendCooldownLeft(lastSentAt, now);

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [cooldown]);

  const resend = async () => {
    if (!email || sending || cooldown > 0) return;
    setSending(true);
    const { error } = await supabase.auth.resend({
      type: "signup",
      email,
      options: { emailRedirectTo: window.location.origin + "/onboarding" },
    });
    setSending(false);
    if (error) {
      toast.error(formatAuthError(error));
      return;
    }
    setLastSentAt(Date.now());
    setNow(Date.now());
    toast.success("We sent a new link to your email");
  };

  return (
    <Button
      type="button"
      variant="outline"
      onClick={resend}
      disabled={!email || sending || cooldown > 0}
      className="rounded-full"
    >
      {sending
        ? "Sending…"
        : cooldown > 0
          ? `Send again in ${cooldown} seconds`
          : "Send the link again"}
    </Button>
  );
}
