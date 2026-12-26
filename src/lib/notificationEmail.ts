import { supabase } from "@/integrations/supabase/client";

/**
 * Ask the email function to send the one welcome email. Best effort.
 * This is the only client-callable entry point: it is user-authenticated
 * and sends to the caller only. Notification email/push dispatch is
 * server-side only (service role / cron secret), never from the client.
 */
export async function dispatchWelcomeEmail() {
  try {
    await supabase.functions.invoke("process-notification-email", {
      body: { welcome: true },
    });
  } catch {
    /* Welcome email is best effort, never blocks onboarding. */
  }
}
