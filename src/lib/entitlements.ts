/**
 * Step 4.3: paywall-ready plumbing (silent).
 *
 * Muhammad's decision (2026-12-19): build the money plumbing now so
 * charging later is a switch flip, but keep it COMPLETELY INVISIBLE
 * until then. Nothing in the UI reads these flags to show prices,
 * plans, or upgrade prompts. The only user-visible mention of future
 * fees is one clause in the Terms.
 *
 * How it works:
 * - Every employer is on the "pilot" plan, which grants every feature.
 * - PAYWALL_ENABLED is the single switch. While it is false, every
 *   feature check passes for everyone, so behaviour is identical to
 *   having no paywall at all.
 * - Relevant code paths already route through canUseEmployerFeature,
 *   so turning charging on later means: set PAYWALL_ENABLED to true,
 *   give paying employers their plan, and build the (future) UI.
 *   No other code path changes needed.
 *
 * Wired today:
 * - contactUnlock: fetchCandidateContactAccess (profileFields.ts)
 * - outreachCredits: employer-initiated new conversations
 *   (messaging.ts), with applicant chat always exempt
 * - chat contact masking: chatMessageDisplay (maskContactDetails.ts)
 *   driven by chatContactUnlocked below. While the flag is off it
 *   never masks. When the flag turns on, an employer without
 *   contactUnlock sees a job seeker's phone and email masked inside
 *   chat, with an unlock notice on that message.
 *
 * Flags defined for features that do not exist yet (jobBoosts,
 * advancedFilters, teamSeats). When those features are built, gate
 * them with canUseEmployerFeature from day one.
 *
 * Job seekers are never gated by this module. They stay free.
 */

/** The single switch. False means no paywall anywhere. */
export const PAYWALL_ENABLED = false;

export type EmployerPlan = "pilot" | "paid";

export type EmployerFeature =
  | "contactUnlock"
  | "outreachCredits"
  | "jobBoosts"
  | "advancedFilters"
  | "teamSeats";

export const EMPLOYER_FEATURES: readonly EmployerFeature[] = [
  "contactUnlock",
  "outreachCredits",
  "jobBoosts",
  "advancedFilters",
  "teamSeats",
];

/**
 * What each plan grants once the paywall is on. The pilot plan grants
 * everything, so the pilot stays fully free even if the switch is
 * flipped before paid plans are assigned.
 */
export const PLAN_FEATURES: Record<EmployerPlan, Record<EmployerFeature, boolean>> = {
  pilot: {
    contactUnlock: true,
    outreachCredits: true,
    jobBoosts: true,
    advancedFilters: true,
    teamSeats: true,
  },
  paid: {
    contactUnlock: true,
    outreachCredits: true,
    jobBoosts: true,
    advancedFilters: true,
    teamSeats: true,
  },
};

/** Pure check: may this plan use this feature right now? */
export function employerCan(
  plan: EmployerPlan,
  feature: EmployerFeature,
  paywallEnabled: boolean = PAYWALL_ENABLED
): boolean {
  if (!paywallEnabled) return true;
  return PLAN_FEATURES[plan][feature] === true;
}

/**
 * The signed-in employer's plan. Everyone is on "pilot" until paid
 * plans exist. Later this reads the plan from the employer's
 * subscription record; callers do not change.
 */
export function currentEmployerPlan(): EmployerPlan {
  return "pilot";
}

/** Convenience check used by gated code paths. */
export function canUseEmployerFeature(feature: EmployerFeature): boolean {
  return employerCan(currentEmployerPlan(), feature);
}

/**
 * May the signed-in employer see contact details inside chat
 * messages from job seekers? While the paywall is off this is always
 * true, so chat shows everything exactly as today. When the paywall
 * turns on, an employer without the contactUnlock feature sees those
 * details masked in chat until they unlock. The rest of the message
 * stays visible either way, and job seekers always see their own
 * messages in full.
 */
export function chatContactUnlocked(
  paywallEnabled: boolean = PAYWALL_ENABLED,
  plan: EmployerPlan = currentEmployerPlan()
): boolean {
  return employerCan(plan, "contactUnlock", paywallEnabled);
}
