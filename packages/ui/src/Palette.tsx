import { Autocomplete, Dialog, Header, Input, Menu, MenuItem, MenuSection, Modal, ModalOverlay, SearchField } from "react-aria-components";

export interface PaletteEntry {
  id: string;
  group: string;
  label: string;
  detail?: string; // a path or file name
}

// Search palette over the app (⌘K). The caller filters; groups show in the order of `items`.
// Arrows move through the results while the field keeps focus; Enter picks, Escape closes.
export function Palette({
  isOpen,
  onClose,
  label,
  query,
  onQueryChange,
  items,
  onPick,
}: {
  isOpen: boolean;
  onClose: () => void;
  label: string;
  query: string;
  onQueryChange: (q: string) => void;
  items: PaletteEntry[];
  onPick: (item: PaletteEntry) => void;
}) {
  const groups = [...new Set(items.map((i) => i.group))];
  return (
    <ModalOverlay isOpen={isOpen} onOpenChange={(open) => !open && onClose()} isDismissable className="fixed inset-0 z-50 flex items-start justify-center bg-overlay px-4 pt-[12vh]">
      <Modal className="w-full max-w-[560px] overflow-hidden rounded-(--radius-card) bg-bg shadow-(--shadow-sidebar)">
        <Dialog aria-label={label} className="outline-none">
          <Autocomplete inputValue={query} onInputChange={onQueryChange}>
            <SearchField aria-label={label} autoFocus className="flex h-12 items-center gap-2.5 border-b border-line px-4 text-fg-2">
              <svg aria-hidden="true" width="16" height="16" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                <circle cx="9" cy="9" r="5.5" />
                <path d="m13.2 13.2 4 4" />
              </svg>
              <Input placeholder={label} className="min-w-0 flex-1 bg-transparent text-(length:--text-md) text-fg outline-none placeholder:text-fg-3 [&::-webkit-search-cancel-button]:hidden" />
            </SearchField>
            <Menu
              aria-label={label}
              onAction={(id) => {
                const item = items.find((i) => i.id === id);
                if (item) onPick(item);
              }}
              renderEmptyState={() => <div className="px-3 py-6 text-center text-fg-2">Niets gevonden</div>}
              className="max-h-[50vh] overflow-y-auto p-1.5 text-(length:--text-ui) outline-none"
            >
              {groups.map((g) => (
                <MenuSection key={g} id={g}>
                  <Header className="px-2 pt-2 pb-0.5 text-(length:--text-sm) font-medium text-fg-3">{g}</Header>
                  {items
                    .filter((i) => i.group === g)
                    .map((i) => (
                      <MenuItem key={i.id} id={i.id} textValue={i.label} className="flex min-h-8 items-center gap-3 rounded-lg px-2 py-1 outline-none data-focused:bg-surface-hover">
                        <span className="min-w-0 flex-1 truncate font-medium">{i.label}</span>
                        {i.detail && <span className="max-w-[50%] truncate font-mono text-(length:--text-xs) text-fg-2">{i.detail}</span>}
                      </MenuItem>
                    ))}
                </MenuSection>
              ))}
            </Menu>
          </Autocomplete>
        </Dialog>
      </Modal>
    </ModalOverlay>
  );
}
