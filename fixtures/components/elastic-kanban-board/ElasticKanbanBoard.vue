<script setup lang="ts">
// @vault VAULT_PROPRIETARY_KERNEL_SENTINEL_ELASTIC_KANBAN
import { ref } from "vue";

const props = defineProps<{
  columns: Array<{ id: string; title: string; cards: Array<{ id: string; title: string; tag: string }> }>;
  allowInlineCreate?: boolean;
}>();

const emit = defineEmits<{
  (e: "moveCard", payload: { cardId: string; toColumnId: string }): void;
  (e: "createCard", payload: { columnId: string; title: string }): void;
}>();

const activeTag = ref<string>("all");
</script>

<template>
  <section class="kanban-board flex gap-4 overflow-x-auto">
    <div
      v-for="col in props.columns"
      :key="col.id"
      class="kanban-col rounded-2xl p-4"
      style="background: var(--surface-elevated); border-radius: var(--radius-card)"
    >
      <header class="mb-3 flex items-center justify-between">
        <h3>{{ col.title }}</h3>
        <slot name="columnActions" :column="col" />
      </header>
      <div class="flex flex-col gap-2">
        <article
          v-for="card in col.cards"
          :key="card.id"
          draggable="true"
          class="rounded-xl p-3"
          style="transition: transform var(--duration-fast) var(--motion-spring)"
        >
          <span>{{ card.title }}</span>
        </article>
      </div>
    </div>
  </section>
</template>
