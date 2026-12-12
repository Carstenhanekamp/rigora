import { Button as AriaButton, type ButtonProps as AriaButtonProps } from "react-aria-components";

const variants = {
  primary: "bg-accent-6 text-white hover:bg-accent-5",
  secondary: "bg-bg text-fg border border-line hover:bg-surface",
  ghost: "text-fg-2 hover:bg-surface-hover hover:text-fg",
};

export interface ButtonProps extends Omit<AriaButtonProps, "className"> {
  variant?: keyof typeof variants;
  className?: string;
}

export function Button({ variant = "secondary", className = "", ...props }: ButtonProps) {
  return (
    <AriaButton
      {...props}
      className={`inline-flex h-(--size-button) items-center gap-1.5 whitespace-nowrap rounded-full px-3 text-(length:--text-ui) font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-accent-4 data-pressed:scale-[.97] disabled:opacity-50 ${variants[variant]} ${className}`}
    />
  );
}
