// @vault VAULT_PROPRIETARY_KERNEL_SENTINEL_SPOTLIGHT_BENTO
import type { PointerEvent, ReactNode } from "react";
import { useCallback } from "react";
import { cn } from "../lib/cn";

export interface BentoItem {
  id: string;
  title: string;
  description: string;
  colSpan?: 1 | 2;
  badge?: string;
  visual?: ReactNode;
}

export interface SpotlightBentoProps {
  /** Cards displayed inside the asymmetric Bento grid */
  items: BentoItem[];
  /** Visual surface treatment for cards */
  variant?: "glass" | "elevated" | "wireframe";
  /** Spotlight radius in pixels */
  spotlightRadius?: number;
  /** Fired when user selects a Bento card */
  onSelectItem?: (itemId: string) => void;
  /** Optional custom header slot rendered above the grid */
  headerSlot?: ReactNode;
  className?: string;
}

export function SpotlightBento({
  items,
  variant = "glass",
  spotlightRadius = 340,
  onSelectItem,
  headerSlot,
  className,
}: SpotlightBentoProps) {
  const handlePointerMove = useCallback(
    (event: PointerEvent<HTMLElement>) => {
      const target = event.currentTarget;
      const rect = target.getBoundingClientRect();
      target.style.setProperty("--spot-x", `${event.clientX - rect.left}px`);
      target.style.setProperty("--spot-y", `${event.clientY - rect.top}px`);
      target.style.setProperty("--spot-r", `${spotlightRadius}px`);
    },
    [spotlightRadius],
  );

  return (
    <section className={cn("grid gap-5", className)}>
      {headerSlot}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        {items.map((item) => (
          <article
            key={item.id}
            tabIndex={0}
            onPointerMove={handlePointerMove}
            onClick={() => onSelectItem?.(item.id)}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                onSelectItem?.(item.id);
              }
            }}
            style={{
              background:
                variant === "glass"
                  ? "var(--surface-glass)"
                  : "var(--surface-elevated)",
              borderRadius: "var(--radius-card)",
              transition: "transform var(--duration-fast) var(--motion-spring)",
            }}
            className={cn(
              "relative overflow-hidden border p-6 focus:outline-none",
              item.colSpan === 2 && "md:col-span-2",
            )}
          >
            {item.badge ? <span className="text-xs">{item.badge}</span> : null}
            <h3 className="mt-2 text-lg font-semibold">{item.title}</h3>
            <p className="mt-1 text-sm opacity-75">{item.description}</p>
            {item.visual}
          </article>
        ))}
      </div>
    </section>
  );
}
