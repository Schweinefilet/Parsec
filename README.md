# Parsec

An interactive 3D atlas of the solar system. Fly to any planet, moon, dwarf
planet, asteroid or comet, watch them move on real orbits, scrub the whole
system through time, overlay its gravity, and track the ISS and other
spacecraft live over a rendered Earth. The interface is available in English,
Vietnamese and Arabic.

**Live:** <https://p4rsec.com/> (the `parsec-uo4a.onrender.com` origin still
works)

Releases follow `MAJOR.MINOR.PATCH` — main version, big patch, minor patch. The
current version is the newest heading in [CHANGELOG.md](CHANGELOG.md), which is
also what `frontend/package.json` carries; that file explains what each level
means and holds the full history.

Every commit that changes behaviour ships as a release: a version bump in
`frontend/package.json`, a `CHANGELOG.md` entry, a plain-language line in
`src/data/whatsNew.js` if a visitor would notice, and a commit titled with the
version. [CLAUDE.md](CLAUDE.md) has the full checklist and the things most
likely to bite.

## Running it

```bash
cd frontend
npm install
npm run dev      # http://localhost:5173
```

```bash
npm test          # vitest
npm run lint
npm run build     # static bundle in frontend/dist
```

CI runs all three on every push, plus an asset-size budget on
`public/textures`, `public/models` and `dist`.

There is no backend — every data source is called directly from the browser.

Optional: put a [NASA API key](https://api.nasa.gov/) in `frontend/.env.local`
as `VITE_NASA_API_KEY` to raise the rate limit on the near-Earth-object counter
in the telemetry ticker. Without one it falls back to `DEMO_KEY`.

## How it fits together

There is one `<Route path="*">` (`src/App.jsx`) so `AppShell`,
`CategoryBrowser` and `SolarSystem3D` are never remounted while navigating —
that is what preserves the Three.js camera state and lets the exit animation
play. `/satellites`, `/compare`, `/sky` and `/exotic/:id` are the other four
routes (`/gargantua` survives only as a redirect to `/exotic/gargantua`).

```text
frontend/src/
  App.jsx                the router; AppShell wraps every page (header, search)
  pages/
    CategoryBrowser.jsx  catalog + 3D scene + object detail — the home route
    SatelliteView.jsx    the satellite tracker (/satellites)
    ComparePage.jsx      two bodies side by side at true relative size (/compare)
    NightSkyPage.jsx     the night sky from your location (/sky) — lazily
                         loaded (see "The night sky")
    GargantuaPage.jsx    the black hole from Interstellar (/exotic/gargantua),
                         built to be expensive (see "Gargantua")
    ExoticPage.jsx       Gargantua, a wormhole, merging black holes and the
                         rest under one picker (/exotic/:id) — one lazy chunk for all of
                         them (see "Exotic objects")
  components/
    SolarSystem3D.jsx    the main scene: planets, moons, belts, orbits, camera,
                         the focus camera, the gravity overlays (~3k lines)
    Gargantua3D.jsx      a per-pixel Kerr ray tracer: one full-screen shader,
                         bloom, a film curve — no scene graph at all
    Exotic3D.jsx         the same plumbing for the /exotic objects; each one's
                         uniforms and clocks are in exoticSceneSetup.js
    NightSky3D.jsx       real stars + constellation figures, drag to look
                         around — a different scene from SolarSystem3D, not a
                         mode of it (camera never moves; the sky rotates)
    SatelliteGlobe.jsx   the tracker's globe: real day/night terminator, orbit
                         path, footprint — any tracked spacecraft, not just ISS
    SpacecraftViewer.jsx orbit-controlled viewer for spacecraft models
    TimeControl.jsx      scrub the whole system through time
    ScenePanel.jsx       the left-edge drawer of scene toggles (distances,
                         gravity, drift) + DriftSliders
    EdgeTab / SceneDialog / SceneBack   the shared pieces of a full-bleed
                         page: a drawer's chevron tab, the centred ask/notice
                         card, the "Go back" link (see "One interface")
    ObjectCard.jsx       catalog card, with generated art when no photo exists
    ObjectDetailBody.jsx description + stats + distance chart, shared by
                         the desktop panel and the mobile sheet
    DistanceChart.jsx    inline-SVG distance-over-time chart
    CoachMark.jsx        first-visit tips: one line in a small callout with a
                         pointer, placed by utils/coachPlacement.js. The same
                         three on a phone and a desktop, in this order: speed,
                         scene settings, then the header's controls
    WhatsNew.jsx         the "Version history" panel behind the header version
    LanguagePicker.jsx   the language menu; SystemTitle is the scene's heading
    LiveFeed.jsx / SpaceDataStrip.jsx   the telemetry ticker and its data
  data/
    solarSystemBodies.js the bodies the 3D scene draws, and their layout
    objectCatalog.js     the 70 catalog objects and their stats — source of
                         truth for the catalog and the category nav
    objectImages.js      curated, load-verified NASA image per object
    trackedSatellites.js the spacecraft the tracker follows (one line each)
    whatsNew.js           plain-language release notes for the in-app panel
    systems.js            the systems the atlas can show (one today)
  i18n/                  the translation layer — see "Internationalisation"
  hooks/
    useSatelliteTracking.js  every tracked spacecraft, propagated from TLEs
    useNearViewport.js    gate expensive loads on approaching the viewport
    useCoachTips.js       hold the first-visit tips back / wait for them (below)
    useObserverLocation.js / useNearestCountry.js / useMediaQuery.js  …
  utils/
    simTime.js            the clock the scene runs on (see "Time")
    scaleMode.js          compressed layout ⇄ true distances, and the transition
    vizMode.js            the gravity overlay mode: off / grid / field lines
    driftControl.js       idle camera drift rates (yaw/pitch/roll), persisted
    assetLoading.js       what the scene is loading, for the loading screen
    coachTips.js          who is in the first-visit tips' way (loading screen,
                          greeting, the scene's own tips), so they take turns
    coachPlacement.js     where a tip goes: clamped to the screen, pointer kept
                          on its target, steered round neighbours
    orbits.js             real heliocentric + Keplerian position maths
    orbitalMotion.js      moon speed/angle arithmetic (see "Watch out for")
    gravityModel.js       real mass → drawable field weight, for both overlays
    gravityField.js / gravityGrid.js / gravityLines.js   the overlay renderers
    quality.js            per-device render settings — read this before adding
                          anything expensive to the scene
    proceduralTextures.js painted surface maps for bodies with no photographic
                          texture (Io's sulfur, Europa's linea, Pluto's heart)
    spacecraftModels.js   spacecraft built from primitives, no model downloads
    nearestCountry.js     which country the ISS ground point is closest to
    celestrakElements.js  current TLEs, cached — asks once per group (see below)
    probeTracks.js        the Voyagers' flown trajectories, and the radial
                          compression every off-ring position goes through
    objectSize.js         the catalog's prose sizes as numbers, for comparing
    skyPositions.js / skyEvents.js   altitude/azimuth, and the sky calendar
    skyRotation.js         the night sky's live EQJ -> scene rotation, and
                          the look-around camera's azimuth/altitude
    skyCatalog.js          loads the star + constellation-line tables
    shareView.js          the scene's camera, clock and layout as a link
    documentHead.js       per-route <title> and canonical link (no SSR)
```

### Performance is a feature here

`utils/quality.js` picks a tier from the device and everything expensive reads
from it: texture set, canvas pixel budget, shadow maps, belt density, geometry
detail. This exists because the scene originally shipped 4K maps to every
device, which came to ~395 MB of GPU texture memory — past what mobile Safari
will allocate, so iOS dropped textures or killed the tab rather than warning.

If you add a texture, a light, or per-frame work, put it behind a tier setting.
The numbers worth keeping an eye on: total payload (currently ~2.7 MB on phones,
~13 MB elsewhere) and canvas pixel count (budgeted, see `pixelRatioFor`).

### Watch out for

**Non-finite numbers in the render loop.** The moons once vanished until you
reloaded because focusing a moonless planet made a speed target `Infinity`,
and `Infinity - Infinity` is `NaN`, which then propagated through every
subsequent frame. `utils/orbitalMotion.js` holds that arithmetic behind
guards, with tests that fail if the guards are removed.

**`HelioVector` returns J2000 *equatorial* coordinates**, not ecliptic. The
scene maps them as `(x, z, y)` and derives the belt plane from two Mars
samples so the belts share a plane with the orbit rings. `orbits.test.js`
pins that ~23.4° tilt, so a frame change can't slip through unnoticed.

**Device orientation's alpha runs the opposite way from a compass bearing.**
The DeviceOrientation spec's Earth frame is right-handed with z up, so alpha
is a *counter*-clockwise rotation seen from above, and a phone reads
`heading = 360 - alpha`. Getting that backwards mirrors the whole sky across
the north-south line rather than rotating it, which is a failure mode with a
nasty property: a reflection maps all four cardinal directions onto each other,
so testing north, east, south and west and finding them "consistent" is not
corroboration. It cost ten releases (see 5.3.4–5.3.13 in the changelog).
`deviceOrientation.test.js` now checks the composed camera against an
independently built rotation, which a mirror cannot satisfy.

**Textures reach the GPU when something using them is first drawn**, not when
they finish loading. The upload and its mipmaps are a stall, so left alone the
scene hitches every few seconds as bodies rotate into view and then runs
perfectly once they are all resident — "laggy for a minute, then fine", which
reads like a slow network and is not. `SolarSystem3D` walks the `textures` list
a couple per frame calling `renderer.initTexture`, which pays that cost up front
and thinly. If you add a texture, put it in that list.

**`loading="lazy"` is the browser's judgement, not yours.** The catalog sits a
screen below the 3D scene, and its cards carry megapixel photographs — seven of
them, 30 MB of decoded pixels, were being fetched during the scene's first
seconds for cards nobody had scrolled to. `useNearViewport` gates the `<img>`
on an IntersectionObserver instead, so the margin is ours.

**Cubing a width ratio is not a volume ratio.** Jupiter's catalog radius is
equatorial, and Jupiter is 6.5% flattened, so cubing it says 1,413 Earths fit
inside — where every textbook says 1,321. `objectSize.js` carries flattening
for the bodies that spin fast enough to bulge and computes an oblate spheroid;
everything else is a sphere, which for a moon it may as well be.

**Lerping between two points at the same radius does not keep the radius.**
The tracker's camera followed its target by lerping toward a point the same
distance from Earth's centre — but a straight line between two points on a
sphere is a chord, so every frame of following lost a little altitude, and the
camera crept inward until it hit `minDistance`. It went unnoticed while there
was one satellite to follow and the swing was small; picking a different one is
a much bigger swing, and it became obvious. The fix is a `setLength` after the
lerp.

**A "where is it now" API you can call from a browser is rarer than it looks.**
Adding Tiangong and Hubble to the tracker took three attempts. wheretheiss.at,
which the ISS uses, serves exactly one satellite — everything else 404s. N2YO
covers the whole catalog and answers `curl` happily, but sends no
`Access-Control-Allow-Origin`, so a browser will not read the response, and on
a static site its key would ship in the bundle with a quota anyone could spend.
What works is doing the sum here: CelesTrak serves current TLEs with CORS and
no key, and SGP4 turns one into a position. Checked against the live ISS fix it
lands within half a kilometre, and against N2YO for all three within about
seven — which at 7.6 km/s is well under a second of clock difference.

CelesTrak is generous but not infinite, and they will block you for asking
badly — they blocked this site during development, and their message doubles as
the specification: element files are only *checked* for updates every two hours
and most update two or three times a day. So `celestrakElements.js` asks once
per **group** rather than once per satellite, caches to `localStorage` for six
hours so a reload never touches the network, and serves whatever it has when a
fetch fails rather than going blank. A failed group fetch deliberately does not
fall back to per-object requests: answering a block with three more requests is
how you stay blocked.

Doing it locally is also what makes the tracker work for more than one
spacecraft. A position costs nothing, so everything updates every second rather
than every five, a whole orbit can be drawn the instant you pick something
instead of accumulating while you watch, and adding a fourth satellite is a
line in `data/trackedSatellites.js`. Sunlight and footprint, which the old
single-satellite feed handed over for free, are computed in
`useSatelliteTracking.js` — a cylindrical shadow test and a horizon distance.

**Two coordinate frames that look identical until they don't.**
`HelioVector` returns J2000 *equatorial*; JPL Horizons hands you J2000
*ecliptic* unless you ask for `REF_PLANE='FRAME'`. Both are three numbers in
AU, both plot fine, and mixing them tilts one against the other by 23.4° —
which is what had happened to the pinned Voyager state vectors, leaving both
spacecraft sitting well off the plane they belong to with nothing obviously
wrong on screen. The check that would have caught it is the one
`probeTracks.test.js` now makes: at a gravity assist the spacecraft and the
planet are in the same place, so the two have to agree to within a planet's
drawn radius, and a frame error shows up as a gap of about 77 units instead
of one.

**React state written from the render loop.** The object labels used to be
`useState` rebuilt every frame: ~18 elements reconciled and re-laid-out at
60 Hz, each pass preceded by a `getBoundingClientRect()` that forced a
synchronous layout. On a desktop that only wastes a budget nothing else was
using. On a phone it left the main thread no gap between frames, and
everything that needs one — texture decodes, model parsing, every
`requestIdleCallback` — waited behind it, which is what made a first load
take minutes rather than seconds. Labels are now plain DOM nodes moved with a
composited `transform`; React hears only when the *set* of labels changes.
Anything that has to move every frame belongs outside React, the same way
`simTime` does.

**Focusing something metres across breaks the depth buffer.** At true sizes the
ISS is 3.5e-8 units wide. A near plane small enough to show it leaves 24 bits of
depth with nothing for the far field: the Sun, its glow, the orbit lines and the
sky all land on the same value and tear through each other in triangles.
`utils/focusDepth.js` picks the near plane from the gap between the camera and
the body and insets the far plane; the sky sphere draws first and writes no
depth. Thresholds are the other half of the trap: a "has it moved" test of 1e-4
is hundreds of craft lengths here, so the follow camera has none.

### Time

Every position is computed from a date, so making the system explorable in
time only meant changing which date. `utils/simTime.js` holds one simulated
instant and a rate; the render loop reads it each frame *imperatively*, so
dragging the scrubber through a decade never re-renders React.

Two things to know if you touch this:

- Planet positions cost an ephemeris call each, far too much per frame at real
  time, so they refresh once a minute while live and every other frame while
  scrubbing. The switch keys off `isLive()`, not the rate — jumping to another
  date at rate 1 still has to move the planets.
- Moons move two different ways on purpose. Live, the angle is integrated and
  multiplied by a large factor, because a Galilean moon at its true rate is
  motionless to the eye. Scrubbing, the angle is computed absolutely from the
  date, so the system is correct for what is on screen and running time
  backwards puts every moon exactly where it was. `scrubBase` carries the live
  angles across the switch so the two modes join without a jump.

### The scene toggles are module singletons, not React state

`simTime` is the first of a family. The scene is built once inside a
`useEffect` with an empty dependency list, and that effect must never re-run —
so every piece of state the render loop reads each frame lives in a plain
module with a `subscribe`/notify API, read imperatively:

| Module | Holds |
| --- | --- |
| `utils/simTime.js` | the simulated clock and rate |
| `utils/scaleMode.js` | compressed layout ⇄ true distances, mid-transition |
| `utils/vizMode.js` | the gravity overlay: off, warped grid, or field lines |
| `utils/driftControl.js` | idle-drift rates for yaw, pitch and roll (persisted) |
| `utils/assetLoading.js` | which textures and models are still loading |

Each eases its own value — switching layouts or overlays crossfades over a few
hundred milliseconds, which is not twenty-three React renders. The UI controls
(`TimeControl`, `ScenePanel`, `LoadingScreen`) mirror the value into local
state through the matching `subscribeX` so the buttons stay in sync, but the
scene never reads React for any of it. A new toggle of this kind follows the
same shape.

### Positions are real

Planet positions come from [astronomy-engine](https://github.com/cosinekitty/astronomy)
(`HelioVector`), so the layout matches the actual sky for the current date;
orbit rings are sampled from the same source. Dwarf planets, asteroids and
Halley use J2000 Keplerian elements. Distances are compressed for legibility —
hence the "not to scale" note in the corner.

Moon orbits are stylised: spacing and speeds are chosen so a system is readable
when you focus its planet, not to scale.

The Voyager tracks are the trajectories the spacecraft actually flew, sampled
from JPL Horizons and baked into `data/voyagerTracks.json` — every bend in them
is a real gravity assist. Voyager 2 is the one that did the Grand Tour;
Voyager 1 traded Uranus and Neptune for a close pass of Titan, which is why its
track leaves the plane of the planets after Saturn and never returns to it.

Anything not drawn on a ring goes through `sceneRadiusForAU`, which is built
from the `au`/`orbitR` pair on each planet, so a trajectory running from Earth's
ring out past Neptune's is squeezed exactly as the rings are and passes through
the planets it flew by. `probeTracks.test.js` pins that: change a ring radius
without changing its `au` and it fails.

### Sharing a view

Most of the site's state is already in the address — the focused object, the
tracked satellite, the compared pair. The 3D scene was the exception: camera,
clock and layout lived only in memory, so "look at this" was not something you
could send. `shareView.js` folds those three into query parameters and back,
and the copy button in the header works from any page (elsewhere the URL is
already complete).

The camera goes in as spherical coordinates because that is what OrbitControls
maintains, and the clock goes in as an absolute instant rather than an offset —
"thirty days ahead" would mean something different tomorrow, and a link should
not drift after you send it. Anything malformed is discarded rather than
applied; links get truncated and hand-edited, and the failure mode of trusting
one is a camera inside the Sun.

### Orbit paths are tubes, rebuilt — and trails are not

A path's width has to hold steady on screen while the camera covers a range
from a planet's surface to the Kuiper belt. `TubeGeometry` has a radius in
scene units, so at the six-times-further distance true distances asks for, a
0.28-unit tube renders about a tenth of a pixel wide and vanishes.

The obvious fix is three's `Line2`, whose width is in **pixels**. It was tried
and given back. A fat line is one screen-space quad per segment, and a thin
*translucent* one — which a 27%-opacity ring is — comes out either hard-edged
or, with `alphaToCoverage` on, dithered into beads. A tube is ordinary
geometry the renderer anti-aliases for free.

So the rings stay tubes, and the width problem is solved by **rebuilding**
them: a ring's tube radius is set from the camera distance, quantised to
octaves so there are about nine rebuilds across the whole range rather than
one per frame of a scroll (the apparent width wanders between 0.71x and 1.41x
in exchange, which is invisible). Sixteen at once costs ~15 ms, so they drain
from a queue a couple per frame. Scaling is *not* the shortcut it looks like:
scaling a tube fattens the tube along with the path, which is the 2.0.0 bug
that left Mercury's ring at 0.217 units against Pluto's 2.59.

Orbit **trails** — the short coloured arc behind each planet — are the third
thing to try `Line2` (5.5.2) and the third to give it back (5.5.3), this time
on a plain "I no longer want fatter lines". They are a one-pixel
`THREE.Line`, and the taper that makes them read as a trail is colour rather
than width: the arc fades toward black, which against this background is
enough. A tube is not the fallback it is for the rings, either — a ring's
geometry rebuilds a handful of times across an entire zoom, while a trail's
is rewritten every time its planet moves, which during a scrub is every other
frame.

Trails do skip frustum culling, the way the belts and the probe tracks do:
three computes a bounding sphere once, lazily, from whatever the buffer holds
at the time, and never again — so a geometry the render loop keeps rewriting
ends up culled against a stale bound as its planet moves away from it.

### Scale

Every position in the scene is a direction times a radius, which is what makes
`/` able to show true distances at all: switching layouts is a matter of which
radius, and a body, its orbit ring and its share of a belt travel together
because they share the factor. Nothing is resampled from the ephemeris for it.

Two things do *not* follow from a single multiply, and each is handled where it
is described in `SolarSystem3D.jsx`:

- **Belt LOD rocks are instanced meshes.** Scaling the object enlarges the
  rocks with their orbits, which puts Kuiper boulders wider than Neptune on
  screen. The instances are moved instead; their sizes are left alone.
- **The belts map AU onto units affinely**, not proportionally, so no single
  factor can express them. Each particle is remapped through its own radius.

Only distances become true. Bodies keep their drawn sizes, because at true
scale Earth is four thousandths of a unit across and the view would be empty —
a fact better said in words than demonstrated, which is what the corner caption
now does instead of apologising.

### The Sun

The Sun is three pieces, all procedural, with no image assets beyond `sun.jpg`
(`utils/sunShaders.js`, `utils/lensFlareTextures.js`, `utils/sceneComposer.js`):

- **The disc** is a `ShaderMaterial` over the photograph. It adds a slow domain
  warp and granulation from simplex fbm on object-space position (no UV
  seam), limb darkening on the Eddington law (`1 − 0.6(1 − μ)`), and a
  redder limb.
- **The corona** is one camera-facing quad, billboarded in the vertex shader.
  It discards everything inside one solar radius rather than leaving the
  disc to hide it by depth: with a true-size planet focused, the near plane
  is so small that the whole Sun fits within one depth step, and the corona
  z-fought through the disc, which the bloom turned into a strobing glare
  (5.14.8). The depth test still hides it behind anything in front. The streamers are noise over each point's
  *world-space* direction from the centre, with a crossfaded radial flow for
  the outward drift, a flickering flame fringe at the limb, and slow
  "surges" that swell regions of the corona. Keyed off the quad's own coordinates, the pattern was
  pinned to the screen and read as a sticker while orbiting (5.11.1). It replaced five additive sphere shells. Its falloffs
  are steep on purpose, because on the Sun's own view the quad covers most of
  the screen and a slow tail turns into brown fog. Noise octaves are the tier
  setting `coronaOctaves`.
- **The lens flare** is three's `Lensflare` with canvas-drawn elements, sized
  to the Sun's apparent size.
- **The wide glare** (`createSunGlare`) is a screen-space quad on the flare's
  anchor. It's only lit while the Sun is *not* focused, eased in and out by
  `sunGlare` in the render loop, which also lifts the flare, the corona and
  the bloom (the `SUN_GLARE` table). It isn't a Lensflare element on
  purpose. Lensflare's stock additive blend multiplies alpha by alpha, so on
  a transparent canvas (phones) a wide faint glow composites away to nothing.
  The glare and the corona both carry their own alpha.

**Bloom, desktop tier only** (`quality.js` `bloom`), is added *after* the frame
is drawn:

1. The planets and moons are drawn as black depth (`OCCLUDER_LAYER`) into a
   half-resolution half-float target.
2. The disc and corona (`BLOOM_LAYER`) are drawn into the same target.
3. UnrealBloomPass's mip chain blurs it.
4. The result is added onto the canvas with the renderer's exposure and an
   sRGB encode.

A planet crossing the disc blocks the glare pixel for pixel. The glare's gain
rises as the Sun shrinks on screen, because screen-space blur loses a small
source. The flare's halo is halved on this tier so it doesn't double the
glare.

Don't move the whole scene into an EffectComposer to "do bloom properly". It
was tried. Translucent things blend in linear light in a float target, but in
sRGB-encoded values on the canvas, so every orbit line came out several times
brighter. It also meant a full-resolution multisampled float target, and it
broke `Lensflare`, whose `copyTexSubImage2D` read-back is illegal from a
multisampled framebuffer.

Bloom is on probation for each visit. Two seconds after the scene is ready,
the median of the next 180 frames decides it. Over 22 ms and it switches off
for the rest of the visit and never comes back. A browser capped at 30 fps
(battery saver, Safari Low Power Mode, headless Chrome) always lands here.
Run headless Chrome with `--disable-frame-rate-limit --disable-gpu-vsync` to
see bloom.

### Seeing the gravity

The overlay in `ScenePanel` has two layers, cycled off → warped grid → field
lines. Both act on the same set of bodies from `utils/gravityModel.js`, which
exists because the real numbers do not plot. Planetary mass spans eight orders
of magnitude, so a well depth proportional to mass gives the Sun everything and
every planet nothing; and the scene's radii are already compressed, so real
inverse-square falloff would collapse to a spike at each body. `gravityModel`
maps mass to a drawable "field weight" on a curve that keeps every planet
visible, and the overlays work in that space, not in kilograms.

- **The warped grid** (`gravityGrid.js`) is a `PlaneGeometry` whose vertices
  are pushed down by a Gaussian dimple per body in the vertex shader, with the
  grid lines and a soft per-body window drawn in the fragment shader. Writing
  shader code here: `patch` is a reserved word in GLSL ES (it is why the mask
  variable is called `win`), and a backtick in a shader comment terminates the
  JS template literal the shader lives in.
- **The field lines** (`gravityField.js` + `gravityLines.js`) trace streamlines
  of `g(P) = Σ −G·mᵢ·(P−Pᵢ)/|P−Pᵢ|³` with a fixed-step integrator, tint each
  line toward the colour of the body it flows into, and cap it with a small
  arrowhead at the tip.

Both keep pace with the planets at a year a second because they read body
positions from the same frame the scene just computed.

The idle camera drift (`driftControl.js`) is the other thing `ScenePanel`
exposes: the slow turntable spin the scene has always had, now three signed
rate sliders — yaw, pitch, roll. There are no limits; pitch somersaults over
the poles and roll spins freely, because the camera's up and right vectors are
re-derived every frame and rotated along with it. OrbitControls cannot roll, so
the drift is applied by hand after `controls.update()` as three rotations of
the camera about its target.

### The night sky

`/sky` answers the question you ask outdoors rather than the one the rest of
the site answers: not where a planet is in the solar system, but what is above
*your* head, and which way to face to see it. Same ephemeris, different frame —
`Astronomy.Horizon` turns a position and an observer into an altitude and an
azimuth, and `skyPositions.js` is arranged around that one call.

It is a real star field with the traditional constellation figures, explored by
looking around inside it. It's lazily loaded (`React.lazy` in `App.jsx`, as
`/exotic` is): a dedicated three.js scene plus a real data catalog is a
cost only a visitor who actually clicks through should pay.

The location is kept in `localStorage` (`hooks/useObserverLocation.js`),
rounded to two decimals. A page whose point is "come back tomorrow night"
cannot ask permission every time, and the sky does not change measurably
across the kilometre that rounding costs — so the rest of a GPS fix is
precision with no use and no business being stored. Nothing is sent anywhere;
the positions are computed on the device. Anyone who says no, or would rather
look at someone else's sky, picks a city from `data/cities.js` instead.

A flat panorama readout of what was above the horizon — `/tonight` — used to
sit alongside this, sharing `skyPositions.js` and the stored location. It was
removed in 5.7.0; `utils/skyEvents.js` (the year-ahead calendar of oppositions,
eclipses and elongations it drove) is still here and still tested, unused, for
whatever wants it next.

**The data** comes from two real, separately-licensed sources, both CC
BY-SA, joined and trimmed once by `scripts/build-sky-catalog.mjs` into
`data/stars.json` (8,920 stars, HYG database, mag ≤ 6.5 — the same
naked-eye ceiling `skyPositions.js`'s `visibilityFor()` already treats as
honest) and `data/constellationLines.json` (88 IAU constellations, 674
segments, Stellarium's western sky culture, joined to HYG on Hipparcos
numbers). Both credited in the scene itself, per their license.

**The coordinate pipeline** is the part worth understanding before touching
this scene. A star's position is a fixed direction (J2000 equatorial),
converted once and never touched again — what moves is a single 3×3
rotation, rebuilt each frame from the observer's location and the real time
via `astronomy-engine`'s own `Rotation_EQJ_HOR`, uploaded as one shader
uniform. Thousands of stars turn with the sky as a side effect of the
ordinary draw call, not as a per-star `Horizon()` call. `skyRotation.js`
carries the exact axis convention (empirically confirmed, not assumed from
prose docs) and `skyRotation.test.js` pins the whole thing against
independent `Astronomy.Horizon()` answers for real stars — the kind of
place a transposed matrix silently gives you a sky that's subtly wrong
everywhere rather than obviously broken anywhere.

The camera itself never moves — only its rotation does, via a small
custom drag/scroll/keyboard control (`NightSky3D.jsx`), not `OrbitControls`
(built for orbiting a target through world space, not looking around a
fixed point) or `PointerLockControls` (an OS pointer-lock gesture with no
real touch story). The ground below the horizon is a hemisphere at the same
radius as the stars — the same "camera inside a sphere" technique
`SolarSystem3D.jsx`'s Milky Way backdrop already uses — tinted from the
Sun's real current altitude through the same twilight boundaries
`skyPositions.js` uses, so the two pages always agree about where night
begins.

**Time is `utils/simTime.js`** — the same singleton `TimeControl` scrubs on
the solar-system page, not a clock of this scene's own, so the two pages
stay in lock-step with each other with no wiring between them. Watch out for
the difference between `simNow()` (a raw millisecond number, by design — a
60Hz loop should not allocate a `Date` it doesn't need) and `simDate()`;
`astronomy-engine` wants an actual `Date`, and handing it the wrong one
doesn't fail quietly — it throws deep inside the library ("Object is too
distant for light-travel solver") on a value that looks, superficially nowhere
near a `Date`, like it should have worked.

**The Sun, Moon and planets** share the dome as a second, much smaller
`THREE.Points` object — nine bodies, each its own `Astronomy.Equator()` +
`Astronomy.Horizon()` call every third frame (real ephemeris work, and
nothing up there moves fast enough for 20 Hz to read as anything but
smooth), positioned directly in scene space rather than through the star
field's shared rotation matrix, since there's no batching win to chase at
that count. Whatever you touch here, remember `Points.frustumCulled`
defaults to `true` and a moving-geometry buffer's `boundingSphere` is
computed once, lazily, from whatever the position buffer held at that first
draw — for a buffer that starts at all zeros and is mutated in place every
frame after, that is a zero-radius sphere sitting exactly on the camera,
forever, silently culling the whole object regardless of what the shader
would have drawn. Set `frustumCulled = false` rather than fight it for nine
points.

**Labels and the crosshair** are plain DOM nodes, positioned imperatively
every frame — the same technique and the same reasoning as
`SolarSystem3D.jsx`'s planet and moon labels, not React state, and
decluttered the same way (drop whichever label loses a spot already
taken). "What am I looking at", the small readout at the top, is
`Astronomy.Constellation()` — the official IAU boundary lookup, already
inside `astronomy-engine` — fed the camera's own look direction converted
back into a sky coordinate via the inverse of the star field's rotation
matrix, which for a pure rotation is just its transpose. Constellation
names are translated (`i18n/catalog/constellations.{ar,vi}.js`, keyed by
IAU code rather than by name — a name isn't a stable key across three
languages the way "Ori" is); star and planet proper names are not, yet.

**Phase 3 (4.9.0) is polish, not new astronomy:** a `ScenePanel`-style
settings drawer (`NightSkyPanel.jsx`, mirroring the solar-system scene's own
edge drawer down to the CSS) with three controls — constellation lines
on/off, twinkle on/off, and a star-density slider that re-slices the
already-loaded, magnitude-sorted catalog client-side (no new data, no
network cost) — all three backed by a `utils/nightSkySettings.js` singleton
persisted to `localStorage`, read once a frame the same way `vizMode.js` is.
A "Look north" button resets the view to `skyRotation.js`'s own
`DEFAULT_AZIMUTH`/`DEFAULT_ALTITUDE` constants. A first-visit `CoachMark`
points at the drawer's closed tab, its own `p4rsec.coachSky` flag —
independent of the solar-system scene's `p4rsec.coach` — because having
seen one scene's hint says nothing about the other's different drawer.
A dim Milky Way band and a tap-a-star info card
were both in the original plan's "polish" list and are deliberately still
not built: the band needs a texture asset and a light-pollution-aware blend
that's easy to get looking cheap rather than atmospheric, and a real info
card needs per-star facts this catalog doesn't carry yet (HYG's
`proper`/`bayer`/`ci` alone make a thin card) — better as their own
follow-up than rushed into this release.

One `AppShell` layout bug surfaced while building this phase, worth
remembering for any future full-bleed route: `AppShell.jsx`'s `<main>` is
`max-w-7xl mx-auto`, centering page content at up to 1280px — a scene meant
to fill the viewport edge-to-edge needs to opt back out with `width: 100vw`
plus **both** `marginLeft` and `marginRight` set to `calc(-50vw + 50%)`
(not just the leading one, which over-constrains the box and gets its
trailing margin silently discarded, on the wrong side depending on
LTR/RTL). `CategoryBrowser.jsx` had already solved this once;
`NightSkyPage.jsx`'s `FULL_BLEED` constant is the same fix applied a second
time rather than rediscovered — worth pulling into a shared helper if a
third full-bleed route ever shows up.

**4.10.0** added an orientation HUD (a rotating compass dial plus a
heading/altitude readout) and made constellations hoverable/clickable the way
a planet is in the solar-system view: the hit-test reuses
`Astronomy.Constellation()` fed the cursor's own ray (the same conversion
"what am I looking at" already used for the camera's forward direction)
rather than testing against the drawn line geometry, so the true IAU
boundary is the hit area, not an approximate radius around the figure.
Clicking pans smoothly to the constellation (`skyRotation.js`'s
`setLookDirection`, eased, cancelled by a fresh drag rather than fighting
it) and opens a small info card sourced entirely from data already
loaded — the catalog's own per-star `con` field for a star count, `proper`
for a brightest named star, nothing new fetched or shipped. The same
release also fixed the ground hemisphere borrowing the sky's own daytime
blue for its horizon glow (`horizonColorFor` now ramps through its own
warm/neutral ground palette, not the sky's) and narrowed that glow to a
band at the horizon rather than a wash over most of the visible ground.

**5.1.0 added the AR viewer, and 5.4.0 is the release where it points at the
right sky.** Tapping the camera button on `/sky` swaps the rendered ground
hemisphere for the phone's own back camera (`hooks/useCameraStream.js`, a
plain `<video>` behind the already-transparent canvas) and hands the camera's
aim over to the device's sensors. `utils/arSupport.js` gates the button on
`(pointer: coarse)` plus the two APIs, by feature detection only — showing the
toggle must never itself cost a permission prompt.

The orientation pipeline is `utils/deviceOrientation.js`, and its one rule is
that alpha/beta/gamma are a *decomposition* of a single rotation and have to be
put back together before anything is asked of them. It composes the
DeviceOrientation spec's own `Rz(alpha) · Rx(beta) · Ry(gamma)` into a
quaternion, in the spec's Earth frame (x = east, y = north, z = up), and reads
three things off it: the back camera's direction (device −z) gives heading and
altitude, the screen's up direction gives roll, and
`screen.orientation.angle` rotates that up direction when the layout does.
`NightSky3D.jsx` applies all three as
`camera.rotation.set(altitude, -azimuth, roll, 'YXZ')` — the Z term is AR's
alone, so the dragged dome keeps `skyRotation.js`'s never-any-roll invariant.
Smoothing is a slerp on the quaternion rather than three independent
averages, because near the zenith heading and roll each swing hard while the
rotation they jointly describe barely moves.

Absolute north is the only part that is genuinely per-platform. Chrome/Android
fires `deviceorientationabsolute` and its alpha is already earth-referenced.
iOS never sets the absolute flag and starts alpha from wherever the phone
happened to be pointing, but supplies `webkitCompassHeading` — which is used
to solve for the constant offset that makes the whole rotation
north-referenced, not substituted for the camera's own heading (it is a
bearing for one device axis, correct as a heading only while the phone is
upright). Which axis it belongs to changes with tilt: iOS reports for
whichever of the device's top edge or back camera is nearer horizontal, which
is why it looks like the reference "switches at 45° and 135°" — two orthogonal
axes swap over exactly there. All three sources are magnetic, so `magvar`
(WMM 2025–2030) corrects to true north on top, using the real current date
rather than the app's scrubbable clock.

`utils/arCamera.js` is the other half of "in the right spot": a direction is
only half of where something lands on screen, and the rendered field of view
has to match the real lens or the overlay stretches about the crosshair —
right in the middle, several degrees out at the edges. It derives the vertical
FOV from the video frame's real dimensions, the viewport's, and the
`object-fit: cover` crop between them. No web API exposes a camera's optics,
so one assumption remains — a 78° diagonal — pinned on the diagonal
specifically because that is the angle that survives a change of aspect ratio.
Wheel/pinch zoom is disabled while AR is on for the same reason: the field of
view is a measurement there, not a preference.

What is still unverified is what it has always been: the author has no way to
hold every phone. The math is pinned by tests that reconstruct the camera
`NightSky3D.jsx` builds and compare it against where the device is
independently known to be pointing, and by a headless-Chrome run driving real
`DeviceOrientation` overrides against a fake camera — but a real magnetometer
in a real building is its own thing. The arrow keys nudge a manual calibration
offset in AR (`nudgeCalibrationOffset`), and "Look north" resets it, so a
field error is a correction rather than an unusable feature.

### Compare

`/compare?a=jupiter&b=earth` puts two bodies side by side at true relative
size — the one place on the site where nothing is compressed, which is why the
note under it says so.

Sizes come from parsing the catalog's own prose (`objectSize.js`): "71,492 km",
"~715 km", "2.38 R⊕", "58 cm", and Haumea's "1,960 × 1,518 × 996 km", which is
triaxial and needs the geometric mean rather than whichever number the regex
reaches first. Reading the rows rather than adding a second radius field is
deliberate — two copies of a number drift, and the one on screen is the one
people would notice was wrong. `objectSize.test.js` pins the parse for the
whole catalog, including an ordering check that would fail if a unit were
misread. Light-years are excluded on purpose: Andromeda beside Earth is not a
comparison.

### Gargantua

`/exotic/gargantua` is the spinning black hole from *Interstellar*, the first
of the exotic objects, rendered the way
the film's was: by following a ray of light backward from the camera through
the curved spacetime around a Kerr hole, for every pixel, and seeing what it
lands on. It shares the /exotic lazy chunk, and with the other objects there
is the one page on the site that is meant to be expensive. A desktop GPU is the audience. A phone
or tablet is told so before anything starts, and may carry on anyway.

The source is James, von Tunzelmann, Franklin & Thorne, "Gravitational lensing
by spinning black holes in astrophysics, and in the movie *Interstellar*"
(Class. Quantum Grav. 32, 2015), which describes DNGR, the renderer Double
Negative built for the film. Two of its facts set the defaults: the film's
Gargantua spins at a/M = 0.6, not the 0.999 the story implies, and its disk is
a thin 4500 K blackbody with the Doppler shift, beaming and gravitational
redshift deliberately left out, because the physical disk is so lopsided that
it hides the shadow. The "As physics has it" shot puts them back.

- **The maths** (`utils/kerr.js`). Cartesian Kerr–Schild coordinates, spin
  along +z, so there is no horizon singularity for a ray to stall at and no
  pole for it to streak along. Rays follow Hamilton's equations for
  H = ½ g^μν p_μ p_ν, with both gradients written out analytically, and are
  integrated with fourth-order Runge–Kutta at a step that grows with radius.
  `kerr.test.js` pins the integrator against the closed-form answers: a 3√3 M
  shadow without spin, the prograde and retrograde capture edges with it, the
  4M/b weak-field bend, and an analytic-versus-finite-difference check of the
  force term. The page itself traces a second form of the same rays, also in
  `kerr.js` (`traceMino` and the functions round it): Carter's constant
  separates the radius from the angles, and in Mino time what is left is two
  smooth oscillators, for w = 1/r and for the unit direction, plus a twist
  angle for the frame dragging. A step is a fixed angle of sweep, infinity is
  just w = 0, and a ray needs about 40 steps where the first form needs
  hundreds. The tests hold it to the first form, which stays as the
  reference and still runs the stashed neutron star.
- **The shader** (`utils/gargantuaShaders.js`). `MINO_GLSL` there is
  `launchMino`, `minoForce` and `minoStep` in `kerr.js`: change one, change the
  other. Along a ray it adds the disk at each crossing of the equatorial plane
  (weighted by what earlier crossings already blocked), the glow off the
  disk's faces (a Gaussian layer integrated exactly across each step, since a
  point sample bands; crossings are found on a cubic through each step's ends,
  since the steps are long), Miller's planet if it is on, and the procedural sky if
  the ray escapes. Nothing is a painted effect: the arch over the top, the
  thin ring below the shadow and the smeared stars are all the rays bending.
- **Colour** (`utils/blackbody.js`). Planck's law integrated against the CIE
  1931 matching functions into a 1-row float lookup. With Doppler on, the disk
  is the blackbody at gT and its brightness goes as g⁴, g = E_seen/E_emitted
  for gas on a circular Kepler orbit.
- **Which way it spins.** The integrator runs light forward from the camera in
  ingoing coordinates, which is what lets a ray fall through the horizon
  cleanly. That is the time-reverse of the light reaching the eye, and
  time-reversing Kerr flips its spin, so the picture is that of a hole turning
  towards −φ, and the disk and the planet orbit that way to match.
- **Animation.** The disk's turbulence is wound back by each radius's own
  orbital speed, in two copies half a cycle apart that cross-fade, so inner
  gas laps outer gas without the texture shearing into ever-finer stripes.
  The disk's clock runs at the camera's view of it: deeper in the well the
  camera's own time is slower, so the disk is seen sped up. The camera drifts
  when idle; "Fall in" is a scripted dive to just outside the ergosphere, where
  the picture would stop being honest, and then a fade to black.
- **Cost.** `utils/gargantuaCamera.js`'s `QUALITY` sets the step, the step cap
  and the trace resolution against the screen's own pixels. High is the
  default; Absurd traces at twice the screen's resolution with up to 2800
  steps per pixel. There is no adaptive resolution and no frame cap. If the
  GPU drops the context, the page offers to come back one level lower.
- **Jets** (`utils/jets.js`), the "A quasar" shot or the drawer's toggle.
  Synchrotron emission along the spin axis, added along each traced ray like
  the disk's haze, so the jets' bases are lensed round the shadow like
  everything else. The jet is parabolic, z ∝ r^1.73, as M87's is (Asada &
  Nakamura 2012), and limb-brightened, a sheath brighter than its spine as
  radio images of M87 show; it accelerates to Γ = 6 over the first ~60 M, and
  its knots flow out at the local speed. With Doppler on it is beamed by
  δ^(2+α), α = 0.7, so the near jet outshines the far one by the readout's
  ratio, and its apparent speed (β sin θ / (1 − β cos θ)) is shown too:
  superluminal from most angles. Synchrotron light is a power law, which has
  no scale, so beaming changes its brightness but never its colour (a
  blue-white, `synchrotronRGB`). Past the escape radius the rays are straight
  but the jets go on to 420 M: each escaped ray marches the stretch of itself
  inside the jets' cylinder. Looking straight down a jet from above is a
  blazar, and the jet swamps everything, as it does in the sky. The tests
  pin the Doppler factor's limits, the jet/counter-jet ratio against the two
  boosts, the βΓ peak of the apparent speed (M87's 6c knot needs β > 0.98)
  and the 1.73 shape.
- `?shot=physical|above|quasar|dive|film`, `?quality=…`, `?jets=1` and
  `?planet=1` open the page on that view.

### Exotic objects

`/exotic/:id` is Gargantua and the objects that grew out of it. Gargantua
keeps its own page (`ExoticPage` hands that id to `GargantuaPage`, which shows
the same picker, `components/ExoticPicker.jsx`); the rest are each traced per pixel
by its own full-screen shader (`utils/exoticShaders.js`) and each backed by a
physics module that its tests hold to closed-form answers, the way `kerr.js`
is. They share Gargantua's noise, blackbody lookup, procedural sky, bloom,
film curve, quality levels, phone warning and drop-a-level-on-context-loss
behaviour. One page with a picker rather than a route each, so they are one
lazy chunk with Gargantua (about 54 KB gzipped); switching object remounts
the renderer, not the page. `/exotic` alone opens Gargantua.

The neutron star and the Roche binary are **stashed**: built and tested, but
out of the picker (`STASHED_EXOTIC` in `utils/exoticScenes.js`) while they get
a visual rework, and their URLs fall back to Gargantua. Moving an id back
into `EXOTIC_ORDER` brings it back; their sections below describe them as
built.

- **Wormhole** (`utils/wormhole.js`). The Ellis metric, the massless limit of
  the wormhole James et al. built for *Interstellar* (Am. J. Phys. 83, 2015).
  Every ray stays in one plane through the throat, and with ℓ = b tan α its
  path there is a pendulum's, α'' = h² sin α cos α, stepped in the sweep angle
  and turned back into a 3D direction at the end. Infinity is α = ±π/2, so a
  ray takes about 20 steps (`tracePendulum`). Rays that end at ℓ < 0 sample a second universe: a
  rose-and-teal nebula sky with a spiral galaxy behind the throat. The tests
  pin the sweep round the throat to its closed forms, 2K(b/h) for rays that
  turn back and 2(h/b)K(h/b) for rays that go through. "Go through" flies
  the camera through the throat and turns it round to look back at our sky.
  The camera's `dist` is the signed ℓ here, and `turn` yaws it round.
- **Neutron star** (`utils/neutronStar.js`). Schwarzschild outside a solid
  surface, which is Kerr at a = 0, so it runs on `kerr.js` and the shared
  `KERR_GLSL` chunk; rays stop at r = R instead of a horizon. The readout's
  visible fraction is the exact bending integral, and the tests check the
  traced grazing ray against it and against Beloborodov's (2002)
  approximation. The star is PSR J0030+0451, the only neutron star whose
  surface has been mapped: its two hot regions are NICER's (Riley et al.
  2019, the ST+PST model's Table 2 medians), a 5° round spot and a thin
  crescent (a 27° circle with a slightly offset, slightly smaller one cut
  out), both at 10^6.11 K and both in the southern hemisphere, on a
  1.5 × 10^5 K surface. Mass and radius are the paper's too (R = 6.4 M).
  "As Earth sees it" puts the camera at J0030's 54° inclination, in the
  north, where the southern spots show only because their light bends round.
  All of it is far down the Rayleigh–Jeans tail in visible light, so the
  colour is one pale blue-white and the brightness goes as g·T, not T⁴
  (`opticalBrightness`). A pulsar beam rises from each spot (drawn so the
  sweep shows; real ones are radio), sub-sampled along the integrator's long
  outer steps so it doesn't band. The spin is slowed from 205 Hz to a turn
  every 4 s. The grid colours the far hemisphere amber, which is how you
  see round the back.
- **Binary black hole** (`utils/binaryHole.js`). An approximation, and it says
  so: no exact two-hole spacetime exists. Each hole pulls a ray with
  −3m h² x / r⁵, the force under which a ray's path is exactly a
  Schwarzschild null geodesic (u'' + u = 3mu²), and the two pulls are added.
  The tests check a lone hole against the 3√3 m shadow, the photon sphere
  and the 4m/b + 15πm²/4b² bend, and the pair against symmetry. The step is a
  fraction of the distance to the nearer hole, with no upper limit. The orbit
  shrinks by Peters (1964) and merges at 2.6 M into a 0.95 M remnant; the
  readouts are scaled to a 65-sun pair, like GW150914.
- **Roche lobe overflow** (`utils/roche.js`). Flat-space ray marching: at the
  real size of an X-ray binary the hole's lensing is far below a pixel. The
  star's surface is the equipotential through L1, found by bisection along
  each ray; its volume radius matches Eggleton (1983) to 1% in the tests. The
  stream is a parcel integrated from L1 under the Roche potential and the
  Coriolis force (Jacobi constant conserved), and comes as close to the
  accretor as Lubow & Shu (1975) say. It reaches the shader as a 48-point
  polyline, drawn as a tube round the ray's closest approach to the whole
  line (summing per-segment tubes ribs it at the joins), widening into a
  cone at L1 and carrying clumps that flow down it.
  The disk is a volume, truncated at 0.6 of the accretor's lobe: flared
  (H ∝ r^9/8, `diskScaleHeight`), opaque, ending in a steeper-than-Gaussian
  photosphere so grazing rays don't pile up haze, and marched in steps sized
  to the local thickness. T ∝ r^−3/4 from a cool 4200 K rim; two tidal spiral
  arms stand still in the binary's frame; the stream's impact is a bright
  spot smeared downstream with a rim bulge trailing it, both prograde from
  `accretorAzimuth`. The unresolvable inner disk glares as a point that the
  disk hides when seen edge on. The donor has convection cells (a few huge
  ones, as on π¹ Gru, with granulation inside), starspots, quadratic limb
  darkening and gravity darkening, the last two switching from convective
  (g^0.08) to radiative (g^0.25, no cells) above ~7000 K; its face towards
  the disk is irradiated except along the equator, which the rim shadows
  (`inDiskShadow`). At L1 the gradient is zero, so the normal there needs a
  fallback: the NaN it used to produce was blurred by the bloom over the
  whole frame. Every /exotic shader's output now goes through `sane()`.
- **HL Tau** (`utils/protoplanetaryDisk.js`), at `/exotic/hl-tau`. A disk
  where planets are forming, as ALMA imaged it in 2014 (ALMA Partnership
  2015): seven dark gaps at their measured radii (13.2 to 91 AU, via Pinte
  et al. 2016), each a Gaussian notch with its own width and depth, seen
  46.7° from face-on in the "As ALMA sees it" shot. Light goes straight, so
  there is no integrator. Two views, cross-faded: **millimetre** is the
  pebble-sized dust in the midplane, drawn where the ray crosses the plane as
  a slab of optical depth τ(r) at T ∝ r^−½ (Rayleigh–Jeans, so brightness is
  T(1 − e^−τ/μ)), in the ALMA image's false orange; **starlight** marches a
  flaring gas layer (h/r ∝ r^¼, column ∝ 1/r) that scatters the star's light
  forwards (Henyey–Greenstein, g = 0.55), lit only in a skin four scale
  heights up where the starlight's optical depth from the star falls below
  one, and shown r²-scaled the way scattered-light images are. Edge on, that
  gives the two lit surfaces and the dark lane of a real edge-on disk. The
  march is sphere-traced through the empty wedge above and below the gas and
  stepped at a quarter scale height inside it. Three planets sit in the
  deepest gaps, as heavy as Kanagawa et al. (2016)'s width–mass fit says
  (0.5, 0.31 and 0.05 Jupiters), orbiting at their Kepler rate, each raising
  a Rafikov (2002) spiral wake in the gas (Muto et al. 2012's form). The
  tests pin Kepler, the gap depths, the bright-ring-dark-gap order of the
  profile, the width–mass round trip and the wake's shape. A shot can set
  settings too (`set` in `exoticScenes.js`): "Edge on" switches to starlight.
- **WR 104** (`utils/pinwheel.js`), at `/exotic/wr104`. A Wolf–Rayet star
  and an O/B companion whose colliding winds make dust on a hollow cone
  round the companion; the cone turns with the 241.5-day orbit and the dust
  flies straight out, so it is an analytic field, no simulation: a point at
  r holds dust if, r/v ago, the cone's surface pointed at it (`dustDensity`).
  Period, the 0.28 mas/day expansion (1250 km/s at 2.58 kpc, so turns 174 AU
  apart) and the 34 AU dust-free middle are Tuthill et al. (2008)'s; the
  cone's half-angle is Eichler & Usov (1993)'s fit to the wind momentum
  ratio η, which the drawer's slider sets; the cone trails the orbit by
  atan(v_orbit/v_wind), about 5°. The dust cools as r^−0.4 from 1500 K,
  clumped by noise fixed to each parcel's departure time and angle round the
  cone, so the clumps fly out with it, some thrown a little ahead of the rest
  and some condensing later (that noise is baked, so the clock wraps after
  `CLUMP_PERIODS` orbits, where it repeats).

  *Two views of it.* "Mid-infrared", the default, is a prediction and is
  labelled as one: Planck's law in three bands (`MID_BANDS`, `midInfrared`)
  mapped to blue, green and red, so a turn's colour is its temperature. The
  fall in brightness with distance is part taken out (`KEEP_FALL`) and the
  ratios between bands are drawn out (`stretch()` in the shader), or only the
  first two turns would show; the credit says both. "Keck" is the 2.2 µm glow
  alone, log-stretched into the black-red-white false colour those images are
  shown in, and shows what Keck saw: about two turns.

  *The march* (`PINWHEEL_DUST_FRAG`). The shell is far thinner than any even
  step worth taking, and steps longer than it is thick are what drew ripples
  between the turns: with the steps capped at its thickness the difference
  from an 8× finer march fell from 1.00 to 0.12 of 255, where jittering the
  first step did nothing. So a ray goes from shell to shell instead: a point's
  phase round the orbit says how far off the next one is, `hop` is bounded by
  how fast that phase can change, and a jump that lands in or past a shell is
  taken back half way. Through a shell it takes a few steps, the
  Gaussian integrated exactly along a curve through both ends. Two traps: a
  ray skimming a turn's edge has no rate of change for a moment, so the
  winding's own curvature has to be in the bound (left out, it draws hatching
  along every rim); and a long step has to read the clumps averaged over its
  own length (`parcel()`), or it makes grain. To check it, march the same
  frame 8× finer and compare: 1.1–2.2 of 255 rms at 1440 × 900.
  The dust is soft, so it is drawn at a fraction of the screen's resolution
  (`DUST_PIXELS`, fewer from the side or close in, `dustShare`) and scaled up
  under stars drawn at full.

  *Close in.* "Engine room" is the two stars themselves and the shock where
  their winds meet, on Canto, Raga & Wilkin (1996)'s thin-shell form
  (`shockBow`), its colour a display choice. "Pull back" (`SCRIPTS.pullBack`
  in `Exotic3D.jsx`, `pullBackPose`) goes from there to the whole spiral,
  7 to 4300 AU in 15 s at an even rate of e-folds; any press, wheel or key
  stops it. The wheel goes on in to 0.2 AU from the O/B star: from 6.5 AU the
  camera's aim eases from the middle of the orbit to that star (`closeAim`),
  the clock slows with distance (`orbitSeconds`), `keepOffStar` holds it off
  the Wolf–Rayet star, and the gas is dimmed to suit the star's brightness.
  Its face is kept just under the bloom's threshold, which would blotch it.
  The tests pin the wind speed, the spacing, the cone fit, the
  dust's position against `spiralCrossings`, the pattern's rotation once per
  orbit, the bands' order from hot to cold and the shock's momentum balance.
  The stars' masses are assumed (10 and 20 suns); only the separation they
  imply shows.
- **Ring Nebula** (`utils/planetaryNebula.js`), at `/exotic/ring`. The
  first object that glows in emission lines rather than as a blackbody.
  The shell is a triaxial ellipsoid (O'Dell et al. 2013) with its long axis
  close to our line of sight, which is why we see a ring: we look down a
  barrel. Its density is a shell thick round the waist and thinner over the
  poles, a tenuous fill inside and a faint halo outside, all squared for the
  emission (recombination and collisional lines both go as n²). Each line
  shines in its own layer, hardest ultraviolet nearest the star
  (`zoneWeights`): He II innermost, [O III] through the cavity, hydrogen
  wherever the gas is ionised, [N II] and [S II] piled up at the ionisation
  front. The colours are each line's wavelength through the CIE 1931 curves
  (`lineRGB`, so a watt of teal [O III] looks brighter than a watt of
  deep-red H-α), times the line's strength against H-β; "Hubble palette"
  swaps them for the SHO mapping. Both are just six colour uniforms the CPU
  eases between. From JWST (Wesson et al. 2024): the 135,000 K star 2" off
  centre, the cool companion 15,000 AU out, the dense globules (cells on a
  sphere stretched along the radius, so each is a head with a tail pointing
  away from the star, dusty enough to block what is behind) and the halo's
  faint arcs. The arcs are finer than a halo step, so each step averages
  cos(2πr/λ) over its own length exactly (a sinc) instead of sampling it,
  which aliased into moiré. The tests pin the line colours, the star's
  ionising photon rate (Planck's law above 13.6 eV: about 2×10⁴⁶ s⁻¹), the
  Strömgren radius's closed form and the density's shape.
- **Tidal disruption** (`utils/tidalDisruption.js`), at `/exotic/tde`. A
  0.6-sun white dwarf and a 10⁴-sun hole, the pairing Rosswog, Ramirez-Ruiz
  & Hix (2009) simulated, chosen so the whole event fits one frame at its true
  size: torn apart at r_t = R*(M/M*)^⅓ ≈ 15 M, its most bound debris back
  within about 14 minutes from a few hundred M out (a Sun-like star round a
  supermassive hole swings out fifty times further and takes weeks). The star
  comes in on a parabolic Schwarzschild orbit, stretched by the tide, and lets
  go at r_t (or at pericentre, if it only grazes it): the frozen-in
  approximation. From then on it is a lattice of 1401 × 5 particles, each on
  its own exact timelike geodesic in the plane (d²x/dτ² = −x/r³ (1 + 3L²/r²),
  stepped in coordinate time with RK4 at a step ∝ r^3/2). Rows are spaced by
  when they come back rather than evenly along the star, so the stream that
  returns has no gaps, and the five threads are let go close together
  (`HELD`), standing in for the stream's own gravity, which holds it narrow
  (Kochanek 1994, Coughlin & Nixon 2015) and isn't simulated.

  *The collision* is modelled, and says so. Precession turns each orbit, so
  the way out crosses the way in: `crossR` and `crossingAngle` follow from a
  real particle's energy and angular momentum (74 M at β = 1.5). Gas that gets
  there loses the part of its velocity a head-on meeting would cost, and that
  power is what lights the flash and the fan of gas thrown off
  (Lu & Bonnerot 2020). It keeps its angular momentum, circularises, and joins
  the disk.

  *The disk* (`utils/viscousDisk.js`) is a real one, not particles: rings of
  mass spreading by the viscous diffusion equation (Lynden-Bell & Pringle
  1974), fed by whatever circularises, draining into the hole. The tests hold
  it to the closed form for a spreading ring, to losing no mass but what falls
  into the hole, and to being hottest at 49/36 of its inner radius once fed
  steadily. Its temperature is a display mapping
  (`DISK_KELVIN`): the real one would shine in X-rays. Late debris joins it on
  arrival (`DISK_CATCHES`), or it lay across it in bars.

  *Drawing it.* The stream is drawn into float textures over ln r × angle, by
  the GPU where it can blend floats (`utils/debrisGpu.js`) and by
  `utils/debrisRaster.js` where it can't, from the same list of capsules. The
  grid zooms in on the debris (`fitRaster`): on the whole plane a young stream
  is a few texels wide and showed every one. A second texture holds where in
  the star the gas came from, which is what lets threads run along the stream
  however it bends; shocked gas goes in a small third. The ray tracer
  (Schwarzschild, each ray in its own plane, w'' = 3w² − w) meets the plane at
  exact points, known from the start to be half a turn apart, so its steps can
  be long (`stepScale` 0.3). The disk's turbulence is read with `textureGrad`
  and a footprint worked out by hand (`footprint()`), since fine rings seen
  edge on beat against the pixels otherwise. Rays that pass within two pixels
  of the photon ring are averaged from six, or it breaks into dots.

  *The camera and the clock* (`utils/tdeDirector.js`). The run is told in
  beats: approach, tear, flight, collision, build, disk. Each has its own pose
  and its own time-lapse, the flight's paced by how fast the debris swings and
  recedes so the camera can stay with it. The fixed shots are framed by it
  too, wide enough for whatever is happening. Its tests play whole runs and
  check that the star takes at least 6 s to fall in, that the phases never go
  back, shallow or deep, and that the camera never jumps. A scene may also return
  `fade` (it fades between runs) and a `dispose`.
- **Texture lookups and the D3D compiler.** On Windows, Chrome's WebGL runs
  on ANGLE over Direct3D, whose compiler can't keep a texture lookup with
  implicit derivatives (`texture()`) inside a loop with a dynamic exit or a
  branch it can skip: it unrolls the loop or flattens the branch. HL Tau's
  millimetre view ran at a seventh of its speed because the skipped starlight
  march ran anyway. `blackbody()` (`COLOUR_GLSL`) now uses `textureLod`,
  which every shader here, Gargantua's included, gets for free.
- **What keeps them fast.** Three things, each easy to undo by accident:
  - *Noise is painted once* (`utils/exoticBake.js`). The Milky Way, the
    wormhole's nebula, the turbulence in both disks and WR 104's clumps never
    change, only turn or drift, so each is rendered into a texture when the
    object opens, by the same GLSL that used to run per pixel per frame. The
    stars are still drawn per pixel, so they stay sharp at any zoom.
  - *No `isnan()` or `isinf()`.* On a Mac, either one anywhere in a shader
    makes Chrome compile the whole program without fast maths, which cost
    2–4×. `sane()` tests the exponent bits instead. The same freedom means
    undefined maths really is undefined: `pow(x, 2.0)` of a negative x came
    out NaN, so squares go through `sq()`. `exoticScenes.test.js` fails on
    `isnan`, `isinf` or `texture(` in any of these shaders.
  - *Steps are sized in angle, not distance*, wherever the equations allow.
    `stepScale` is therefore radians of sweep for Gargantua, the wormhole and
    the disruption, and not comparable with the marched objects'.
  When timing them, keep the browser's normal frame pacing for anything about
  smoothness: with `--disable-frame-rate-limit --disable-gpu-vsync` the page
  queues frames faster than the GPU draws them and then appears to freeze for
  seconds, which no visitor sees.

### One interface

`index.css` opens with the design system: one scale per dimension (space,
radius, type, motion), two surface families (`chrome` over the scene, `panel`
on the page) and one accent — amber means *this control is on* or *this is the
thing to do next*; green and red (`--positive`, `--negative`) are status, never
state. Below the tokens are the shapes the interface repeats, and every page is
built from them rather than from inline copies:

| Shape | Class / component | Where |
| --- | --- | --- |
| icon button over the scene | `.chrome-btn` | header, Gargantua's settings, the AR toggle |
| uppercase capsule toggle | `.chip` (`.chip-icon`) | scene toggles on a phone, explore, tracker follow |
| reported status | `.status-pill[data-tone]` | the tracker's Live / Offline |
| the thing to do | `.action-btn` (`data-variant="quiet"`) | every dialog, the tracker's location row |
| settings panel | `.drawer` + `.opt-row` / `.opt-grid` + `EdgeTab` | solar-system view options, sky settings, Gargantua |
| list of places or choices | `.menu` + `.menu-item` | burger menu, language, system picker, search results |
| ask / notice | `SceneDialog` | location, AR permission, Gargantua's phone and GPU notices |
| way out | `SceneBack` / `PageHeader` | every non-home page, on the same line |
| caption + number | `.label` + `.figure` | stats, annotations, HUDs |
| a name floating in a 3D scene | `.scene-label[data-size]` | planet/moon labels, the night sky's stars and constellations |
| text input / select | `.glass-input` | search, the night sky's cities, Compare's pickers |

Behaviour is shared the same way: `useEscape` is one stack of layers, so Escape
closes only the top one (`{ page: true }` puts a page's own way out at the
bottom); `useMenuKeys` gives any `.menu` its arrow keys; `useDialogFocus` holds
Tab inside a modal; `useGoBack` returns in history, or home for a visitor who
landed here. Text that floats over the scene carries `data-label-yield`, and
`utils/labelLayout.js` keeps object labels off it.

Two alignments, never mixed: **chrome frames the window** — the header row (`.edge-row`) and everything floating over a scene (`--scene-inset`) sit on a fixed 32px gutter from the window's own edges (20px on a phone) — while **reading content** (catalog cards, the tracker's panels) sits on the centred 1280px `.spine`. Chrome rode the spine until 5.14.2, which on a wide monitor boxed the whole interface in a few hundred pixels from the edges of an edge-to-edge scene.

`--float-bg` is the one near-opaque pane for anything that opens *over* the
scene (drawers, menus, the category bar): `.glass` washes out with the Sun
behind it. Sliders share one thumb and track (`.plain-slider`, `.drift-slider`,
`.time-scrub` differ only in the track's paint). Before adding a raw px value,
a duration or a fresh `rgba()` to a component, look for it here.

### Internationalisation

The interface is in English, Vietnamese and Arabic; Arabic lays the page out
right-to-left. There is no i18n library — `src/i18n/translate.js` is forty
lines of key lookup, one `{placeholder}` interpolation form, and
`Intl.PluralRules` for the plural categories. react-i18next is forty kilobytes
to reach the same place on a page that spends its budget on textures.

Two things are being translated, and they are different problems:

- **The interface** — ~200 strings in `src/i18n/locales/{en,vi,ar}.js`, written
  to be translated. `en` is bundled (it is the fallback behind every missing
  key); `vi` and `ar` are dynamic `import()` chunks, so a reader who never
  switches never downloads them. Arabic alone is 28 KB gzipped.
- **The catalog** — 70 objects with a name, a type, a paragraph and ~800 stat
  *values*, which are not sentences ("2,439.7 km", "−180 to 430 °C",
  "Herschel, 1781"). `src/i18n/localizeCatalog.js` and
  `src/i18n/catalog/{ar,vi}.js` handle the value grammar — a number, a unit and
  a qualifier drawn from a small vocabulary — rather than translating free
  text. Catalog numbers stay in Western digits and English grouping.

**Coverage is enforced by generated tests.** `src/i18n/i18n.test.js` fetches
every locale and, for each non-English one, asserts it translates every key
English has and carries none English does not — plus scene-body names, category
labels and the prose checks. A missing key is a caught test failure, not an
English sentence surfacing mid-page. So **adding any `t()` key means adding it
to all three locale files** (and catalog text to both catalog files). Adding a
whole language is a known checklist — `locales/index.js`, a `load.js` loader,
the two locale files, the two catalog files, and a 240-entry country list;
`i18n.test.js` and `countries.test.js` tell you what is still missing.

RTL detail: the `flip-rtl` class (`index.css`) mirrors an icon in the Arabic
layout, but any inline `transform` overrides it, so components that need both
fold the flip into their transform string.

### Assets

Textures ship at 2K, with a 1K set under `public/textures/1k/` for phones.
Bodies with no photographic map are painted at runtime, which costs no
download at all.

The ISS (2.8 MB) and Vesta (1.9 MB) meshes are decimated for the web and still
dominate the payload, so the phone tier (`heavyModels: false`) does not fetch
them with the scene. Vesta keeps a painted sphere, which is what every other
small body gets anyway. A sphere is the wrong shape for the ISS, so that model
is fetched the moment you focus it instead. Everywhere else both load during
idle time rather than blocking the first frame.

The other craft orbiting Earth in the scene (Tiangong, Hubble, Chandra) have
no file at all: they are `MOON_DATA` entries flagged `craft`, drawn as an
orbit path and a finder ring, and the procedural model the catalog viewer
uses (`utils/spacecraftModels.js`) is built into the scene only when you focus
one. Chandra is the one elliptical orbit in `MOON_DATA` (`ecc`, `eccTrue`,
`peri`; `moonOffset()` solves Kepler's equation for it): rounder in the
compressed layout, where its real e ≈ 0.8 would dip perigee inside the
low-orbit rings, easing to the real shape at true sizes.

`public/sitemap.xml` is generated: run `node scripts/build-sitemap.mjs` after
adding an object, tab or exotic scene (`sitemap.test.js` fails until you do).

`src/data/landPoints.json` is the odd one out: 15,840 coastline and interior
points sampled from Natural Earth (public domain), which the ISS tracker uses
to name the nearest country. It is loaded with a dynamic `import()` so it lands
as its own ~21 KB chunk that only that page fetches. Regenerate it with
`node scripts/build-land-points.mjs`, which documents the sampling and the
accuracy it buys.

A reverse-geocoding API cannot answer this question, which is why the table
exists: the station is over water about seven tenths of the time, and
wheretheiss.at's own coordinate endpoint returns `"??"` for every point at sea.
"Nearest" and "over" are different questions, and only the first has an answer
most of the time.

CI enforces a budget on `public/textures`, `public/models` and `dist`. If you
need to raise it, that should be a deliberate decision rather than a surprise.

### Deployment

Static build, served by Render from `frontend/dist`, with Cloudflare (DNS +
CDN) in front of `p4rsec.com`. Pushing to `main` deploys.

Client-side routing needs the host to hand unknown paths back to the SPA. The
build emits a `404.html` copy of the shell, which makes deep links work
anywhere with no configuration — but they still answer with a 404 *status*,
which link previews and crawlers treat as broken. For a proper 200, set the
rewrite in Render → Settings → Redirects/Rewrites:

    Source /*   Destination /index.html   Action Rewrite

`render.yaml` declares the same rule, but it only applies automatically if the
service was created from a blueprint.

Two things that have bitten before:

- **The repo-root `.gitignore` has a broad `*.txt` rule** from unrelated
  boilerplate. A `.txt` file added under `frontend/public/` (a `robots.txt`,
  say) is silently untracked until it is allow-listed with a `!` line. Run
  `git status` and confirm new static files show as staged.
- **Cloudflare caches at the edge for five minutes.** A path that 404-fell-back
  to the SPA shell before its real file existed stays cached as `text/html`
  until the TTL lapses or the cache is purged. Verify a deploy with a
  cache-buster query (`?cb=…` → `cf-cache-status: MISS`); the clean URL a
  crawler sees can lag.
