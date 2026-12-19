import { readFileSync } from "node:fs";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const button = "rounded-lg border bg-background px-4 py-2 text-sm font-medium text-foreground";
const departments = ["Design", "Engineering", "Research"];

interface VueAssembly {
  template: string;
  setup?: string;
}

function overlay(name: "GoopAlertDialog" | "GoopDialog" | "GoopDrawer" | "GoopSheet"): VueAssembly {
  const alert = name === "GoopAlertDialog";
  const actions = alert
    ? `<GoopAlertDialogCancel>Cancel</GoopAlertDialogCancel>
       <GoopAlertDialogAction>Confirm</GoopAlertDialogAction>`
    : `<${name}Close class="${button}">Close</${name}Close>`;

  return {
    template: `<${name} default-open>
      <${name}Trigger class="${button}">Open panel</${name}Trigger>
      <${name}Content style="max-height:calc(100dvh - 16px);overflow-y:auto">
        <${name}Header>
          <${name}Title>${alert ? "Save changes?" : "Workspace settings"}</${name}Title>
          <${name}Description>Review your project preferences.</${name}Description>
        </${name}Header>
        <${name}Footer>${actions}</${name}Footer>
      </${name}Content>
    </${name}>`,
  };
}

function menu(name: "GoopContextMenu" | "GoopDropdownMenu"): VueAssembly {
  const context = name === "GoopContextMenu";
  const prompt = context ? "Right-click here" : "Open menu";
  const classes = context
    ? "flex h-28 w-full max-w-xs select-none items-center justify-center rounded-xl border border-dashed text-sm"
    : button;

  return {
    setup: `const action = ref(${JSON.stringify(prompt)});`,
    template: `<${name}>
      <${name}Trigger class="${classes}" data-preview-menu-trigger="">
        <span aria-live="polite">{{ action }}</span>
      </${name}Trigger>
      <${name}Content :collision-padding="8">
        <${name}Item @select="action = 'Copied'">Copy</${name}Item>
        <${name}Item @select="action = 'Duplicated'">Duplicate</${name}Item>
        <${name}Separator />
        <${name}Item @select="action = '${prompt}'">Reset</${name}Item>
      </${name}Content>
    </${name}>`,
  };
}

const assemblies: Readonly<Record<string, VueAssembly>> = {
  "goopui-vue/alert-dialog": overlay("GoopAlertDialog"),
  "goopui-vue/dialog": overlay("GoopDialog"),
  "goopui-vue/drawer": overlay("GoopDrawer"),
  "goopui-vue/sheet": overlay("GoopSheet"),
  "goopui-vue/context-menu": menu("GoopContextMenu"),
  "goopui-vue/dropdown-menu": menu("GoopDropdownMenu"),

  "goopui-vue/accordion": {
    template: `<GoopAccordion type="single" collapsible default-value="overview" class="max-w-sm">
      <GoopAccordionItem value="overview">
        <GoopAccordionTrigger>Project overview</GoopAccordionTrigger>
        <GoopAccordionContent>Review the latest design updates.</GoopAccordionContent>
      </GoopAccordionItem>
      <GoopAccordionItem value="members">
        <GoopAccordionTrigger>Team members</GoopAccordionTrigger>
        <GoopAccordionContent>Three people are working on this project.</GoopAccordionContent>
      </GoopAccordionItem>
    </GoopAccordion>`,
  },

  "goopui-vue/collapsible": {
    template: `<GoopCollapsible default-open class="w-full max-w-xs rounded-xl border p-4">
      <GoopCollapsibleTrigger class="flex w-full justify-between text-sm font-medium">
        Project details <span aria-hidden="true">⌄</span>
      </GoopCollapsibleTrigger>
      <GoopCollapsibleContent>
        <p class="pt-3 text-sm text-muted-foreground">Review the latest design updates.</p>
      </GoopCollapsibleContent>
    </GoopCollapsible>`,
  },

  "goopui-vue/popover": {
    template: `<GoopPopover>
      <GoopPopoverTrigger class="${button}">Project details</GoopPopoverTrigger>
      <GoopPopoverContent align="center" side="bottom" :collision-padding="8"
        style="width:min(16rem,calc(100vw - 24px))">
        <GoopPopoverHeader>
          <GoopPopoverTitle>Workspace</GoopPopoverTitle>
          <GoopPopoverDescription>Three active projects</GoopPopoverDescription>
        </GoopPopoverHeader>
      </GoopPopoverContent>
    </GoopPopover>`,
  },

  "goopui-vue/tabs": {
    template: `<GoopTabs default-value="overview" class="w-full max-w-sm">
      <GoopTabsList aria-label="Workspace">
        <GoopTabsTrigger value="overview">Overview</GoopTabsTrigger>
        <GoopTabsTrigger value="activity">Activity</GoopTabsTrigger>
      </GoopTabsList>
      <GoopTabsContent value="overview" class="p-3 text-sm">Three active projects</GoopTabsContent>
      <GoopTabsContent value="activity" class="p-3 text-sm">Design review completed</GoopTabsContent>
    </GoopTabs>`,
  },

  "goopui-vue/select": {
    setup: `const choices = ${JSON.stringify(departments)};
      const department = ref("Design");`,
    template: `<GoopSelect v-model="department">
      <GoopSelectTrigger class="w-56" aria-label="Department">
        <GoopSelectValue placeholder="Choose a department">{{ department }}</GoopSelectValue>
      </GoopSelectTrigger>
      <GoopSelectContent>
        <GoopSelectGroup>
          <GoopSelectItem v-for="item in choices" :key="item" :value="item">{{ item }}</GoopSelectItem>
        </GoopSelectGroup>
      </GoopSelectContent>
    </GoopSelect>`,
  },

  "goopui-vue/combobox": {
    setup: `const choices = ${JSON.stringify(departments)};
      const department = ref("");`,
    template: `<GoopCombobox v-model="department">
      <GoopComboboxAnchor class="w-60 max-w-full">
        <GoopComboboxInput aria-label="Search departments" placeholder="Search departments..." />
      </GoopComboboxAnchor>
      <GoopComboboxList>
        <GoopComboboxEmpty>No departments found</GoopComboboxEmpty>
        <GoopComboboxGroup>
          <GoopComboboxItem v-for="item in choices" :key="item" :value="item">
            {{ item }}
            <GoopComboboxItemIndicator />
          </GoopComboboxItem>
        </GoopComboboxGroup>
      </GoopComboboxList>
    </GoopCombobox>`,
  },

  "goopui-vue/number-field": {
    template: `<GoopNumberField :default-value="3" :min="0" :max="99" class="w-48">
      <GoopNumberFieldContent>
        <GoopNumberFieldDecrement aria-label="Decrease quantity" />
        <GoopNumberFieldInput aria-label="Quantity" />
        <GoopNumberFieldIncrement aria-label="Increase quantity" />
      </GoopNumberFieldContent>
    </GoopNumberField>`,
  },

  "goopui-vue/pagination": {
    setup: `const currentPage = ref(1);`,
    template: `<GoopPagination v-model:page="currentPage" :total="30" :items-per-page="10">
      <GoopPaginationContent v-slot="{ items }">
        <GoopPaginationPrevious aria-label="Previous page" />
        <template v-for="(item, index) in items" :key="index">
          <GoopPaginationItem v-if="item.type === 'page'"
            :value="item.value" :is-active="item.value === currentPage">
            {{ item.value }}
          </GoopPaginationItem>
          <GoopPaginationEllipsis v-else :index="index" />
        </template>
        <GoopPaginationNext aria-label="Next page" />
      </GoopPaginationContent>
    </GoopPagination>`,
  },

  "goopui-vue/sidebar": {
    setup: `const activePage = ref("Overview");
      const pages = ["Overview", "Projects", "Settings"];`,
    template: `<GoopSidebarProvider :default-open="true" class="h-dvh min-h-0 w-full">
      <GoopSidebar>
        <GoopSidebarHeader class="font-medium">Workspace</GoopSidebarHeader>
        <GoopSidebarContent>
          <GoopSidebarGroup>
            <GoopSidebarMenu>
              <GoopSidebarMenuItem v-for="page in pages" :key="page">
                <GoopSidebarMenuButton :is-active="activePage === page" @click="activePage = page">
                  {{ page }}
                </GoopSidebarMenuButton>
              </GoopSidebarMenuItem>
            </GoopSidebarMenu>
          </GoopSidebarGroup>
        </GoopSidebarContent>
      </GoopSidebar>
      <GoopSidebarInset>
        <div class="flex items-center gap-3 p-4">
          <GoopSidebarTrigger />
          <span aria-live="polite">{{ activePage }}</span>
        </div>
      </GoopSidebarInset>
    </GoopSidebarProvider>`,
  },

  "goopui-vue/sonner": {
    setup: `import { toast } from "vue-sonner";
      import { onMounted, onBeforeUnmount } from "vue";
      const show = () => toast.success("Changes saved", {
        id: "studio-goop-notification",
        description: "Your workspace is up to date.",
        duration: Infinity,
        closeButton: true,
      });
      onMounted(() => { show(); });
      onBeforeUnmount(() => { toast.dismiss("studio-goop-notification"); });`,
    template: `<GoopToaster position="bottom-center" close-button :duration="Infinity" :offset="16" />
      <div class="flex w-full justify-center" style="padding-bottom:min(7rem,45dvh)">
        <button type="button" class="${button}" @click="show">Show notification</button>
      </div>`,
  },
};

/** Only these reviewed Vue entries receive a compiled, iframe-local slot composition. */
export function goopVueAssembly(id: string): { source: string; css: string } | undefined {
  if (!Object.hasOwn(assemblies, id)) return undefined;
  const assembly = assemblies[id]!;
  const parts = [...new Set(Array.from(
    assembly.template.matchAll(/<(Goop[A-Za-z0-9]+)\b/g),
    match => match[1]!,
  ))];
  const imports = parts.map(name => `import ${name} from "./${name}.vue";`).join("\n");
  const sidebar = id === "goopui-vue/sidebar";
  const host = sidebar
    ? "w-full min-w-0"
    : "flex w-full min-w-0 items-center justify-center";
  const source = `<script setup lang="ts">
    import { ref } from "vue";
    ${imports}
    ${assembly.setup ?? ""}
  </script>
  <template>
    <div data-goop-preview="${id}" class="${host}">
      ${assembly.template}
    </div>
  </template>`;

  return {
    source,
    css: id === "goopui-vue/sonner"
      ? readFileSync(require.resolve("vue-sonner/style.css"), "utf8")
      : "",
  };
}

/** Preserve the provider's reactive state without accessing cookies in an opaque frame. */
export function adaptGoopVueSidebar(virtualPath: string, source: string): string {
  if (virtualPath !== "/vault/goopui-vue/sidebar/GoopSidebarProvider.vue") return source;
  return source
    .replace(
      "defaultOpen: () => (typeof document === 'undefined' ? true : !document.cookie.includes(`${SIDEBAR_COOKIE_NAME}=false`)),",
      "defaultOpen: () => true,",
    )
    .replace(
      "document.cookie = `${SIDEBAR_COOKIE_NAME}=${value}; path=/; max-age=${SIDEBAR_COOKIE_MAX_AGE}`",
      "// Preview state is intentionally scoped to this iframe.",
    );
}
