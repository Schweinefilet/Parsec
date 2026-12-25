import { useState } from 'react';
import { Play, ArrowUpRight, VideoOff } from 'lucide-react';
import { LIVE_FEED_STILL } from '../data/objectImages';
import { useI18n } from '../i18n';

/**
 * The live video from a tracked satellite, where there is one.
 *
 * Click to load, rather than loading with the page. An embedded player pulls
 * close to a megabyte of third-party script and starts a connection to Google
 * before anyone has asked to watch anything — on a page whose job is a dot on a
 * globe, that is a cost paid by every visitor for a feature most of them did
 * not come for. Nothing is requested from YouTube until the button is pressed.
 *
 * nocookie is the same reasoning: youtube-nocookie.com holds off on the
 * tracking cookies until playback actually starts.
 */
const LiveFeed = ({ satellite }) => {
    const { t, bodyName } = useI18n();
    const [playing, setPlaying] = useState(false);
    const live = satellite?.live;

    // No feed is the normal case, and worth saying rather than leaving blank:
    // people reasonably wonder whether they are missing a button.
    if (!live) {
        return (
            <div className="glass" style={{ marginTop: 'var(--s-4)', padding: 'var(--s-4) var(--s-6)' }}>
                <p className="flex items-center gap-2" style={{ margin: 0, fontSize: 'var(--fs-sm)', color: 'var(--text-tertiary)' }}>
                    <VideoOff style={{ width: 14, height: 14, flexShrink: 0 }} aria-hidden="true" />
                    {t('feed.none', {
                        name: bodyName(satellite?.shortName ?? satellite?.name ?? ''),
                    })}
                    {t(satellite?.id === 'hubble' || satellite?.id === 'chandra'
                        ? 'feed.noneTelescope' : 'feed.noneOther')}
                </p>
            </div>
        );
    }

    const src = `https://www.youtube-nocookie.com/embed/${live.id}`
        + '?autoplay=1&rel=0&modestbranding=1';

    return (
        <div className="glass" style={{ marginTop: 'var(--s-4)', padding: 'var(--s-6)' }}>
            <div className="flex flex-wrap items-baseline justify-between gap-3" style={{ marginBottom: 'var(--s-3)' }}>
                <div style={{ minWidth: 0 }}>
                    <p className="label" style={{ margin: 0 }}>
                        {t('feed.title')}
                    </p>
                    <p style={{ margin: '3px 0 0', fontSize: 'var(--fs-base)', fontWeight: 700, color: 'var(--text-primary)' }}>
                        {live.titleKey ? t(live.titleKey) : live.title}
                    </p>
                </div>
                <a
                    href={`https://www.youtube.com/watch?v=${live.id}`}
                    target="_blank"
                    rel="noreferrer noopener"
                    className="flex items-center gap-1.5 focus-ring rounded-lg"
                    style={{ fontSize: 'var(--fs-xs)', color: 'var(--text-tertiary)', padding: '2px 4px' }}
                >
                    {t('feed.onYouTube', { source: live.source })}
                    <ArrowUpRight className="flip-rtl" style={{ width: 12, height: 12 }} aria-hidden="true" />
                </a>
            </div>

            <div style={{
                // Never taller than the window has room for: at the page's full
                // width 16:9 is 700px, and the card outgrew a laptop's screen.
                position: 'relative', width: '100%', aspectRatio: '16 / 9',
                maxWidth: 'calc(min(52vh, 460px) * 16 / 9)', marginInline: 'auto',
                borderRadius: 'var(--r-md)', overflow: 'hidden', background: '#000',
                border: '1px solid var(--hairline)',
            }}>
                {playing ? (
                    <iframe
                        src={src}
                        title={live.title}
                        allow="accelerometer; autoplay; encrypted-media; picture-in-picture; fullscreen"
                        allowFullScreen
                        referrerPolicy="strict-origin-when-cross-origin"
                        style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', border: 0 }}
                    />
                ) : (
                    <button
                        onClick={() => setPlaying(true)}
                        className="flex flex-col items-center justify-center focus-ring"
                        style={{
                            position: 'absolute', inset: 0, width: '100%', height: '100%',
                            // A NASA still, not YouTube's own thumbnail: that
                            // would be a request to them before anyone pressed play.
                            background: `radial-gradient(circle at 50% 50%, rgba(3,5,9,0.62), rgba(3,5,9,0.30) 70%), url("${LIVE_FEED_STILL}") center / cover, #05070a`,
                            textShadow: '0 1px 6px rgba(0,0,0,0.9)',
                            border: 'none', cursor: 'pointer', gap: 'var(--s-3)',
                        }}
                    >
                        <span
                            className="flex items-center justify-center"
                            style={{
                                width: 56, height: 56, borderRadius: 'var(--r-full)',
                                background: 'rgba(10,12,17,0.55)',
                                border: '1px solid rgba(255,255,255,0.30)',
                                backdropFilter: 'var(--blur-chrome)', WebkitBackdropFilter: 'var(--blur-chrome)',
                            }}
                        >
                            <Play style={{ width: 22, height: 22, color: 'var(--text-primary)', marginLeft: 3 }} aria-hidden="true" />
                        </span>
                        <span style={{ fontSize: 'var(--fs-sm)', fontWeight: 700, color: 'rgba(255,255,255,0.92)' }}>
                            {t('feed.play')}
                        </span>
                        <span style={{ fontSize: 'var(--fs-xs)', color: 'rgba(255,255,255,0.85)', maxWidth: 300, textAlign: 'center' }}>
                            {t('feed.lazy')}
                        </span>
                    </button>
                )}
            </div>

            <p style={{ margin: 'var(--s-3) 0 0', fontSize: 'var(--fs-tiny)', color: 'var(--text-tertiary)' }}>
                {live.captionKey ? t(live.captionKey) : null}
            </p>
        </div>
    );
};

export default LiveFeed;
