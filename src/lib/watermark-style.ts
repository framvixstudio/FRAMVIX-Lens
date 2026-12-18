import type { CSSProperties } from 'react';
import type { WatermarkSettings } from './types';

export function getWatermarkOverlayStyle(settings: Partial<WatermarkSettings>): CSSProperties {
  const clamp = (value: unknown, fallback: number, min: number, max: number) => {
    const number = typeof value === 'number' && Number.isFinite(value) ? value : fallback;
    return Math.min(max, Math.max(min, number));
  };
  const position = settings.position ?? 'bottom-right';
  const centered = position === 'center';

  return {
    width: clamp(settings.sizePercent, 18, 5, 35) + '%',
    maxWidth: 'none',
    maxHeight: '28%',
    opacity: clamp(settings.opacity, 72, 8, 100) / 100,
    left: position.includes('left') ? '3%' : centered ? '50%' : 'auto',
    right: position.includes('right') ? '3%' : 'auto',
    top: position.includes('top') ? '3%' : centered ? '50%' : 'auto',
    bottom: position.includes('bottom') ? '3%' : 'auto',
    transform: centered ? 'translate(-50%, -50%)' : 'none',
  };
}
