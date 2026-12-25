import { useCallback, useEffect, useRef } from 'react';
import { useEscape } from './useEscape';

const ITEMS = '[role="option"], [role^="menuitem"]';

/**
 * The keyboard half of a dropdown. Opening it moves focus to the chosen row (or
 * the first), the arrows, Home and End move along it, and Escape closes it and
 * puts focus back on the button. Put `listProps` on the list, `triggerRef` on
 * the button.
 */
export function useMenuKeys(open, close) {
    const listRef = useRef(null);
    const triggerRef = useRef(null);

    // A menu can hold another menu (the language list in the phone's burger):
    // its rows belong to it, not to this one.
    const items = useCallback(() => [...(listRef.current?.querySelectorAll(ITEMS) ?? [])]
        .filter((el) => el.closest('[role="listbox"], [role="menu"]') === listRef.current), []);

    useEscape(open, () => { close(); triggerRef.current?.focus(); });

    useEffect(() => {
        if (!open) return;
        const rows = items();
        (rows.find((el) => el.getAttribute('aria-selected') === 'true') ?? rows[0])
            ?.focus({ preventScroll: true });
    }, [open, items]);

    const onKeyDown = useCallback((e) => {
        const rows = items();
        const at = rows.indexOf(document.activeElement);
        if (at < 0) return;
        const to = {
            ArrowDown: (at + 1) % rows.length,
            ArrowUp: (at - 1 + rows.length) % rows.length,
            Home: 0,
            End: rows.length - 1,
        }[e.key];
        if (to !== undefined) { e.preventDefault(); e.stopPropagation(); rows[to].focus(); }
        else if (e.key === 'Tab') close();
    }, [items, close]);

    return { triggerRef, listProps: { ref: listRef, onKeyDown } };
}
