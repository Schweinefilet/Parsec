import { useState } from 'react';
import { objectImage } from '../data/objectImages';
import FallbackArt from './FallbackArt';
import { useI18n } from '../i18n';

/**
 * The visual subject for objects the 3D scene cannot show.
 *
 * Andromeda, the exoplanets and most spacecraft have no position to fly to, so
 * those pages used to be a faded starfield with panels floating over nothing.
 * This puts the curated photograph where the planet would have been — or the
 * generated cover art, for the dozen objects NASA has no usable image of.
 */
const ObjectHero = ({ object: source, compact = false, short = false }) => {
    const { t, object: localize } = useI18n();
    const object = localize(source);
    const src = objectImage(object.id);
    const [failed, setFailed] = useState(false);
    const [loaded, setLoaded] = useState(false);
    const showPhoto = !!src && !failed;

    return (
        <div
            className="animate-fade-in"
            style={{
                position: 'relative',
                // 34vw, not more: the name and figures either side have 30% each
                width: compact ? 'min(78vw, 420px)' : 'min(34vw, 620px)',
                aspectRatio: '4 / 3',
                maxHeight: short ? '19vh' : compact ? '26vh' : 'min(52vh, 100%)',
                borderRadius: 'var(--radius-card)',
                overflow: 'hidden',
                border: '1px solid var(--hairline-hi)',
                boxShadow: '0 24px 70px rgba(0,0,0,0.65)',
                background: '#05070a',
            }}
        >
            {showPhoto ? (
                <>
                    <img
                        src={src}
                        alt={t('catalog.cardAria', { name: object.name, type: object.type })}
                        onLoad={() => setLoaded(true)}
                        onError={() => setFailed(true)}
                        style={{
                            width: '100%', height: '100%',
                            objectFit: 'cover', objectPosition: 'center',
                            opacity: loaded ? 1 : 0,
                            transition: 'opacity var(--t-slower) var(--ease-out)',
                            display: 'block',
                        }}
                    />
                    <span
                        style={{
                            position: 'absolute', insetInlineEnd: 10, bottom: 8,
                            fontSize: 'var(--fs-micro)', letterSpacing: 'var(--tr-wide)', textTransform: 'uppercase',
                            color: 'rgba(255,255,255,0.8)',
                            textShadow: '0 1px 4px rgba(0,0,0,0.9)',
                            pointerEvents: 'none',
                        }}
                    >
                        {t('catalog.credit')}
                    </span>
                </>
            ) : (
                <FallbackArt object={object} />
            )}
        </div>
    );
};

export default ObjectHero;
