<script setup lang="ts">
// One setting: its title and description on the left, the control on the right.
// Rows with a switch render as a label, so clicking the text toggles it.
withDefaults(
    defineProps<{
        title: string
        description?: string
        as?: 'div' | 'label'
        disabled?: boolean
    }>(),
    { description: undefined, as: 'div', disabled: false }
)
</script>

<template>
    <component
        :is="as"
        class="flex items-center justify-between gap-6 px-4 py-3"
        :class="{ 'cursor-pointer': as === 'label' && !disabled, 'opacity-50': disabled }">
        <div class="min-w-0">
            <div class="text-sm font-medium">{{ title }}</div>
            <div v-if="description || $slots.description" class="text-xs text-muted-foreground">
                <slot name="description">{{ description }}</slot>
            </div>
        </div>
        <div class="flex shrink-0 items-center gap-3">
            <slot />
        </div>
    </component>
</template>
