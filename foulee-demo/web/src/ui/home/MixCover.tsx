// Deezer-style flat playlist cover: one colour field, a condensed title, the lead artist in a round crop.
import type { CSSProperties, ReactNode } from 'react';

export function MixCover({
  title,
  color,
  img,
  size,
  className = '',
  children,
}: {
  title: string;
  color: string;
  img?: string;
  /** px; omitted = fills its box (CSS decides) */
  size?: number;
  className?: string;
  children?: ReactNode;
}) {
  const style: CSSProperties = { background: color, ...(size ? { width: size, height: size } : {}) };
  return (
    <span className={`dzc ${className}`} style={style} aria-hidden="true">
      <span className="dzc-t">{title}</span>
      {img && <img className="dzc-img" src={img} alt="" loading="lazy" />}
      {children}
    </span>
  );
}
