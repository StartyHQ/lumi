import { createFileRoute, Link } from '@tanstack/react-router';
import { Check, KeyRound, Timer } from 'lucide-react';

import { LumiCheckoutButton } from '@/components/lumi-checkout-button';
import { LumiFrame } from '@/components/lumi-frame';
import { Reveal } from '@/components/reveal';
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from '@/components/ui/accordion';
import { buttonVariants } from '@/components/ui/button';
import { PRICE } from '@/lib/lumi-offer';

export const Route = createFileRoute('/')({ component: Home });

const questions = [
  [
    'When does my trial start?',
    'Your 72 hours start when you issue the trial key from My licenses. There’s one trial per account.',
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
  const trial = (variant: 'default' | 'outline' = 'default') =>
    viewer ? (
      <Link
        to="/licenses"
        preload={false}
        className={buttonVariants({ size: 'xl', variant })}
      >
        My licenses
      </Link>
    ) : (
      <Link
        to="/sign-up"
        search={{ next: '/licenses' }}
        className={buttonVariants({ size: 'xl', variant })}
      >
        Start free trial
      </Link>
    );

  return (
    <LumiFrame>
      <main>
        <section className="mx-auto max-w-[1168px] px-5 pt-16 text-center sm:px-6 sm:pt-[108px]">
          <Reveal>
            <h1 className="font-heading text-lumi-hero leading-[0.98] font-bold tracking-[-0.075em] text-balance">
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
            <div className="mx-auto mt-8 grid max-w-72 items-stretch gap-3 sm:flex sm:max-w-none sm:items-center sm:justify-center">
              {trial()}
              <LumiCheckoutButton variant="outline" short />
            </div>
          </Reveal>
          <figure className="mt-11 sm:mt-14">
            <div className="relative overflow-hidden rounded-lumi-panel border border-input">
              <img
                src="/images/lumi-island-concept.webp"
                alt="Concept art of a slim dark island along the top of a blue Windows-inspired desktop"
                width={1536}
                height={864}
                fetchPriority="high"
                className="h-[240px] w-full object-cover object-top sm:h-[420px]"
              />
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 bg-linear-to-t from-background/85 via-background/0 to-background/0"
              />
            </div>
            <figcaption className="mt-3 text-right text-xs text-muted-foreground">
              Lumi concept illustration
            </figcaption>
          </figure>
        </section>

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
