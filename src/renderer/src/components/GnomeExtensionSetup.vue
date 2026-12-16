<script setup lang="ts">
import { computed } from 'vue'
import { LoadingSpinner, PrimaryButton, SecondaryButton } from '@solidtime/ui'
import { CheckIcon } from '@heroicons/vue/20/solid'
import type { XWinExtensionStatus } from '../../../preload/interface'

const props = defineProps<{
    state: Exclude<XWinExtensionStatus['state'], 'ready'>
    busy: 'check' | 'install' | 'enable' | null
    error?: string | null
}>()

const emit = defineEmits<{
    install: []
    enable: []
    check: []
}>()

const steps = [
    { title: 'Install the extension', hint: 'GNOME needs it to tell solidtime the active window.' },
    { title: 'Log out and back in', hint: 'GNOME only loads new extensions at login.' },
    { title: 'Turn it on', hint: 'solidtime does this when it starts again.' },
]

// Index of the step the user is on; earlier steps are done.
const current = computed(() => {
    switch (props.state) {
        case 'restart':
            return 1
        case 'disabled':
            return 2
        default:
            return 0
    }
})
</script>

<template>
    <div class="rounded-lg border border-border-secondary p-3">
        <div class="mb-3 text-xs font-medium text-text-primary">
            Set up activity tracking on GNOME
        </div>
        <ol>
            <li v-for="(step, index) in steps" :key="step.title" class="flex gap-3">
                <div class="flex flex-col items-center">
                    <div
                        class="flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] font-medium"
                        :class="
                            index < current
                                ? 'bg-green-600 text-white'
                                : index === current
                                  ? 'bg-text-primary text-default-background'
                                  : 'border border-border-secondary text-text-tertiary'
                        ">
                        <CheckIcon v-if="index < current" class="h-3.5 w-3.5" />
                        <span v-else>{{ index + 1 }}</span>
                    </div>
                    <div
                        v-if="index < steps.length - 1"
                        class="my-1 w-px flex-1"
                        :class="index < current ? 'bg-green-600' : 'bg-border-secondary'"></div>
                </div>
                <div class="min-w-0 flex-1" :class="index < steps.length - 1 ? 'pb-4' : ''">
                    <div
                        class="text-xs leading-5"
                        :class="
                            index === current
                                ? 'font-medium text-text-primary'
                                : 'text-text-tertiary'
                        ">
                        {{ step.title }}
                    </div>
                    <template v-if="index === current">
                        <p class="text-xs text-text-secondary">{{ step.hint }}</p>
                        <p v-if="error" class="mt-1 text-xs text-red-600 dark:text-red-400">
                            {{ error }}
                        </p>
                        <div class="mt-2 flex flex-wrap items-center gap-2">
                            <PrimaryButton
                                v-if="index === 0"
                                class="text-xs py-1 px-2"
                                :disabled="busy !== null"
                                @click="emit('install')">
                                <div class="flex items-center">
                                    <LoadingSpinner v-if="busy === 'install'"></LoadingSpinner>
                                    <span>
                                        {{
                                            state === 'error'
                                                ? 'Reinstall extension'
                                                : 'Install extension'
                                        }}
                                    </span>
                                </div>
                            </PrimaryButton>
                            <PrimaryButton
                                v-if="index === 2"
                                class="text-xs py-1 px-2"
                                :disabled="busy !== null"
                                @click="emit('enable')">
                                <div class="flex items-center">
                                    <LoadingSpinner v-if="busy === 'enable'"></LoadingSpinner>
                                    <span>Turn on</span>
                                </div>
                            </PrimaryButton>
                            <SecondaryButton
                                v-if="index > 0 || state === 'error'"
                                class="text-xs py-1 px-2"
                                :disabled="busy !== null"
                                @click="emit('check')">
                                {{ busy === 'check' ? 'Checking...' : 'Check again' }}
                            </SecondaryButton>
                        </div>
                    </template>
                </div>
            </li>
        </ol>
    </div>
</template>
