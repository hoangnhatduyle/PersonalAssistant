import type { ButtonHTMLAttributes, Ref } from "react";

type ButtonVariant = "primary" | "secondary" | "ghost" | "destructive" | "success";
type ButtonSize = "sm" | "md" | "icon";

type Props = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: ButtonVariant;
  size?: ButtonSize;
  isLoading?: boolean;
  ref?: Ref<HTMLButtonElement>;
};

const VARIANT_CLASSES: Record<ButtonVariant, string> = {
  primary:
    "bg-accent-indigo text-white hover:bg-accent-indigo/90 focus-visible:outline-accent-indigo",
  secondary:
    "border border-panel-border bg-panel text-text-primary hover:border-panel-border-hover focus-visible:outline-panel-border-hover",
  ghost: "text-text-secondary hover:text-text-primary hover:bg-panel focus-visible:outline-panel-border-hover",
  destructive: "bg-status-urgent text-white hover:bg-status-urgent/90 focus-visible:outline-status-urgent",
  // status-ok is a bright teal — dark text keeps contrast readable (white-on-teal fails WCAG).
  success: "bg-status-ok text-bg-void hover:bg-status-ok/90 focus-visible:outline-status-ok",
};

const SIZE_CLASSES: Record<ButtonSize, string> = {
  sm: "px-3 py-1.5 text-sm",
  md: "px-4 py-2 text-sm",
  icon: "h-7 w-7 p-0 text-sm",
};

export function Button({
  variant = "primary",
  size = "md",
  isLoading = false,
  disabled,
  className = "",
  children,
  ...rest
}: Props) {
  return (
    <button
      type="button"
      disabled={disabled || isLoading}
      className={`inline-flex items-center justify-center gap-2 rounded-control font-medium transition-colors outline-offset-2 disabled:cursor-not-allowed disabled:opacity-50 ${VARIANT_CLASSES[variant]} ${SIZE_CLASSES[size]} ${className}`}
      {...rest}
    >
      {isLoading && (
        <span
          aria-hidden="true"
          className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-current border-t-transparent"
        />
      )}
      {children}
    </button>
  );
}
