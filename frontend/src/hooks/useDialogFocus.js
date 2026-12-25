import { useEffect, useRef } from 'react';

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select, textarea, [tabindex]:not([tabindex="-1"])';

/**
 * Focus for a modal dialog: in when it opens, held inside while it is open, and
 * back where it was on close. Returns the ref for the dialog's own box.
 */
export function useDialogFocus(open) {
    const ref = useRef(null);
    useEffect(() => {
        if (!open) return undefined;
        const before = document.activeElement;
        const box = ref.current;
        const stops = () => [...box.querySelectorAll(FOCUSABLE)];
        (stops()[0] ?? box).focus({ preventScroll: true });
        const onKey = (e) => {
            if (e.key !== 'Tab') return;
            const all = stops();
            if (!all.length) { e.preventDefault(); return; }
            const first = all[0], last = all[all.length - 1];
            const outside = !box.contains(document.activeElement);
            if (e.shiftKey && (outside || document.activeElement === first)) { e.preventDefault(); last.focus(); }
            else if (!e.shiftKey && (outside || document.activeElement === last)) { e.preventDefault(); first.focus(); }
        };
        document.addEventListener('keydown', onKey);
        return () => {
            document.removeEventListener('keydown', onKey);
            if (before instanceof HTMLElement && before.isConnected) before.focus({ preventScroll: true });
        };
    }, [open]);
    return ref;
}
