import * as React from "react";
import { cn } from "@/lib/utils";

type Variant = "primary" | "secondary" | "ghost" | "danger";
type Size = "sm" | "md" | "lg";

const variants: Record<Variant, string> = {
  // A raised pill: the solid bottom shadow makes it feel pressable, and it sinks on press.
  primary:
    "bg-accent text-on-accent font-bold shadow-[0_4px_0_0_var(--color-accent-deep),0_14px_26px_-14px_var(--color-accent-deep)] hover:-translate-y-px hover:brightness-105 active:translate-y-[3px] active:shadow-[0_1px_0_0_var(--color-accent-deep)] disabled:translate-y-0 disabled:opacity-50 disabled:shadow-none",
  secondary: "bg-surface text-ink font-semibold shadow-[0_0_0_1px_var(--color-line),0_6px_16px_-10px_rgba(80,30,15,0.35)] hover:shadow-[0_0_0_1px_var(--color-ink-soft)] disabled:opacity-50",
  ghost: "text-ink-soft font-semibold hover:text-ink hover:bg-ink/5",
  danger: "bg-danger text-white font-semibold hover:bg-danger/90",
};
const sizes: Record<Size, string> = {
  sm: "h-9 px-4 text-sm",
  md: "h-11 px-6 text-[15px]",
  lg: "h-14 px-8 text-base",
};

export function buttonClasses(variant: Variant = "primary", size: Size = "md", className?: string) {
  return cn(
    "inline-flex items-center justify-center gap-2 rounded-full transition-[transform,box-shadow,background-color,filter] duration-150 disabled:cursor-not-allowed select-none",
    variants[variant],
    sizes[size],
    className,
  );
}

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  size?: Size;
  loading?: boolean;
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(({ className, variant, size, loading, children, disabled, ...props }, ref) => (
  <button ref={ref} className={buttonClasses(variant, size, className)} disabled={disabled || loading} aria-busy={loading || undefined} {...props}>
    {loading && <span className="size-4 animate-spin rounded-full border-2 border-current border-r-transparent" aria-hidden />}
    {/* Wrapped so browser page translation (which swaps text nodes for <font>) can't break inserting the spinner. */}
    <span className="contents">{children}</span>
  </button>
));
Button.displayName = "Button";
