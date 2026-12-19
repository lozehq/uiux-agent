// @vault VAULT_PROPRIETARY_KERNEL_SENTINEL_KINETIC_COMMAND
import { useEffect, useMemo, useState } from "react";
import { cn } from "../lib/cn";

export interface CommandAction {
  id: string;
  label: string;
  group: string;
  shortcut?: string;
  keywords?: string[];
}

export interface KineticCommandPaletteProps {
  /** Action registry searchable inside the palette */
  actions: CommandAction[];
  /** Controlled open state */
  open: boolean;
  /** Visual density and backdrop treatment */
  variant?: "floating" | "docked" | "minimal";
  /** Triggered when user selects an action via click or Enter */
  onExecuteAction: (actionId: string) => void;
  /** Triggered when user presses Escape or clicks backdrop */
  onOpenChange: (open: boolean) => void;
}

export function KineticCommandPalette({
  actions,
  open,
  variant = "floating",
  onExecuteAction,
  onOpenChange,
}: KineticCommandPaletteProps) {
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return actions;
    return actions.filter(
      (a) =>
        a.label.toLowerCase().includes(q) ||
        a.group.toLowerCase().includes(q) ||
        (a.keywords ?? []).some((k) => k.toLowerCase().includes(q)),
    );
  }, [actions, query]);

  useEffect(() => {
    const onGlobalKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        onOpenChange(!open);
      } else if (open && e.key === "Escape") {
        onOpenChange(false);
      }
    };
    window.addEventListener("keydown", onGlobalKey);
    return () => window.removeEventListener("keydown", onGlobalKey);
  }, [open, onOpenChange]);

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-50 flex items-start justify-center pt-24"
      style={{ background: "rgba(5, 7, 13, 0.72)" }}
    >
      <div
        className={cn(
          "w-full max-w-xl overflow-hidden border p-3",
          variant === "floating" && "shadow-2xl",
        )}
        style={{
          background: "var(--surface-elevated)",
          borderRadius: "var(--radius-card)",
          borderColor: "var(--border-subtle)",
        }}
      >
        <input
          autoFocus
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setActiveIndex(0);
          }}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") {
              e.preventDefault();
              setActiveIndex((i) => Math.min(filtered.length - 1, i + 1));
            } else if (e.key === "ArrowUp") {
              e.preventDefault();
              setActiveIndex((i) => Math.max(0, i - 1));
            } else if (e.key === "Enter" && filtered[activeIndex]) {
              e.preventDefault();
              onExecuteAction(filtered[activeIndex].id);
            }
          }}
          placeholder="Search commands..."
          className="w-full bg-transparent px-3 py-2 text-sm outline-none"
        />
        <ul role="listbox" className="mt-2 max-h-72 overflow-auto">
          {filtered.map((action, idx) => (
            <li
              key={action.id}
              role="option"
              aria-selected={idx === activeIndex}
              onClick={() => onExecuteAction(action.id)}
              className="flex cursor-pointer items-center justify-between rounded-lg px-3 py-2 text-sm"
            >
              <span>{action.label}</span>
              {action.shortcut ? (
                <kbd className="text-xs opacity-60">{action.shortcut}</kbd>
              ) : null}
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
