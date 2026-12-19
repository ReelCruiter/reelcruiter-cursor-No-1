import { Link } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { LANDING_STICKY_CTA_LABEL } from "@/lib/landingContent";

/**
 * Step 3.5 — sticky mobile sign-up bar. Always visible on mobile so
 * sign-up stays reachable while scrolling; hidden on desktop.
 */
export default function LandingStickyCta() {
  return (
    <div className="fixed bottom-0 left-0 right-0 z-50 border-t border-border bg-background/90 p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] shadow-[0_-8px_30px_hsl(var(--primary)/0.08)] backdrop-blur-md md:hidden">
      <Button
        asChild
        className="h-12 w-full rounded-full bg-accent text-base font-semibold text-accent-foreground shadow-lg shadow-accent/25 hover:bg-accent/90"
      >
        <Link to="/signup">{LANDING_STICKY_CTA_LABEL}</Link>
      </Button>
    </div>
  );
}
