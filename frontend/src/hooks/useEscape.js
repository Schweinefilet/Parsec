import { useEffect, useRef } from 'react';

// One Escape key for the whole app. Whatever is open registers here while it
// is open, and Escape goes to the last one in and to nothing else, so a menu
// over a focused planet closes the menu and leaves the planet alone. Each of
// these used to put its own listener on the document, and one press ran the lot.

const layers = [];
let bound = false;

function onKeyDown(e) {
    if (e.key !== 'Escape' || e.defaultPrevented || layers.length === 0) return;
    layers[layers.length - 1].current(e);
}

/**
 * Call `onEscape` on Escape while `active`, if nothing opened since is still up.
 *
 * `page` marks the page itself (leaving a focused object) rather than something
 * open over it. It always sits under every other layer, whenever it was added.
 */
export function useEscape(active, onEscape, { page = false } = {}) {
    const latest = useRef(onEscape);
    latest.current = onEscape;

    useEffect(() => {
        if (!active) return undefined;
        const layer = latest;
        if (page) layers.unshift(layer); else layers.push(layer);
        if (!bound) { document.addEventListener('keydown', onKeyDown); bound = true; }
        return () => {
            const i = layers.indexOf(layer);
            if (i >= 0) layers.splice(i, 1);
        };
    }, [active, page]);
}
