import { ToggleButton, ToggleButtonGroup } from "react-aria-components";

// Pill switch between a few views (Structuur board: Graaf | Lijst).
export function Segmented<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: { id: T; label: string }[];
  value: T;
  onChange: (id: T) => void;
}) {
  return (
    <ToggleButtonGroup
      aria-label={label}
      selectionMode="single"
      disallowEmptySelection
      selectedKeys={[value]}
      onSelectionChange={(keys) => onChange([...keys][0] as T)}
      className="inline-flex rounded-full bg-surface-hover p-0.5"
    >
      {options.map((o) => (
        <ToggleButton
          key={o.id}
          id={o.id}
          className="h-6 rounded-full px-3 text-(length:--text-sm) font-medium text-fg-2 outline-none focus-visible:ring-2 focus-visible:ring-accent-4 data-selected:bg-bg data-selected:text-fg data-selected:shadow-[0_0_0_1px_var(--line)]"
        >
          {o.label}
        </ToggleButton>
      ))}
    </ToggleButtonGroup>
  );
}
