<script setup lang="ts">
import type { Component } from 'vue'

// A titled group of settings rows, separated by dividers
defineProps<{ title: string; icon?: Component }>()
</script>

<template>
    <section class="mb-6">
        <h2 class="mb-2 flex items-center gap-1.5 px-1 text-sm font-medium">
            <component
                :is="icon"
                v-if="icon"
                class="h-4 w-4 text-text-tertiary"
                aria-hidden="true" />
            {{ title }}
        </h2>
        <div
            class="rounded-lg border border-card-border bg-card-background divide-y divide-card-border">
            <slot />
        </div>
    </section>
</template>
