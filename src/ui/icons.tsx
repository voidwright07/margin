import type { JSX } from 'preact';

type P = { size?: number; class?: string };

const svg = (path: JSX.Element, { size = 16, class: cls }: P, fill = false) => (
  <svg
    class={cls}
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill={fill ? 'currentColor' : 'none'}
    stroke={fill ? 'none' : 'currentColor'}
    stroke-width="1.8"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"
  >
    {path}
  </svg>
);

export const IconUp = (p: P) => svg(<path d="M12 5.5 19 15H5z" />, p, true);
export const IconDown = (p: P) => svg(<path d="M12 18.5 5 9h14z" />, p, true);
export const IconGear = (p: P) =>
  svg(
    <>
      <circle cx="12" cy="12" r="3" />
      <path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" />
    </>,
    p,
  );
export const IconBookmark = (p: P & { filled?: boolean }) =>
  svg(<path d="M6 3.5h12v17l-6-4-6 4z" />, p, p.filled ?? false);
export const IconLibrary = (p: P) =>
  svg(
    <>
      <path d="M4 4.5h4v15H4zM10 4.5h4v15h-4z" />
      <path d="m16.2 5.2 3.8-1 3.1 14.6-3.8 1z" transform="translate(-2 0)" />
    </>,
    p,
  );
export const IconSearch = (p: P) =>
  svg(
    <>
      <circle cx="11" cy="11" r="6.5" />
      <path d="m20 20-4.2-4.2" />
    </>,
    p,
  );
export const IconComment = (p: P) => svg(<path d="M4.5 5.5h15v10h-8l-4.5 3.5v-3.5h-2.5z" />, p);
export const IconClose = (p: P) => svg(<path d="M6 6l12 12M18 6 6 18" />, p);
export const IconChevronLeft = (p: P) => svg(<path d="m15 5-7 7 7 7" />, p);
export const IconChevronDown = (p: P) => svg(<path d="m6 9 6 6 6-6" />, p);
export const IconChevronRight = (p: P) => svg(<path d="m9 5 7 7-7 7" />, p);
export const IconKeyboard = (p: P) =>
  svg(
    <>
      <rect x="2.5" y="6" width="19" height="12" rx="2" />
      <path d="M6 10h.01M10 10h.01M14 10h.01M18 10h.01M7 14h10" />
    </>,
    p,
  );

export const IconLink = (p: P) =>
  svg(
    <>
      <path d="M10 13a5 5 0 0 0 7.1 0l2.8-2.8a5 5 0 0 0-7.1-7.1L11.2 4.7" />
      <path d="M14 11a5 5 0 0 0-7.1 0l-2.8 2.8a5 5 0 0 0 7.1 7.1l1.6-1.6" />
    </>,
    p,
  );
export const IconCopy = (p: P) =>
  svg(
    <>
      <rect x="9" y="9" width="11" height="11" rx="2" />
      <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
    </>,
    p,
  );
export const IconBell = (p: P) =>
  svg(
    <>
      <path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9" />
      <path d="M13.73 21a2 2 0 0 1-3.46 0" />
    </>,
    p,
  );
export const IconRefresh = (p: P) =>
  svg(
    <>
      <path d="M21 12a9 9 0 1 1-2.64-6.36" />
      <path d="M21 3v6h-6" />
    </>,
    p,
  );
export const IconBriefcase = (p: P) =>
  svg(
    <>
      <rect x="3" y="7" width="18" height="13" rx="2" />
      <path d="M8 7V5a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
      <path d="M3 12h18" />
    </>,
    p,
  );
export const IconCheck = (p: P) => svg(<path d="m5 12.5 4.5 4.5L19 7.5" />, p);
export const IconExternal = (p: P) =>
  svg(
    <>
      <path d="M14 5h5v5" />
      <path d="M10 14 19 5" />
      <path d="M19 13v5a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1h5" />
    </>,
    p,
  );

/** The Margin mark: a page with a wide left margin rule. Original artwork, also used for the toolbar icon. */
export const Logo = ({ size = 22 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true">
    <rect x="1" y="1" width="30" height="30" rx="8" fill="var(--accent)" />
    <path d="M11 7v18" stroke="var(--on-accent, #fff)" stroke-width="2.6" stroke-linecap="round" />
    <path d="M16 11h8M16 16h8M16 21h5" stroke="var(--on-accent, #fff)" stroke-width="2.6" stroke-linecap="round" opacity="0.9" />
  </svg>
);
