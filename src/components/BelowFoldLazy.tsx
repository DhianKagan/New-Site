import { useEffect, useRef, useState, type ReactNode } from 'react';

interface BelowFoldLazyProps {
  children: ReactNode;
  minHeight?: number;
  rootMargin?: string;
}

export function BelowFoldLazy({
  children,
  minHeight = 320,
  rootMargin = '500px 0px',
}: BelowFoldLazyProps) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const [mounted, setMounted] = useState(
    () => typeof window !== 'undefined' && typeof IntersectionObserver === 'undefined',
  );

  useEffect(() => {
    if (mounted) return;
    const node = hostRef.current;
    if (!node || typeof IntersectionObserver === 'undefined') {
      setMounted(true);
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          observer.disconnect();
          setMounted(true);
        }
      },
      { rootMargin },
    );

    observer.observe(node);
    return () => observer.disconnect();
  }, [mounted, rootMargin]);

  if (mounted) {
    return <div className="ec-cv-auto">{children}</div>;
  }

  return (
    <div
      ref={hostRef}
      className="ec-cv-auto"
      style={{ minHeight }}
      aria-hidden="true"
    />
  );
}
