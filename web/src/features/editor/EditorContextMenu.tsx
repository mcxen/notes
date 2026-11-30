import { ClipboardPaste, ClipboardType, Copy, Scissors, TextSelect } from "lucide-react";
import { MenuDivider, MenuItem, MenuList } from "../../components/Menu";
import { Popover } from "../../components/Popover";
import type { AnchorRect } from "../../hooks/useAnchoredPosition";
import type { BlockTextRange } from "./selection";
import { t } from "../../i18n";

export interface EditorContextMenuState {
  anchor: AnchorRect;
  mode: "text" | "blocks";
  blockId: string;
  range: { start: number; end: number };
  ranges: BlockTextRange[];
  selectedBlockIds: string[];
  hasSelection: boolean;
  readOnly: boolean;
}

/** Right-click context menu over the document body: standard clipboard
 *  actions plus unformatted plain-text paste. */
export function EditorContextMenu({
  state,
  onClose,
  onCut,
  onCopy,
  onPaste,
  onPastePlainText,
  onSelectAll,
}: {
  state: EditorContextMenuState;
  onClose(): void;
  onCut(): void;
  onCopy(): void;
  onPaste(): void;
  onPastePlainText(): void;
  onSelectAll(): void;
}) {
  const { anchor, hasSelection, readOnly } = state;
  return (
    <Popover
      open
      anchor={anchor}
      placement="bottom-start"
      label={t("Edit actions")}
      onDismiss={onClose}
    >
      <MenuList label={t("Edit actions")}>
        {!readOnly ? (
          <MenuItem
            icon={<Scissors size={16} />}
            label={t("Cut")}
            hint="⌘X"
            disabled={!hasSelection}
            onSelect={() => { onClose(); onCut(); }}
          />
        ) : null}
        <MenuItem
          icon={<Copy size={16} />}
          label={t("Copy")}
          hint="⌘C"
          disabled={!hasSelection}
          onSelect={() => { onClose(); onCopy(); }}
        />
        {!readOnly ? (
          <>
            <MenuItem
              icon={<ClipboardPaste size={16} />}
              label={t("Paste")}
              hint="⌘V"
              onSelect={() => { onClose(); onPaste(); }}
            />
            <MenuItem
              icon={<ClipboardType size={16} />}
              label={t("Paste as plain text")}
              hint="⌘⇧V"
              onSelect={() => { onClose(); onPastePlainText(); }}
            />
          </>
        ) : null}
        <MenuDivider />
        <MenuItem
          icon={<TextSelect size={16} />}
          label={t("Select all")}
          hint="⌘A"
          onSelect={() => { onClose(); onSelectAll(); }}
        />
      </MenuList>
    </Popover>
  );
}
