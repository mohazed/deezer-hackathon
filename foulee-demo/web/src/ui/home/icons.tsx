// Inline stroke icons for the lane 1 screens (match design/*.dc.html).
const S = { fill: 'none', stroke: 'currentColor', 'aria-hidden': true } as const;

export const IconNoCoach = () => <i className="no-coach-icon" aria-hidden="true" />;

export const IconBack = () => (
  <svg width="24" height="24" viewBox="0 0 24 24" strokeWidth="2.2" {...S}>
    <path d="M15 5l-7 7 7 7" />
  </svg>
);
export const IconChevron = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" strokeWidth="2" {...S}>
    <path d="M9 5l7 7-7 7" />
  </svg>
);
export const IconPlay = ({ size = 24 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    <path d="M8 5v14l11-7z" />
  </svg>
);
export const IconCheck = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" strokeWidth="3" {...S}>
    <path d="M5 12l5 5 9-10" />
  </svg>
);
export const IconPlus = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" strokeWidth="2.4" {...S}>
    <path d="M12 5v14M5 12h14" />
  </svg>
);
export const IconClose = () => (
  <svg width="22" height="22" viewBox="0 0 24 24" strokeWidth="2.2" {...S}>
    <path d="M6 6l12 12M18 6L6 18" />
  </svg>
);
export const IconMusic = () => (
  <svg width="20" height="20" viewBox="0 0 24 24" strokeWidth="2" {...S}>
    <path d="M9 18V5l12-2v13" />
    <circle cx="6" cy="18" r="3" />
    <circle cx="18" cy="16" r="3" />
  </svg>
);
export const IconDumbbell = () => (
  <svg width="20" height="20" viewBox="0 0 24 24" strokeWidth="2" {...S}>
    <path d="M3 10v4M6 7v10M18 7v10M21 10v4M6 12h12" />
  </svg>
);
export const IconTarget = () => (
  <svg width="20" height="20" viewBox="0 0 24 24" strokeWidth="2" {...S}>
    <circle cx="12" cy="12" r="9" />
    <circle cx="12" cy="12" r="5" />
    <circle cx="12" cy="12" r="1" />
  </svg>
);
export const IconGear = () => (
  <svg width="22" height="22" viewBox="0 0 24 24" strokeWidth="2" {...S}>
    <circle cx="12" cy="12" r="3" />
    <path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" />
  </svg>
);
export const IconHome = () => (
  <svg width="22" height="22" viewBox="0 0 24 24" strokeWidth="2" {...S}>
    <path d="M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z" />
  </svg>
);
export const IconExplore = () => (
  <svg width="22" height="22" viewBox="0 0 24 24" strokeWidth="2" {...S}>
    <circle cx="12" cy="12" r="9" />
    <path d="M15.5 8.5l-2 5-5 2 2-5z" />
  </svg>
);
export const IconHeart = ({ filled = false }: { filled?: boolean }) => (
  <svg width="22" height="22" viewBox="0 0 24 24" strokeWidth="2" {...S} fill={filled ? 'currentColor' : 'none'}>
    <path d="M12 20s-7-4.5-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.5-7 10-7 10z" />
  </svg>
);
export const IconSearch = () => (
  <svg width="22" height="22" viewBox="0 0 24 24" strokeWidth="2" {...S}>
    <circle cx="11" cy="11" r="7" />
    <path d="M20 20l-4-4" />
  </svg>
);
export const IconBell = () => (
  <svg width="22" height="22" viewBox="0 0 24 24" strokeWidth="2" {...S}>
    <path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15zM10 20.5h4" />
  </svg>
);
export const IconMore = () => (
  <svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    <circle cx="5" cy="12" r="1.8" />
    <circle cx="12" cy="12" r="1.8" />
    <circle cx="19" cy="12" r="1.8" />
  </svg>
);
export const IconShare = () => (
  <svg width="22" height="22" viewBox="0 0 24 24" strokeWidth="2" {...S}>
    <path d="M12 15V4m-4 4 4-4 4 4M5 13v6h14v-6" />
  </svg>
);
export const IconPause = ({ size = 24 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    <path d="M6 4h4.5v16H6zM13.5 4H18v16h-4.5z" />
  </svg>
);
export const IconShuffle = () => (
  <svg width="22" height="22" viewBox="0 0 24 24" strokeWidth="2" {...S}>
    <path d="M4 7h3c4 0 6 10 10 10h3M18 14.5l2.5 2.5-2.5 2.5M4 17h3c1.5 0 2.6-1.4 3.6-3.2M20 7h-3c-1.5 0-2.6 1.4-3.6 3.2M18 4.5 20.5 7 18 9.5" />
  </svg>
);
export const IconPrev = ({ size = 26 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    <path d="M19 5v14L9 12zM5 5h2.5v14H5z" />
  </svg>
);
export const IconNext = ({ size = 26 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    <path d="M5 5v14l10-7zM16.5 5h2.5v14h-2.5z" />
  </svg>
);
