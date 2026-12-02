import { useId } from 'react';

// Barkley's mark: a friendly bot face whose antenna grows a cinnamon leaf —
// an AI helper rooted in Golden Bark's cinnamon.
// variant="mark"  → just the face, for dark backgrounds (the launcher button)
// variant="badge" → the face inside a dark circle, for light backgrounds
export default function BarkleyIcon({ size = 24, variant = 'mark', className = '' }) {
  const id = useId();
  const gold = `barkley-gold-${id}`;

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 48 48"
      fill="none"
      className={className}
      aria-hidden="true"
      focusable="false"
    >
      <defs>
        <linearGradient id={gold} x1="13" y1="16" x2="35" y2="36" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#F3D9AE" />
          <stop offset="0.55" stopColor="#DBAE72" />
          <stop offset="1" stopColor="#B87D3C" />
        </linearGradient>
      </defs>

      {variant === 'badge' && <circle cx="24" cy="24" r="24" fill="#241A10" />}

      {/* Cinnamon leaf on the antenna */}
      <path d="M24 14.5c0-3.2 2.6-5.5 6.5-5.5 0 3.3-2.7 5.5-6.5 5.5z" fill="#B87D3C" />
      <path d="M24.6 14c1.6-1.4 3.2-2.5 5-3.4" stroke="#DBAE72" strokeWidth="0.9" strokeLinecap="round" />
      <line x1="24" y1="19" x2="24" y2="14.5" stroke={`url(#${gold})`} strokeWidth="2" strokeLinecap="round" />

      {/* Ears */}
      <rect x="10.5" y="24" width="2.5" height="6" rx="1.25" fill="#DBAE72" />
      <rect x="35" y="24" width="2.5" height="6" rx="1.25" fill="#DBAE72" />

      {/* Head */}
      <rect x="13" y="19" width="22" height="17" rx="6" fill="#3A2A1B" stroke={`url(#${gold})`} strokeWidth="2" />

      {/* Face */}
      <circle cx="20" cy="26.5" r="2.2" fill="#F3D9AE" />
      <circle cx="28" cy="26.5" r="2.2" fill="#F3D9AE" />
      <path d="M21 31.2c1.8 1.2 4.2 1.2 6 0" stroke="#F3D9AE" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  );
}
