import * as React from 'react';

import { cn } from '../lib/utils';

export interface IconProps extends React.HTMLAttributes<HTMLSpanElement> {
  /** Material Symbols ligature name, e.g. `search`, `check`, `chevron_right`. */
  name: string;
  /** Pixel size. Default 20. */
  size?: number;
  /**
   * Accessible name. Omit for decorative icons (the default): they are hidden
   * from assistive technology, and the visible label beside them names the
   * control. Pass a label only when the icon is the sole content.
   */
  label?: string;
  /** Solid glyph, e.g. for the selected item in a nav. Default outlined. */
  filled?: boolean;
}

/** Material Symbols Sharp icon, self-hosted. */
export function Icon({ name, size = 20, label, filled = false, className, style, ...props }: IconProps) {
  // Optical size matched to the rendered size, at regular weight, keeps the
  // sharp corners crisp; the font's default optical size (48) looks soft at UI sizes.
  const opsz = Math.min(48, Math.max(20, size));
  return (
    <span
      data-slot="icon"
      className={cn('material-symbols-sharp shrink-0 select-none leading-none', className)}
      style={{
        fontSize: size,
        width: size,
        height: size,
        fontVariationSettings: `'FILL' ${filled ? 1 : 0}, 'wght' 400, 'GRAD' 0, 'opsz' ${opsz}`,
        ...style,
      }}
      {...(label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': true })}
      {...props}
    >
      {name}
    </span>
  );
}
