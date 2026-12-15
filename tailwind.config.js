/** @type {import('tailwindcss').Config} */
import defaultTheme from 'tailwindcss/defaultTheme.js'
import forms from '@tailwindcss/forms'
import typography from '@tailwindcss/typography'
import { solidtimeTheme } from '@solidtime/ui/tailwind.theme.js'

// With SOLIDTIME_DIR (see electron.vite.config.ts) components come from the local
// solidtime checkout, so its sources must be scanned for classes too.
const localUiSources = process.env.SOLIDTIME_DIR
    ? [`${process.env.SOLIDTIME_DIR}/resources/js/packages/ui/src/**/*.{vue,js,ts}`]
    : []

export default {
    darkMode: ['selector', '.dark'],
    content: [
        './index.html',
        './index-mini.html',
        './src/**/*.{vue,js,ts,jsx,tsx}',
        './node_modules/@solidtime/ui/**/*.{vue,js,ts,jsx,tsx}',
        ...localUiSources,
    ],
    theme: {
        extend: {
            ...solidtimeTheme,
            fontFamily: {
                sans: ['Inter', ...defaultTheme.fontFamily.sans],
            },
        },
    },
    plugins: [
        forms,
        typography,
        require('@tailwindcss/container-queries'),
        require('tailwindcss-animate'),
    ],
}
