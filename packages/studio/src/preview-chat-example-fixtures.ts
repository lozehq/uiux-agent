import type { ReactPreviewFixture } from "./preview-fixtures.js";
import { shadcnPreviewStyles } from "./preview-radix-fixtures.js";

// Keep each selected example's own scripted transport and native controls.
// Only the embedded gallery stage needs the compact spacing and scrolling.
const layout = `
  #root[data-preview-layout="scroll"] [data-preview-chat-example] [data-slot="example-wrapper"] {
    min-width: 0;
    grid-template-columns: minmax(0, 1fr);
    padding: 0.5rem;
    gap: 1rem;
  }
  #root[data-preview-layout="scroll"] [data-preview-chat-example] [data-slot="example"] {
    min-width: 0;
    max-width: 100%;
    grid-column: auto;
  }
  #root[data-preview-layout="scroll"] [data-preview-chat-example] [data-slot="example-content"] {
    min-width: 0;
    max-width: 100%;
    padding: 0.75rem;
    overflow-x: auto;
    overscroll-behavior-x: contain;
    overflow-wrap: anywhere;
  }
  #root[data-preview-layout="scroll"] [data-preview-chat-example] [data-slot="card"] {
    width: 100%;
    min-width: 0;
    max-width: 100%;
  }
`;

const trace: ReactPreviewFixture = {
  runInDemo: true,
  render: `<div data-preview-chat-example="trace" className="w-full min-w-0">
    <style>{${JSON.stringify(layout)}}</style>
    <Component {...props} />
  </div>`,
};

// Fit the composer and transcript into the thumbnail together. Preserve the
// native message viewport as the scrolling element, not the surrounding page.
const compactScroller = `
  #root[data-preview-layout="scroll"] [data-preview-chat-example="scroller"] {
    & [data-slot="example-wrapper"] {
      padding: 0.25rem;
      min-height: 0;
    }
    & [data-slot="example"] {
      gap: 0.125rem;
    }
    & [data-slot="example"] > div:first-child:not([data-slot]) {
      padding-block: 0.125rem;
      line-height: 1rem;
    }
    & [data-slot="example-content"] {
      padding: 0.25rem;
      min-height: 0;
    }
    & [data-slot="card"] {
      --card-spacing: 0.5rem;
      height: clamp(190px, calc(100dvh - 40px), 560px);
      gap: 0.375rem;
      padding-block: 0.5rem;
    }
    & [data-slot="card-header"] {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 0.25rem;
      flex-shrink: 0;
      padding-inline: 0.625rem;
    }
    & [data-slot="card-title"] {
      font-size: 0.8125rem;
      line-height: 1.125rem;
    }
    & [data-slot="card-description"] {
      font-size: 0.6875rem;
      line-height: 1rem;
    }
    & [data-slot="card-content"] {
      flex: 1 1 0%;
      min-height: 0;
      min-width: 0;
    }
    & [data-slot="message-scroller-viewport"] {
      min-height: 0;
      height: 100%;
      overflow-y: auto;
      overscroll-behavior-y: contain;
    }
    & [data-slot="message-scroller-content"] {
      gap: 0.375rem;
      padding: 0.375rem 0.625rem;
    }
    & [data-slot="bubble-content"] {
      padding: 0.375rem 0.625rem;
      font-size: 0.8125rem;
      line-height: 1.125rem;
    }
    & [data-slot="card-footer"] {
      flex-shrink: 0;
      min-width: 0;
      padding-inline: 0.5rem;
    }
    & #chat-form [data-slot="input-group"] {
      display: grid;
      grid-template-columns: minmax(0, 1fr) auto;
      align-items: center;
      height: auto;
      min-height: 2.5rem;
    }
    & #chat-form textarea {
      width: 100%;
      min-width: 0;
      height: 2.5rem;
      min-height: 2.5rem;
      padding: 0.625rem;
      font-size: 0.8125rem;
      line-height: 1.125rem;
      overflow-y: auto;
    }
    & #chat-form [data-slot="input-group-addon"] {
      width: auto;
      padding: 0.25rem;
    }
  }
`;

const scroller: ReactPreviewFixture = {
  runInDemo: true,
  setup: `
    // Native form navigation is disabled in the opaque sandbox. Dispatch
    // only the reviewed chat form's React submit event, without navigation.
    function submitPreviewMessage(event) {
      if (event.defaultPrevented || event.button !== 0 || !(event.target instanceof Element)) return;
      const submitter = event.target.closest('button[type="submit"]');
      const form = submitter?.form;
      if (!form || form.id !== "chat-form" || !event.currentTarget.contains(form) ||
          submitter.disabled || submitter.getAttribute("aria-disabled") === "true") return;
      event.preventDefault();
      if (!form.reportValidity()) return;
      form.dispatchEvent(new SubmitEvent("submit", {
        bubbles: true, cancelable: true, submitter,
      }));
    }
  `,
  render: `<div data-preview-chat-example="scroller" className="w-full min-w-0"
    onClickCapture={submitPreviewMessage}>
    <style>{${JSON.stringify(layout + compactScroller)}}</style>
    <Component {...props} />
  </div>`,
};

export const chatExampleFixtures: Readonly<Record<string, ReactPreviewFixture>> =
  Object.fromEntries(["aria", "base", "radix"].flatMap(family =>
    shadcnPreviewStyles.flatMap(style => {
      const source = `shadcn-${family}-${style}`;
      return [
        [`${source}/message-scroller-example`, scroller],
        [`${source}/trace-example`, trace],
      ];
    }),
  ));
