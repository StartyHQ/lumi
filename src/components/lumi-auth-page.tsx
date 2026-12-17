import { Link } from '@tanstack/react-router';

import { AuthFlow } from '@/components/auth-flow';
import { LumiFrame } from '@/components/lumi-frame';
import { Reveal } from '@/components/reveal';

export function LumiAuthPage({
  start,
  next,
  lastMethod,
}: {
  start: 'sign-in' | 'sign-up';
  next: string;
  lastMethod: 'email' | 'google' | null;
}) {
  return (
    <LumiFrame account>
      <main className="mx-auto grid w-full max-w-[1440px] flex-1 items-stretch gap-1 px-4 pt-4 pb-6 md:grid-cols-[minmax(0,440px)_minmax(0,1fr)] md:pb-4">
        <figure className="relative min-h-52 overflow-hidden rounded-lumi-panel bg-card md:col-start-2 md:row-start-1 md:min-h-[580px]">
          <img
            src="/images/lumi-license-art.webp"
            alt="Glossy dark island silhouette suspended above folded blue light"
            width={1024}
            height={768}
            className="absolute inset-0 size-full object-cover"
          />
          <figcaption className="absolute right-4 bottom-4 rounded-(--button-radius) bg-background/80 px-3 py-1.5 text-xs text-foreground">
            Lumi brand artwork
          </figcaption>
        </figure>
        <div className="mx-auto flex w-full max-w-[360px] items-center px-2 py-9 md:col-start-1 md:row-start-1">
          <Reveal className="w-full">
            <AuthFlow
              start={start}
              revealEmail
              lastMethod={lastMethod}
              next={next}
              entry="full"
              google="last"
              labels="shown"
              align="start"
              title="Sign in to Lumi"
              signUpTitle="Get your Lumi license"
              description="Your trial and lifetime keys are kept in My licenses."
              headingClassName="font-heading tracking-tight"
              aside={<Link to="/">Explore Lumi</Link>}
            />
          </Reveal>
        </div>
      </main>
    </LumiFrame>
  );
}
