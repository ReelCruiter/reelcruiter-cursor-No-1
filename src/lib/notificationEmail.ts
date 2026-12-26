import { supabase } from "@/integrations/supabase/client";

export async function dispatchNotificationEmail(notificationId: string) {
  try {
    await supabase.functions.invoke("process-notification-email", {
      body: { notification_id: notificationId },
    });
  } catch {
    /* Best-effort backup if database webhook dispatch fails */
  }
}

/** Ask the email function to send the one welcome email. Best effort. */
export async function dispatchWelcomeEmail() {
  try {
    await supabase.functions.invoke("process-notification-email", {
      body: { welcome: true },
    });
  } catch {
    /* Welcome email is best effort, never blocks onboarding. */
  }
}
