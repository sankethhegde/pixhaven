// 1.2.7 (PIX-22): a button that leans toward the pointer (Magnetic), catches the light as you come near (Shine Sweep)
// and presses down (3D Push). Still with "reduce motion" on. Styles: .ph-push in craft.css.
import { useRef, type ButtonHTMLAttributes, type PointerEvent, type ReactNode } from 'react';

const PULL = 0.3;
export function PushButton({ children, className = '', ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { children: ReactNode }) {
  const btn = useRef<HTMLButtonElement>(null);
  const lean = (e: PointerEvent<HTMLSpanElement>) => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const r = e.currentTarget.getBoundingClientRect();
    btn.current?.style.setProperty('--px', `${((e.clientX - r.left - r.width / 2) * PULL).toFixed(1)}px`);
    btn.current?.style.setProperty('--py', `${((e.clientY - r.top - r.height / 2) * PULL).toFixed(1)}px`);
  };
  const rest0 = () => { btn.current?.style.removeProperty('--px'); btn.current?.style.removeProperty('--py'); };
  return (
    <span className="ph-push-zone" onPointerMove={lean} onPointerLeave={rest0}>
      <button ref={btn} type="button" {...rest} className={`ph-push ${className}`}><span className="ph-push-top">{children}</span></button>
    </span>
  );
}
