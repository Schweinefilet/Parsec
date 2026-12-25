import { accentOf } from '../data/categoryStyles';
import { artFor, ellipseOf } from '../utils/objectArt';

const R = 88; // the diagram's half-width in viewBox units, out of 100

/**
 * Cover art for the objects there is no usable photograph of: a diagram of the
 * orbit, from the object's own figures (utils/objectArt.js), or a plain glow in
 * the category's accent where there is not even an orbit to draw. Clearly a
 * drawing, never a guess at what the thing looks like.
 */
const FallbackArt = ({ object }) => {
    const { rgb } = accentOf(object.category);
    const art = artFor(object);
    const id = `fa-${object.id}`;

    return (
        <div
            aria-hidden="true"
            style={{
                position: 'absolute',
                inset: 0,
                background: `
                    radial-gradient(90% 110% at 68% 46%, rgba(${rgb},0.16) 0%, rgba(${rgb},0.05) 45%, rgba(0,0,0,0) 75%),
                    linear-gradient(160deg, #0b0d12 0%, #05070a 100%)
                `,
            }}
        >
            {/* Right of centre: the words keep the left of a card. */}
            <svg
                viewBox="-140 -100 240 200" preserveAspectRatio="xMaxYMid slice"
                style={{ position: 'absolute', inset: 0, width: '100%', height: '100%' }}
            >
                <defs>
                    <radialGradient id={id}>
                        <stop offset="0%" stopColor={art?.color ?? '#ffe9c4'} stopOpacity="1" />
                        <stop offset="22%" stopColor={art?.color ?? '#ffe9c4'} stopOpacity="0.55" />
                        <stop offset="100%" stopColor={art?.color ?? '#ffe9c4'} stopOpacity="0" />
                    </radialGradient>
                </defs>
                {art?.kind === 'orbit' && <SunOrbit art={art} rgb={rgb} glow={id} />}
                {art?.kind === 'star' && <StarOrbit art={art} rgb={rgb} glow={id} />}
                {!art && (
                    <circle r="62" fill={`rgba(${rgb},0.05)`} stroke={`rgba(${rgb},0.45)`} strokeWidth="0.8" />
                )}
            </svg>
        </div>
    );
};

const SunOrbit = ({ art, rgb, glow }) => {
    const o = ellipseOf(art);
    return (
        <>
            {art.rings.map((au) => (
                <circle key={au} r={(au / art.span) * R} fill="none" stroke="rgba(255,255,255,0.16)" strokeWidth="0.6" />
            ))}
            <circle r="9" fill={`url(#${glow})`} />
            <g transform={`rotate(${o.deg})`}>
                <ellipse cx={o.cx * R} rx={o.rx * R} ry={o.ry * R} fill="none" stroke={`rgba(${rgb},0.85)`} strokeWidth="1.1" />
                {/* At its far point, where it spends most of its time */}
                <circle cx={(o.cx - o.rx) * R} r="2.6" fill="#fff" />
            </g>
        </>
    );
};

const StarOrbit = ({ art, rgb, glow }) => {
    // Square root, or the closest of them would be lost in its star
    const orbit = Math.sqrt(art.a / art.span) * R;
    // By mass, which every one of them has measured; most have no radius
    const planet = 2.4 + 2.2 * Math.log10(art.mass);
    return (
        <>
            <circle r="24" fill={`url(#${glow})`} />
            <circle r={orbit} fill="none" stroke={`rgba(${rgb},0.8)`} strokeWidth="1" />
            <circle cx={orbit * Math.cos(-0.7)} cy={orbit * Math.sin(-0.7)} r={planet} fill={`rgb(${rgb})`} stroke="#05070a" strokeWidth="1.5" />
        </>
    );
};

export default FallbackArt;
