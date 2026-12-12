import type { ReactNode } from "react";

interface ButtonProps {
  variant?: "primary" | "secondary";
  onClick?: () => void;
  children: ReactNode;
}

export function Button({ variant = "primary", onClick, children }: ButtonProps) {
  return (
    <button className={variant} onClick={onClick}>
      {children}
    </button>
  );
}
