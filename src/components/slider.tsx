import type { CSSProperties } from 'react';

interface SliderProps {
  value: number;
  min?: number;
  max: number;
  onChange: (value: number) => void;
  ariaLabel: string;
  step?: number;
}

/**
 * Range input styled as a hairline meter. The filled portion is drawn with a
 * CSS gradient driven by `--fill`, so no extra DOM and no layout thrash.
 */
export function Slider({ value, min = 0, max, onChange, ariaLabel, step }: SliderProps) {
  const span = max - min;
  const fill = span > 0 ? Math.min(100, Math.max(0, ((value - min) / span) * 100)) : 0;
  return (
    <input
      type="range"
      className="slider"
      min={min}
      max={max}
      step={step ?? 'any'}
      value={value}
      aria-label={ariaLabel}
      style={{ '--fill': `${fill}%` } as CSSProperties}
      onChange={(event) => onChange(Number(event.target.value))}
    />
  );
}
