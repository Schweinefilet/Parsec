// What a card shows for a world nobody has photographed: a diagram of where it
// is, drawn from the figures on its own page. Never a stand-in picture (see the
// rule in data/objectImages.js), and never a surface nobody has seen.
//
// A small body gets its real orbit, eccentricity and all, against the circular
// orbits of the planets it moves among. An exoplanet gets its star, in the
// colour of the star's spectral class, and its orbit round it.

const stat = (object, ...labels) => {
    for (const { rows } of object.stats ?? []) {
        for (const r of rows) if (labels.includes(r.label)) return String(r.value);
    }
    return '';
};
const num = (text) => {
    const m = /[\d.]+/.exec(text.replace(/,/g, ''));
    return m ? Number(m[0]) : NaN;
};

// Rounded from Harre & Heller (2021), "Digital color codes of stars".
const STAR_COLOR = { O: '#9bb4ff', B: '#aabfff', A: '#cbd8ff', F: '#f4f2ff', G: '#ffeedf', K: '#ffd2a1', M: '#ffb26b' };
const JUPITER_IN_EARTHS = 317.8;

// Which planets' orbits to draw for scale, by where the body lives.
const NEIGHBOURS = [
    { within: 2.2, rings: [0.723, 1, 1.524], span: 2.55 },
    { within: 6, rings: [1.524, 5.203], span: 5.4 },
    { within: 100, rings: [19.19, 30.07], span: 54 },
];

/**
 * @returns {null | { kind: 'orbit', a: number, e: number, turn: number, rings: number[], span: number }
 *   | { kind: 'star', a: number, color: string, mass: number, span: number }}
 */
export function artFor(object) {
    if (object.category === 'exoplanets') {
        const a = num(stat(object, 'Semi-major Axis'));
        const massText = stat(object, 'Mass', 'Min. Mass');
        const mass = num(massText) * (/M?Jup/.test(massText) ? JUPITER_IN_EARTHS : 1);
        const type = /\(([OBAFGKM])\d/.exec(stat(object, 'Host Star'))?.[1];
        if (!(a > 0) || !(mass > 0) || !type) return null;
        return { kind: 'star', a, mass, color: STAR_COLOR[type], span: 0.16 };
    }
    const orbit = object.orbital;
    // A moon's orbit is round its planet, not the Sun
    if (!orbit || object.category === 'moons') return null;
    const scale = NEIGHBOURS.find((n) => orbit.a <= n.within);
    if (!scale) return null;
    return { kind: 'orbit', a: orbit.a, e: orbit.e ?? 0, turn: orbit.phase ?? 0, rings: scale.rings, span: scale.span };
}

/** An ellipse about the Sun at the origin, in units where `span` AU is 1. */
export function ellipseOf({ a, e, turn, span }) {
    const deg = (turn * 180) / Math.PI;
    return { cx: -(a * e) / span, rx: a / span, ry: (a * Math.sqrt(1 - e * e)) / span, deg };
}
