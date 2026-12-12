import type { ReactNode } from "react";

// A copy of Button with a bolder look: the near-duplicate the components overview should flag.
export function PrimaryButton({ variant, onClick, children }: { variant?: "primary"; onClick?: () => void; children: ReactNode }) {
  return (
    <button className={`bold ${variant}`} onClick={onClick}>
      {children}
    </button>
  );
}
