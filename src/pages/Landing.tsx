import { useState } from "react";
import { Link, Navigate } from "react-router-dom";
import { ArrowRight, ChevronDown, MessageCircle, UserPlus, Video } from "lucide-react";
import Logo from "@/components/Logo";
import { Button } from "@/components/ui/button";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import DemoVideo from "@/components/landing/DemoVideo";
import LandingStickyCta from "@/components/landing/LandingStickyCta";
import { useAuth } from "@/lib/authCache";
import {
  LANDING_DEMOS,
  LANDING_FAQS,
  LANDING_FINAL_CTA,
  LANDING_FOUNDER_STORY,
  LANDING_HERO,
  LANDING_HERO_DEMO,
  LANDING_STEPS,
} from "@/lib/landingContent";

/**
 * Step 3.5 — video-first landing page: show, don't tell.
 * Hero demo video, 3-step visual strip, two example clips, 6-question
 * FAQ. Copy lives in @/lib/landingContent (kept short and factual —
 * no invented quotes or numbers).
 */

const stepIcons = [UserPlus, Video, MessageCircle] as const;

function OrangeCta({ label, href }: { label: string; href: string }) {
  return (
    <Button
      size="lg"
      asChild
      className="h-12 rounded-full bg-accent px-8 text-base font-semibold text-accent-foreground shadow-lg shadow-accent/30 hover:bg-accent/90"
    >
      <Link to={href}>
        {label}
        <ArrowRight className="ml-2 h-4 w-4" aria-hidden />
      </Link>
    </Button>
  );
}

/**
 * Founder story with about the first quarter visible. The rest
 * stays in the DOM (hidden until expanded) so search engines and
 * the disclosure pattern both see the full text, while visitors
 * who do not want a long read only see the opening.
 */
function FounderStory() {
  const [expanded, setExpanded] = useState(false);
  return (
    <div className="rounded-2xl border border-border bg-card p-6 text-center shadow-sm sm:p-8">
      <h2 className="font-heading text-2xl font-bold tracking-tight text-foreground">
        {LANDING_FOUNDER_STORY.heading}
      </h2>
      {LANDING_FOUNDER_STORY.visibleParagraphs.map((paragraph) => (
        <p key={paragraph} className="mt-4 leading-relaxed text-muted-foreground">
          {paragraph}
        </p>
      ))}
      <div id="founder-story-more" hidden={!expanded}>
        {LANDING_FOUNDER_STORY.moreParagraphs.map((paragraph) => (
          <p key={paragraph} className="mt-4 leading-relaxed text-muted-foreground">
            {paragraph}
          </p>
        ))}
        <p className="mt-4 text-xs leading-relaxed text-muted-foreground/80">
          {LANDING_FOUNDER_STORY.sources}
        </p>
      </div>
      <Button
        type="button"
        variant="ghost"
        aria-expanded={expanded}
        aria-controls="founder-story-more"
        onClick={() => setExpanded((value) => !value)}
        className="mt-4 h-10 rounded-full px-5 font-semibold text-accent-foreground hover:bg-accent/10"
      >
        {expanded ? LANDING_FOUNDER_STORY.readLessLabel : LANDING_FOUNDER_STORY.readMoreLabel}
        <ChevronDown
          className={`ml-1.5 h-4 w-4 transition-transform duration-300 ${expanded ? "rotate-180" : ""}`}
          aria-hidden
        />
      </Button>
      <p className="mt-2 text-sm font-semibold text-foreground">{LANDING_FOUNDER_STORY.signoff}</p>
    </div>
  );
}

export default function Landing() {
  const { ready, userId } = useAuth();
  if (!ready) return null;
  if (userId) return <Navigate to="/feed" replace />;

  return (
    <div className="min-h-screen overflow-x-hidden bg-background pb-24 md:pb-0">
      <header className="sticky top-0 z-40 border-b border-border/60 bg-background/80 backdrop-blur-md supports-[backdrop-filter]:bg-background/70">
        <div className="container flex h-14 items-center justify-between sm:h-16">
          <Logo size="md" href="/" />
          <div className="flex items-center gap-2">
            <Button variant="ghost" asChild className="h-10">
              <Link to="/signin">Sign in</Link>
            </Button>
            <Button
              asChild
              className="h-10 rounded-full bg-accent px-5 font-semibold text-accent-foreground shadow-md shadow-accent/25 hover:bg-accent/90"
            >
              <Link to="/signup">Create profile</Link>
            </Button>
          </div>
        </div>
      </header>

      {/* Hero — headline, one line, one orange button, real demo video */}
      <section className="landing-mesh relative border-b border-border/50">
        <div className="container pb-14 pt-10 lg:pb-20 lg:pt-16">
          <div className="grid items-center gap-10 lg:grid-cols-2 lg:gap-14">
            <div className="landing-fade-up text-center lg:text-left">
              <span className="mb-5 inline-flex items-center gap-1.5 rounded-full border border-accent/30 bg-accent/10 px-3 py-1 text-xs font-bold uppercase tracking-wider text-accent-foreground">
                {LANDING_HERO.badge}
              </span>
              <h1 className="font-heading text-3xl font-bold leading-[1.1] tracking-tight text-foreground sm:text-4xl lg:text-[2.85rem]">
                {LANDING_HERO.headline}
              </h1>
              <p className="mx-auto mt-4 max-w-xl text-base leading-relaxed text-muted-foreground sm:text-lg lg:mx-0">
                {LANDING_HERO.subtext}
              </p>
              <div className="landing-fade-up landing-delay-2 mt-8 flex justify-center lg:justify-start">
                <OrangeCta label={LANDING_HERO.ctaLabel} href={LANDING_HERO.ctaHref} />
              </div>
            </div>

            <div className="landing-fade-up landing-delay-3">
              <DemoVideo demo={LANDING_HERO_DEMO} preload="metadata" />
            </div>
          </div>
        </div>
      </section>

      {/* 3-step visual strip */}
      <section id="how-it-works" className="scroll-mt-16 py-12 lg:py-16">
        <div className="container max-w-4xl">
          <h2 className="text-center font-heading text-2xl font-bold tracking-tight text-foreground sm:text-3xl">
            How it works
          </h2>
          <ol className="mt-10 grid grid-cols-3 gap-3 sm:gap-6">
            {LANDING_STEPS.map((step, i) => {
              const Icon = stepIcons[i];
              return (
                <li key={step.n} className="text-center">
                  {/* CSS phone frame — illustrative, not a product screenshot */}
                  <div className="mx-auto w-full max-w-[150px] rounded-[1.4rem] bg-primary p-1 shadow-lg shadow-primary/20">
                    <div className="flex aspect-[9/14] flex-col items-center justify-center gap-2 rounded-[1.15rem] bg-gradient-to-b from-primary-foreground/15 to-primary-foreground/5 px-2">
                      <span className="flex h-10 w-10 items-center justify-center rounded-full bg-accent text-accent-foreground sm:h-12 sm:w-12">
                        <Icon className="h-5 w-5 sm:h-6 sm:w-6" aria-hidden />
                      </span>
                      <span className="text-[11px] font-bold leading-tight text-primary-foreground sm:text-xs">
                        {step.title}
                      </span>
                    </div>
                  </div>
                  <p className="mt-3 text-xs leading-snug text-muted-foreground sm:text-sm">
                    <span className="font-bold text-foreground">{step.n}. </span>
                    {step.line}
                  </p>
                </li>
              );
            })}
          </ol>
        </div>
      </section>

      {/* Two demo clips side by side */}
      <section className="border-y border-border/60 bg-muted/40 py-12 lg:py-16">
        <div className="container max-w-4xl">
          <h2 className="text-center font-heading text-2xl font-bold tracking-tight text-foreground sm:text-3xl">
            See it in action
          </h2>
          <div className="mt-10 grid grid-cols-2 gap-3 sm:gap-8">
            {LANDING_DEMOS.map((demo) => (
              <div key={demo.id} className="text-center">
                <h3 className="font-heading text-base font-bold text-foreground sm:text-lg">
                  {demo.audience}
                </h3>
                <DemoVideo demo={demo} preload="none" className="mt-4" />
                <p className="mx-auto mt-3 max-w-[300px] text-xs leading-snug text-muted-foreground sm:text-sm sm:text-balance">
                  {demo.caption}
                </p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* FAQ — 6 questions, short answers */}
      <section id="faq" className="container max-w-2xl scroll-mt-16 py-12 lg:py-16">
        <h2 className="text-center font-heading text-2xl font-bold tracking-tight text-foreground sm:text-3xl">
          Questions
        </h2>
        <div className="mt-8 rounded-2xl border border-border bg-card p-2 shadow-sm sm:p-4">
          <Accordion type="single" collapsible>
            {LANDING_FAQS.map((item, i) => (
              <AccordionItem key={item.q} value={`faq-${i}`} className="border-border/60 px-2">
                <AccordionTrigger className="text-left text-base font-semibold hover:no-underline">
                  {item.q}
                </AccordionTrigger>
                <AccordionContent className="pb-4 leading-relaxed text-muted-foreground">
                  {item.a}
                </AccordionContent>
              </AccordionItem>
            ))}
          </Accordion>
        </div>
      </section>

      {/* Founder story, approved with Muhammad 2026-12-27 */}
      <section className="container max-w-2xl pb-4 lg:pb-8">
        <FounderStory />
      </section>

      {/* Final CTA */}
      <section className="container pb-14 lg:pb-20">
        <div className="mx-auto max-w-xl text-center">
          <h2 className="font-heading text-2xl font-bold text-foreground sm:text-3xl">
            {LANDING_FINAL_CTA.headline}
          </h2>
          <p className="mt-2 text-muted-foreground">{LANDING_FINAL_CTA.line}</p>
          <div className="mt-6 flex justify-center">
            <OrangeCta label={LANDING_FINAL_CTA.ctaLabel} href={LANDING_FINAL_CTA.ctaHref} />
          </div>
        </div>
      </section>

      <footer className="border-t border-border bg-muted/30 py-8">
        <div className="container flex flex-col items-center justify-between gap-4 text-sm text-muted-foreground sm:flex-row">
          <div className="flex items-center gap-2">
            <Logo variant="icon" size="sm" href="/" />
            <p>© {new Date().getFullYear()} Reelcruiter</p>
          </div>
          <nav className="flex flex-wrap justify-center gap-x-6 gap-y-2">
            <Link to="/about" className="font-medium transition-colors hover:text-foreground">
              About
            </Link>
            <Link to="/contact" className="font-medium transition-colors hover:text-foreground">
              Contact
            </Link>
            <Link to="/privacy" className="transition-colors hover:text-foreground">
              Privacy Policy
            </Link>
            <Link to="/terms" className="transition-colors hover:text-foreground">
              Terms of Service
            </Link>
          </nav>
        </div>
      </footer>

      <LandingStickyCta />
    </div>
  );
}
