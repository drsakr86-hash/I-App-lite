// The clinic logo on its light-blue tile (same look as the Android app icon). The tile is light in every theme,
// because the logo's dark blue disappears on the dark one. Decorative: the app name is always written next to it.
import React from 'react';
import { C } from '../modules/theme/index.js';
import { BRAND_LOGO } from './brand-logo.js';

export default function BrandMark({ size, glow, style }) {
  return (
    <div style={{
      width: size, height: size, borderRadius: Math.round(size * 0.28), flexShrink: 0,
      background: 'linear-gradient(135deg,#E3EBF3,#A9D3EA)',
      display: 'flex', alignItems: 'center', justifyContent: 'center',
      boxShadow: glow ? `0 0 ${glow}px ${C.accent}55` : undefined, ...style
    }}>
      <img src={BRAND_LOGO} alt="" draggable={false} style={{ height: '76%', display: 'block' }} />
    </div>
  );
}
