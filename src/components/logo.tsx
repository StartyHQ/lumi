import { PendingMark } from '@/components/page-pending';

export function Logo() {
  return (
    <span className="inline-flex items-center gap-2 font-heading text-xl leading-none font-bold tracking-tight">
      <PendingMark>
        <svg
          aria-hidden="true"
          viewBox="0 0 24 24"
          className="size-5 text-lumi-blue"
          fill="currentColor"
        >
          <path d="M5 2v12a8 8 0 0 0 8 8h8v-4h-8a4 4 0 0 1-4-4V2z" />
        </svg>
      </PendingMark>
      <span data-slot="name">Lumi</span>
    </span>
  );
}
