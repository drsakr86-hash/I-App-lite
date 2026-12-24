// Line icons drawn as SVG. The text symbols used before (⏻ ⊞ ☰) depend on the phone's fonts: on some Android phones
// the first was blank, and the other two had no colour of their own, so they came out black on the dark bar.
import React from 'react';

const PATHS = {
  power: 'M12 3v9M6.3 6.8a8 8 0 1 0 11.4 0',
  grid: 'M4 4h6.5v6.5H4zM13.5 4H20v6.5h-6.5zM4 13.5h6.5V20H4zM13.5 13.5H20V20h-6.5z',
  menu: 'M4 6.5h16M4 12h16M4 17.5h16'
};

export default function LineIcon({ name, size = 18 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2"
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false" style={{ display: 'block' }}>
      <path d={PATHS[name]} />
    </svg>
  );
}
