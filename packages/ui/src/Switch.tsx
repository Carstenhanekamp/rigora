import { Switch as AriaSwitch } from "react-aria-components";

// On/off switch (MCP board: a tool per row). The label is for screen readers; the row shows the name.
export function Switch({ label, isSelected, isDisabled, onChange }: { label: string; isSelected: boolean; isDisabled?: boolean; onChange: (on: boolean) => void }) {
  return (
    <AriaSwitch aria-label={label} isSelected={isSelected} isDisabled={isDisabled} onChange={onChange} className="group inline-flex outline-none data-disabled:opacity-50">
      <span className="relative h-[18px] w-8 rounded-full bg-surface-hover shadow-[inset_0_0_0_1px_var(--line)] transition-colors group-data-selected:bg-accent-6 group-data-focus-visible:ring-2 group-data-focus-visible:ring-accent-4">
        <span className="absolute top-0.5 left-0.5 size-3.5 rounded-full bg-bg shadow-sm transition-transform group-data-selected:translate-x-3.5" />
      </span>
    </AriaSwitch>
  );
}
