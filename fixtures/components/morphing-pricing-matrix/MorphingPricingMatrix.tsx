// @vault VAULT_PROPRIETARY_KERNEL_SENTINEL_MORPHING_PRICING
import { useState } from "react";
import { cn } from "../lib/cn";

export interface PricingTier {
  id: string;
  name: string;
  monthlyPrice: number;
  yearlyPrice: number;
  highlighted?: boolean;
  features: string[];
}

export interface MorphingPricingMatrixProps {
  /** Pricing plans displayed side by side */
  tiers: PricingTier[];
  /** Default billing cycle */
  defaultCycle?: "monthly" | "yearly";
  /** Visual emphasis preset */
  variant?: "luminous" | "minimal" | "enterprise";
  /** Called when user clicks a plan CTA */
  onSelectPlan?: (tierId: string, cycle: "monthly" | "yearly") => void;
}

export function MorphingPricingMatrix({
  tiers,
  defaultCycle = "yearly",
  variant = "luminous",
  onSelectPlan,
}: MorphingPricingMatrixProps) {
  const [cycle, setCycle] = useState<"monthly" | "yearly">(defaultCycle);

  return (
    <section className="mx-auto max-w-5xl py-12">
      <div className="mb-8 flex items-center justify-center gap-2">
        <button
          type="button"
          onClick={() => setCycle("monthly")}
          className={cn(
            "rounded-full px-4 py-1.5 text-sm transition",
            cycle === "monthly" && "font-semibold",
          )}
        >
          Monthly
        </button>
        <button
          type="button"
          onClick={() => setCycle("yearly")}
          className={cn(
            "rounded-full px-4 py-1.5 text-sm transition",
            cycle === "yearly" && "font-semibold",
          )}
        >
          Yearly (Save 20%)
        </button>
      </div>
      <div className="grid grid-cols-1 gap-6 md:grid-cols-3">
        {tiers.map((tier) => {
          const price =
            cycle === "yearly" ? tier.yearlyPrice : tier.monthlyPrice;
          return (
            <div
              key={tier.id}
              style={{
                background: "var(--surface-elevated)",
                borderRadius: "var(--radius-card)",
                boxShadow:
                  tier.highlighted && variant === "luminous"
                    ? "var(--shadow-glow)"
                    : "none",
              }}
              className="flex flex-col border p-6"
            >
              <h3 className="text-lg font-semibold">{tier.name}</h3>
              <p className="mt-3 text-4xl font-bold">${price}</p>
              <ul className="mt-4 flex-1 space-y-2 text-sm opacity-80">
                {tier.features.map((f) => (
                  <li key={f}>{f}</li>
                ))}
              </ul>
              <button
                type="button"
                onClick={() => onSelectPlan?.(tier.id, cycle)}
                className="mt-6 rounded-xl px-4 py-2.5 font-medium"
                style={{ background: "var(--accent-primary)" }}
              >
                Choose {tier.name}
              </button>
            </div>
          );
        })}
      </div>
    </section>
  );
}
