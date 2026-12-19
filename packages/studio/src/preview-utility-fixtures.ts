import type { ReactPreviewFixture } from "./preview-fixtures.js";
import { shadcnPreviewStyles } from "./preview-radix-fixtures.js";

const phaseBuilder: ReactPreviewFixture = {
  exportName: "PhaseBuilder",
  setup: `
    const billingCatalog = [
      { id: "workspace", name: "Workspace", price: 25, unit: "seat" },
      { id: "storage", name: "Cloud storage", price: 10, unit: "TB" },
      { id: "setup", name: "Onboarding", price: 150, unit: "project", oneTime: true },
      { id: "support", name: "Priority support", price: 60, unit: "team" },
    ];

    const billingPhase = {
      name: "Team subscription",
      start: new Date(2026, 0, 1),
      months: 12,
      lines: [
        { productId: "workspace", quantity: 4, repeat: "monthly", timing: "advance" },
        { productId: "storage", quantity: 2, repeat: "quarterly", timing: "arrears" },
        { productId: "setup", quantity: 1, repeat: "upfront", timing: "advance" },
      ],
      discount: { enabled: true, percent: 0.1 },
      minimum: { enabled: false, amount: 1800 },
    };
  `,
  render: `<Component
    catalog={billingCatalog}
    defaultPhase={billingPhase}
    currency="USD"
    locale="en-US"
  />`,
};

const inputOtp: ReactPreviewFixture = {
  exportName: "InputOTP",
  render: `<Component
    maxLength={6}
    aria-label="Verification code"
    inputMode="numeric"
    autoComplete="off"
    containerClassName="gap-2"
  >
    <TargetMod.InputOTPGroup>
      {[0, 1, 2].map(index => (
        <TargetMod.InputOTPSlot key={index} index={index} data-preview-otp-slot={index} />
      ))}
    </TargetMod.InputOTPGroup>
    <TargetMod.InputOTPSeparator />
    <TargetMod.InputOTPGroup>
      {[3, 4, 5].map(index => (
        <TargetMod.InputOTPSlot key={index} index={index} data-preview-otp-slot={index} />
      ))}
    </TargetMod.InputOTPGroup>
  </Component>`,
};

const carousel: ReactPreviewFixture = {
  exportName: "Carousel",
  render: `<div className="w-full min-w-0 max-w-lg" style={{ paddingInline: "3.25rem" }}>
    <Component
      className="w-full min-w-0"
      aria-label="Project stages"
      opts={{ align: "start", loop: false }}
      tabIndex={0}
    >
      <TargetMod.CarouselContent>
        {["Research", "Design", "Development", "Delivery"].map((title, index) => (
          <TargetMod.CarouselItem
            key={title}
            data-preview-slide={index}
            aria-label={title}
          >
            <div
              className="flex flex-col items-center justify-center gap-2 rounded-xl border bg-card text-card-foreground"
              style={{ height: "min(15rem, 65dvh)" }}
            >
              <span className="text-3xl font-semibold tabular-nums">
                {String(index + 1).padStart(2, "0")}
              </span>
              <span className="text-sm text-muted-foreground">{title}</span>
            </div>
          </TargetMod.CarouselItem>
        ))}
      </TargetMod.CarouselContent>
      <TargetMod.CarouselPrevious aria-label="Previous slide" />
      <TargetMod.CarouselNext aria-label="Next slide" />
    </Component>
  </div>`,
};

const sonner: ReactPreviewFixture = {
  exportName: "Toaster",
  setup: `
    import { toast as previewToast } from "sonner";

    function SonnerPreview({ Component }) {
      const notificationId = React.useId();
      const show = React.useCallback(() => {
        previewToast.success("Changes saved", {
          id: notificationId,
          description: "Your workspace is up to date.",
          duration: Infinity,
          closeButton: true,
        });
      }, [notificationId]);

      React.useEffect(() => {
        show();
        return () => {
          previewToast.dismiss(notificationId);
        };
      }, [show, notificationId]);

      return (
        <>
          <Component
            position="bottom-center"
            closeButton
            duration={Infinity}
            offset={16}
            mobileOffset={16}
          />
          <div className="flex w-full justify-center" style={{ paddingBottom: "min(7rem, 45dvh)" }}>
            <button
              type="button"
              className="rounded-md border bg-background px-4 py-2 text-sm font-medium text-foreground"
              onClick={show}
            >
              Show notification
            </button>
          </div>
        </>
      );
    }
  `,
  render: `<SonnerPreview Component={Component} />`,
};

const sources = [
  "shadcn",
  "shadcn-default",
  "shadcn-new-york",
  ...["aria", "base", "radix"].flatMap(family =>
    shadcnPreviewStyles.map(style => `shadcn-${family}-${style}`),
  ),
];

export const utilityPreviewFixtures: Readonly<Record<string, ReactPreviewFixture>> = {
  "devl/phase-builder": phaseBuilder,
  ...Object.fromEntries(sources.flatMap(source => [
    [`${source}/input-otp`, inputOtp],
    [`${source}/carousel`, carousel],
    [`${source}/sonner`, sonner],
  ])),
};
