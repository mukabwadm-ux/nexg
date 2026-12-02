import type { ReactNode } from 'react';

/**
 * A form that is on screen before its scripts have arrived.
 *
 * Until they have, nothing typed could be kept: the page would overwrite it
 * the moment it took over. So the form is shown but cannot be typed into
 * (`inert`), dimmed a little, and opens up as soon as the page is ready.
 */
export function FormUntilReady({ ready, children }: { ready: boolean; children: ReactNode }) {
  /* React 18 has no `inert` prop; the attribute itself is what browsers read. */
  const hold: Record<string, string> = ready ? {} : { inert: '' };
  return (
    <div
      {...hold}
      aria-busy={!ready}
      className={
        ready ? 'transition-opacity duration-200' : 'cursor-progress opacity-60 transition-opacity'
      }
    >
      {children}
    </div>
  );
}
