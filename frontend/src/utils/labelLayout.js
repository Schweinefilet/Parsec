// Where a floating body label may sit on screen, and what it must keep off.
//
// The render loop projects each body to a point and asks this for a place to
// print its name: to the right of the body, else to the left of it, else
// nowhere. Rects are plain { l, t, r, b } in canvas pixels, so all of this is
// testable without a scene.

/** Gap between a body's centre and its label. */
export const LABEL_GAP = 12;
/** The smallest box a pointer has to land in (WCAG 2.5.8). */
export const LABEL_HIT = 24;
// A hidden label has to clear its obstacles by this much more before it comes
// back, or one drifting along the edge of something would flicker.
const RETURN_PAD = 5;

export const rectsOverlap = (a, b, pad = 0) =>
    a.l < b.r + pad && a.r > b.l - pad && a.t < b.b + pad && a.b > b.t - pad;

/** Does a rect reach into a disc? */
export const rectHitsDisc = (a, disc, pad = 0) => {
    const dx = disc.x - Math.max(a.l, Math.min(disc.x, a.r));
    const dy = disc.y - Math.max(a.t, Math.min(disc.y, a.b));
    const r = disc.r + pad;
    return dx * dx + dy * dy < r * r;
};

const rectFor = (x, y, w, h, side) => (side === 'l'
    ? { l: x - LABEL_GAP - w, r: x - LABEL_GAP, t: y - h / 2, b: y + h / 2 }
    : { l: x + LABEL_GAP, r: x + LABEL_GAP + w, t: y - h / 2, b: y + h / 2 });

/**
 * Place one label.
 *
 * @param {{x:number, y:number, w:number, h:number}} at  body on screen, label size
 * @param {object} around
 * @param {object[]} around.text    page text and controls: never printed over
 * @param {object[]} around.labels  labels already placed, more important first
 * @param {?object}  around.disc    the Sun's glare, { x, y, r }
 * @param {boolean}  around.keep    print it even on top of another label (moons,
 *                                  which crowd by nature and are the answer)
 * @param {'r'|'l'|null|undefined} prev  the side it was on; null if hidden
 * @returns {{side:'r'|'l', rect:object}|null}
 */
export function placeLabel(at, { text = [], labels = [], disc = null, keep = false }, prev) {
    const pad = prev === null ? RETURN_PAD : 0;
    const sides = prev === 'l' ? ['l', 'r'] : ['r', 'l'];
    let fallback = null;
    for (const side of sides) {
        const rect = rectFor(at.x, at.y, at.w, at.h, side);
        if (text.some((o) => rectsOverlap(rect, o, pad + 2))) continue;
        if (disc && rectHitsDisc(rect, disc, pad)) continue;
        if (!labels.some((o) => rectsOverlap(rect, o, pad))) return { side, rect };
        if (keep) fallback ??= { side, rect };
    }
    return fallback;
}

/** The label under a point, by id, with each grown to a fair target. */
export function labelAt(px, py, placed) {
    let best = null, bestD = Infinity;
    for (const { id, rect } of placed) {
        const cx = (rect.l + rect.r) / 2, cy = (rect.t + rect.b) / 2;
        const hw = Math.max(LABEL_HIT, rect.r - rect.l) / 2;
        const hh = Math.max(LABEL_HIT, rect.b - rect.t) / 2;
        const dx = Math.abs(px - cx), dy = Math.abs(py - cy);
        if (dx > hw || dy > hh) continue;
        // Two grown boxes can share a pixel; the nearer line of text has it.
        if (dy < bestD) { bestD = dy; best = id; }
    }
    return best;
}
