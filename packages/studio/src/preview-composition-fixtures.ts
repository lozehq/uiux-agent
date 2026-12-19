import type { ReactPreviewFixture } from "./preview-fixtures.js";

const messages = [
  "Could you review the new navigation?",
  "The focus order is correct. I would make the active section easier to spot.",
  "I updated the active state. Check the compact layout too.",
  "The compact layout keeps the current section and menu trigger visible.",
];

export const messageScrollerFixture: ReactPreviewFixture = {
  exportName: "MessageScroller",
  props: { messages },
  render: `<div className="h-48 w-full max-w-sm overflow-hidden rounded-lg border">
    <TargetMod.MessageScrollerProvider>
      <Component>
        <TargetMod.MessageScrollerViewport aria-label="Conversation">
          <TargetMod.MessageScrollerContent className="p-3">
            {props.messages.map((text, index) => <TargetMod.MessageScrollerItem key={text}>
              <p className={index % 2 === 0 ? "ml-auto max-w-[85%] rounded-xl bg-muted p-2 text-sm" : "text-sm"}>{text}</p>
            </TargetMod.MessageScrollerItem>)}
          </TargetMod.MessageScrollerContent>
        </TargetMod.MessageScrollerViewport>
        <TargetMod.MessageScrollerButton />
      </Component>
    </TargetMod.MessageScrollerProvider>
  </div>`,
};

export const compositionPreviewFixtures: Readonly<Record<string, ReactPreviewFixture>> = {
  "magicui/file-tree": {
    exportName: "Tree",
    props: {
      className: "w-full max-w-sm rounded-lg border p-2",
      initialExpandedItems: ["src"],
      initialSelectedId: "index",
      elements: [{
        id: "src", name: "src", type: "folder", isSelectable: true,
        children: [{ id: "index", name: "index.tsx", isSelectable: true }, { id: "styles", name: "styles.css", isSelectable: true }],
      }, { id: "readme", name: "README.md", isSelectable: true }],
    },
  },
  "hextaui/message-scroller": messageScrollerFixture,
  "shadcn/message-scroller": messageScrollerFixture,
  "promptkit/chat-container": {
    exportName: "ChatContainerRoot",
    props: { className: "h-48 w-full max-w-sm rounded-lg border", messages },
    render: `<Component className={props.className} aria-label="Conversation">
      <TargetMod.ChatContainerContent className="gap-4 p-4">
        {props.messages.map((text, index) => <p key={text} className={index % 2 === 0 ? "self-end rounded-xl bg-muted p-2 text-sm" : "text-sm"}>{text}</p>)}
        <TargetMod.ChatContainerScrollAnchor />
      </TargetMod.ChatContainerContent>
    </Component>`,
  },
  "sona-ui/circular-context-menu": {
    exportName: "CircularContextMenuRoot",
    setup: `import { Copy, Pencil, Star } from "lucide-react";
      function ContextActions({ Component, props }) {
        const [label, setLabel] = React.useState("Design notes");
        return <Component {...props}>
          <TargetMod.CircularContextMenuAnchor className="rounded-lg border bg-card px-4 py-2 text-sm">{label}</TargetMod.CircularContextMenuAnchor>
          <TargetMod.CircularContextMenuContent placement="top" aria-label="Note actions">
            <TargetMod.CircularContextMenuItem aria-label="Copy note" onSelect={() => setLabel("Design notes copy")}><Copy size={17} /></TargetMod.CircularContextMenuItem>
            <TargetMod.CircularContextMenuItem aria-label="Rename note" onSelect={() => setLabel("Updated notes")}><Pencil size={17} /></TargetMod.CircularContextMenuItem>
            <TargetMod.CircularContextMenuItem aria-label="Star note" onSelect={() => setLabel("Starred notes")}><Star size={17} /></TargetMod.CircularContextMenuItem>
          </TargetMod.CircularContextMenuContent>
        </Component>;
      }`,
    render: `<ContextActions Component={Component} props={props} />`,
  },
  "cossui/chat": {
    entryFile: "chat-conversation.tsx",
    exportName: "ChatConversation",
    props: { messages },
    setup: `import { useChatScroll } from "@components/chat/hooks/use-chat-scroll";
      import { ChatBubble } from "@components/chat/chat-bubble";
      function Conversation({ Component, props }) {
        const scroll = useChatScroll({ itemCount: props.messages.length });
        return <Component className="h-48 w-full max-w-sm flex-none rounded-lg border" scroll={scroll} label="Conversation" jumpLabel="Jump to latest" contentClassName="space-y-2 pt-3">
          {props.messages.map((text, index) => <ChatBubble key={text} align={index % 2 ? "start" : "end"} variant={index % 2 ? "muted" : "default"}>{text}</ChatBubble>)}
        </Component>;
      }`,
    render: `<Conversation Component={Component} props={props} />`,
  },
  "cossui/chat-demo": {
    runInDemo: true,
    exportName: "ChatDemo",
    setup: `import { Button } from "@/registry/default/ui/button";
      import { DrawerTrigger } from "@/registry/default/ui/drawer";`,
    render: `<Component {...props} renderTriggers={select => <div className="flex gap-2">
      <DrawerTrigger render={<Button variant="outline" />} onClick={() => select("conversation")}>Open chat</DrawerTrigger>
      <DrawerTrigger render={<Button variant="outline" />} onClick={() => select("empty")}>Empty chat</DrawerTrigger>
    </div>} />`,
  },
  "magicui/tweet-card": {
    exportName: "MagicTweet",
    props: {
      tweet: {
        id_str: "0", text: "The compact navigation is ready for a keyboard review.",
        created_at: "2026-11-19T10:30:00Z", user: {
          id_str: "0", name: "Design Studio", screen_name: "DesignPreview", verified: false,
          profile_image_url_https: "https://images.unsplash.com/photo-1534528741775-53994a69da69?w=96&h=96&fit=crop&crop=faces&q=80",
        },
        entities: { hashtags: [], urls: [], symbols: [], user_mentions: [] },
        display_text_range: [0, 54], favorite_count: 0, conversation_count: 0,
      },
    },
  },
};
