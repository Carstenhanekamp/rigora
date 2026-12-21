import { CycleB } from "./CycleB";

export function CycleA({ again }: { again?: boolean }) {
  return again ? null : <CycleB />;
}
