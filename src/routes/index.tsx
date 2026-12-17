import { useMutation } from '@tanstack/react-query';
import { createFileRoute, Link, useNavigate } from '@tanstack/react-router';
import {
  Activity,
  Check,
  CloudSun,
  KeyRound,
  Music2,
  Timer,
} from 'lucide-react';

import { LumiCheckoutButton } from '@/components/lumi-checkout-button';
import { LumiDesktopStory } from '@/components/lumi-desktop-story';
import { LumiDither } from '@/components/lumi-dither';
import { LumiFrame } from '@/components/lumi-frame';
import { Reveal } from '@/components/reveal';
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from '@/components/ui/accordion';
import { Button, buttonVariants } from '@/components/ui/button';
import { toast } from '@/components/ui/toast';
import {
  claimHomepageTrial,
  getHeroTrialOffer,
} from '@/lib/lumi-licenses.functions';
import { PRICE } from '@/lib/lumi-offer';
import { errorMessage } from '@/lib/public-error';

export const Route = createFileRoute('/')({
  loader: ({ context }) =>
    context.viewer ? getHeroTrialOffer().catch(() => false) : false,
  headers: () => ({ 'Cache-Control': 'private, no-store' }),
  component: Home,
});

const features = [
  {
    icon: CloudSun,
    title: 'At a glance',
    copy: 'Check the time and weather without leaving your window.',
  },
  {
    icon: Music2,
    title: 'Now playing',
    copy: 'See what’s playing and reach your controls in one click.',
  },
  {
    icon: Activity,
    title: 'Usage in view',
    copy: 'See what’s left in your 5-hour and weekly AI windows.',
  },
];

const questions = [
  [
    'When does my trial start?',
    'Your 72 hours start when you click the free trial offer at the top of this page while signed in. There’s one trial per account.',
  ],
  [
    'Will I be charged when the trial ends?',
    `No. The trial needs no card and ends on its own. The lifetime license is a separate ${PRICE} USD purchase.`,
  ],
  [
    'Where do I find my license key?',
    'Sign in with the same account and open My licenses. Your key is there to copy whenever you need it.',
  ],
  [
    'Is the lifetime license a subscription?',
    'No. You pay once for a premium key that doesn’t expire. There are no recurring payments.',
  ],
];

function Home() {
  const { viewer } = Route.useRouteContext();
  const trialOffer = Route.useLoaderData();
  const showTrial = viewer && trialOffer;
  const navigate = useNavigate();
  const claim = useMutation({
    mutationFn: () => claimHomepageTrial(),
    onSuccess: () => navigate({ to: '/licenses' }),
    onError: (error) =>
      toast.add({ type: 'error', title: errorMessage(error) }),
  });
  const heroLabel = `${PRICE} lifetime`;
  const trial = (variant: 'default' | 'outline' = 'default') =>
    viewer ? (
      <Link
        to={showTrial ? '/' : '/licenses'}
        hash={showTrial ? 'trial-offer' : undefined}
        className={buttonVariants({ size: 'xl', variant })}
      >
        {showTrial ? 'Go to trial offer' : 'My licenses'}
      </Link>
    ) : (
      <Link
        to="/sign-up"
        search={{ next: '/#trial-offer' }}
        className={buttonVariants({ size: 'xl', variant })}
      >
        Start free trial
      </Link>
    );

  return (
    <LumiFrame>
      <main>
        <section className="lumi-hero px-5 pt-9 pb-16 text-center sm:px-6 sm:pt-14 sm:pb-24">
          <LumiDither />
          <div
            className="lumi-mascot mx-auto mb-10 sm:mb-12"
            role="img"
            aria-label="Lumi, a little blue-eyed island mascot"
          >
            <span className="lumi-mascot-eye" />
            <span className="lumi-mascot-eye" />
          </div>
          <Reveal>
            <h1 className="mx-auto max-w-[1168px] font-heading text-lumi-hero leading-[0.98] font-bold tracking-[-0.075em] text-balance">
              A Dynamic Island
              <br className="hidden sm:block" /> for Windows
            </h1>
          </Reveal>
          <Reveal delay={90}>
            <p className="mx-auto mt-6 max-w-[560px] text-lg leading-[1.45] text-balance text-muted-foreground sm:mt-7 sm:text-[23px]">
              Try Lumi free for 3 days. Keep it for {PRICE} USD.
            </p>
          </Reveal>
          <Reveal delay={160}>
            <div
              id="trial-offer"
              className="mx-auto mt-10 flex min-h-16 scroll-mt-24 items-end justify-center"
            >
              {showTrial ? (
                <Button
                  size="xl"
                  loading={claim.isPending}
                  onClick={() => claim.mutate()}
                  aria-label="free 3 day trial"
                  className="relative"
                >
                  <span className="lumi-offer-note" aria-hidden="true">
                    free 3 day trial
                  </span>
                  <span className="lumi-offer-price" aria-hidden="true">
                    {heroLabel}
                    <svg
                      className="lumi-trial-wave size-full"
                      viewBox="0 0 144 22"
                      preserveAspectRatio="none"
                      focusable="false"
                    >
                      <path
                        d="M2 14 C8 14 9 6 16 6 S24 16 32 16 S40 6 48 6 S56 16 64 16 S72 6 80 6 S88 16 96 16 S104 6 112 6 S120 16 128 16 S136 7 142 7"
                        pathLength="1"
                      />
                    </svg>
                  </span>
                </Button>
              ) : (
                <LumiCheckoutButton label={heroLabel} />
              )}
            </div>
          </Reveal>
        </section>

        <section
          className="mx-auto max-w-[1168px] px-5 pb-16 sm:px-6 sm:pb-24"
          aria-labelledby="features-title"
        >
          <h2
            id="features-title"
            className="font-heading text-lumi-section leading-none font-semibold tracking-[-0.065em]"
          >
            A little room for what matters
          </h2>
          <div className="mt-8 grid items-stretch gap-4 sm:grid-cols-3 sm:gap-6">
            {features.map(({ icon: Icon, title, copy }) => (
              <article
                key={title}
                className="rounded-lumi-panel border bg-card p-6 sm:p-8"
              >
                <Icon className="size-6 text-lumi-blue" aria-hidden="true" />
                <h3 className="mt-7 text-lg font-semibold">{title}</h3>
                <p className="mt-2 max-w-64 text-muted-foreground">{copy}</p>
              </article>
            ))}
          </div>
        </section>

        <LumiDesktopStory />

        <section
          id="pricing"
          className="mx-auto max-w-[1168px] scroll-mt-8 px-5 pt-20 pb-12 sm:px-6 sm:pt-28 sm:pb-16"
        >
          <h2 className="font-heading text-lumi-section leading-none font-semibold tracking-[-0.065em]">
            Try it or keep it
          </h2>
          <div className="mt-8 grid items-stretch gap-6 md:grid-cols-2">
            <article className="flex flex-col items-start rounded-lumi-panel border bg-card p-6 sm:p-9">
              <h3 className="inline-flex items-center gap-3 text-lg font-semibold">
                <Timer className="size-5 text-lumi-blue" /> Free trial
              </h3>
              <p className="mt-5 text-5xl font-semibold tracking-[-0.07em]">
                $0
              </p>
              <ul className="mt-6 mb-8 grid gap-3 text-muted-foreground">
                <li className="flex items-center gap-3">
                  <Check className="size-4 shrink-0 text-lumi-blue" /> 3 days
                  from the moment you get your key
                </li>
                <li className="flex items-center gap-3">
                  <Check className="size-4 shrink-0 text-lumi-blue" /> No card
                  and no automatic charge
                </li>
              </ul>
              <div className="mt-auto">{trial('outline')}</div>
            </article>
            <article className="flex flex-col items-start rounded-lumi-panel border border-lumi-blue/40 bg-card p-6 sm:p-9">
              <h3 className="inline-flex items-center gap-3 text-lg font-semibold">
                <KeyRound className="size-5 text-lumi-blue" /> Lifetime license
              </h3>
              <p className="mt-5 flex items-baseline gap-2">
                <span className="text-5xl font-semibold tracking-[-0.07em]">
                  {PRICE}
                </span>
                <span className="text-sm text-muted-foreground">USD, once</span>
              </p>
              <ul className="mt-6 mb-8 grid gap-3 text-muted-foreground">
                <li className="flex items-center gap-3">
                  <Check className="size-4 shrink-0 text-lumi-blue" /> A premium
                  key that doesn’t expire
                </li>
                <li className="flex items-center gap-3">
                  <Check className="size-4 shrink-0 text-lumi-blue" /> No
                  subscription or renewal
                </li>
              </ul>
              <div className="mt-auto">
                <LumiCheckoutButton />
              </div>
            </article>
          </div>
        </section>

        <section
          id="faq"
          className="mx-auto grid max-w-[1168px] scroll-mt-8 items-start gap-7 px-5 pt-10 pb-20 sm:px-6 md:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)] md:pt-14 md:pb-28"
        >
          <h2 className="font-heading text-lumi-section leading-none font-semibold tracking-[-0.065em]">
            License FAQ
          </h2>
          <Accordion className="border-y">
            {questions.map(([question, answer]) => (
              <AccordionItem key={question} value={question}>
                <AccordionTrigger className="min-h-14 items-center gap-4 text-base">
                  {question}
                </AccordionTrigger>
                <AccordionContent className="max-w-[58ch] pb-5 text-base text-muted-foreground">
                  {answer}
                </AccordionContent>
              </AccordionItem>
            ))}
          </Accordion>
        </section>
      </main>
    </LumiFrame>
  );
}
