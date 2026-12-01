/**
 * Restores focus correctly when a reka-ui dialog closes.
 *
 * reka-ui's DialogContent remembers the element that was focused when its
 * content mounted as the dialog "trigger" (only when that element is not the
 * body) and refocuses it on every close. It never clears that value, so a
 * dialog opened while nothing is focused (Cmd+K from the body) refocuses
 * whatever triggered a *previous* open: a sidebar button, an input, etc.
 * Because the close is usually keyboard driven, that element then shows its
 * focus ring and tooltip.
 *
 * FocusScope dispatches cancelable events on the dialog element before it
 * auto-focuses on mount and unmount. Listening in the capture phase on the
 * document runs before reka-ui's own handlers, so we can record the truly
 * previously focused element per dialog and restore exactly that one, or
 * nothing when the dialog was opened from the body.
 *
 * Event names are reka-ui's FocusScope constants (AUTOFOCUS_ON_MOUNT /
 * AUTOFOCUS_ON_UNMOUNT); they are unchanged since radix-vue.
 */

const AUTOFOCUS_ON_MOUNT = 'focusScope.autoFocusOnMount'
const AUTOFOCUS_ON_UNMOUNT = 'focusScope.autoFocusOnUnmount'
const DIALOG_ROLES = ['dialog', 'alertdialog']

const previouslyFocused = new WeakMap<Element, HTMLElement | null>()

function isDialog(target: EventTarget | null): target is HTMLElement {
    return target instanceof HTMLElement && DIALOG_ROLES.includes(target.getAttribute('role') ?? '')
}

export function installDialogFocusRestore(doc: Document = document) {
    doc.addEventListener(
        AUTOFOCUS_ON_MOUNT,
        (event) => {
            if (!isDialog(event.target)) return
            const active = doc.activeElement
            previouslyFocused.set(
                event.target,
                active instanceof HTMLElement && active !== doc.body ? active : null
            )
        },
        true
    )

    doc.addEventListener(
        AUTOFOCUS_ON_UNMOUNT,
        (event) => {
            if (!isDialog(event.target)) return
            const target = previouslyFocused.get(event.target) ?? null
            previouslyFocused.delete(event.target)
            // Stops both FocusScope's default restore and reka-ui's stale
            // trigger refocus; we restore ourselves below.
            event.preventDefault()
            // Same tick reka-ui uses, so the dialog is fully gone first
            setTimeout(() => {
                if (target && target.isConnected && doc.contains(target)) {
                    target.focus({ preventScroll: true })
                }
            }, 0)
        },
        true
    )
}
