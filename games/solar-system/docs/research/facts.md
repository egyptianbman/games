# Solar Voyager — Body Database (Research)

The complete fact database for the game. Every number is a real-world value drawn from NASA
planetary fact sheets (NSSDCA/JPL), the International Astronomical Union, and mission results
(current as of late 2026). Each body has a **machine-readable JSON block** (parse with `jq`,
JSON parsers, or a regex like ```` ```json ```` … ```` ``` ````) followed by nothing else — the
human-readable text lives here in the intro and inside the facts themselves.

**Schema notes (consistent across every body):**
- `mass_earth`: mass in Earth masses (Earth = 1). For the Sun, 1 Earth = 333,000.
- `rotation_hours`: sidereal day length in hours; `retrograde: true` means it spins backward.
- `mean_temp_c`: mean surface (or cloud-top) temperature in °C. `temp_range_c` gives extremes when useful.
- `moons`: number of officially recognized moons (or null for non-planets without a count).
- `orbit`: Keplerian elements for realistic orbit simulation — `semi_major_axis_au`,
  `eccentricity`, `inclination_deg` (to the ecliptic), `orbital_period_days`, `perihelion_au`,
  `aphelion_au`. Moons replace `orbit` with `parent` + `distance_km` + `orbital_period_days`.
- `wow_facts`: 2–3 kid-friendly facts, each ≤ 15 words.
- `did_you_know`: a comparison-style fun fact where natural (null otherwise).
- `game_notes`: suggested visual/landing/gameplay quirk.

Scale guidance for the engine: real distances are enormous (Neptune is 30 AU out; moons orbit
within a few million km of their planets). Keep real *ratios* (orbit shape, relative sizes,
period relationships) but apply a scene-scale compression factor, and note it in the HUD.

---

## The Sun

```json
{
  "id": "sun",
  "name": "Sun",
  "type": "star",
  "diameter_km": 1392700,
  "mass_earth": 333000,
  "mass_kg": 1.989e30,
  "distance_from_sun_au": 0,
  "orbital_period_days": null,
  "rotation_hours": 601,
  "mean_temp_c": 5505,
  "temp_range_c": "surface ~5,505 °C; core ~15,000,000 °C",
  "moons": null,
  "composition": "G-type star: ~73% hydrogen, ~25% helium, a little oxygen and carbon.",
  "game_notes": "Cannot truly land — hovering close makes the screen glow white-orange and warnings appear; gently pull away to survive. Add lens flare and animated plasma granulation."
}
```

Wow facts:
- A million Earths could fit inside the Sun — with room to spare.
- The sunlight hitting your skin left the Sun about 8 minutes ago.
- The Sun is a giant ball of glowing gas, so there's no ground to land on.

Did you know? You could line up 109 Earths across the Sun's width.

---

## Mercury

```json
{
  "id": "mercury",
  "name": "Mercury",
  "type": "planet",
  "diameter_km": 4879,
  "mass_earth": 0.055,
  "mass_kg": 3.301e23,
  "distance_from_sun_au": 0.387,
  "orbital_period_days": 88,
  "rotation_hours": 1407.6,
  "mean_temp_c": 167,
  "temp_range_c": "−173 °C at night to 427 °C in daylight",
  "moons": 0,
  "composition": "Huge iron core with a rocky crust; only a whisper-thin exosphere of oxygen and sodium.",
  "orbit": {"semi_major_axis_au": 0.387, "eccentricity": 0.2056, "inclination_deg": 7.0, "orbital_period_days": 88.0, "perihelion_au": 0.307, "aphelion_au": 0.467},
  "game_notes": "Small gray cratered world, fastest and most eccentric planet orbit — great for a fast slingshot. Landing is easy (low gravity, no air). Blazing day side, freezing night side."
}
```

Wow facts:
- A year on Mercury lasts just 88 days — the fastest orbit of any planet.
- Mercury's dayside is scorching, but night drops far below freezing.
- Its cratered face looks just like our Moon — no air to wash craters away.

Did you know? Mercury is only a little bigger than Earth's Moon.

---

## Venus

```json
{
  "id": "venus",
  "name": "Venus",
  "type": "planet",
  "diameter_km": 12104,
  "mass_earth": 0.815,
  "mass_kg": 4.867e24,
  "distance_from_sun_au": 0.723,
  "orbital_period_days": 224.7,
  "rotation_hours": 5832.5,
  "retrograde": true,
  "mean_temp_c": 464,
  "temp_range_c": "surface almost constant at ~464 °C, hot day and night",
  "moons": 0,
  "composition": "Rocky planet wrapped in a crushing 92-atmosphere blanket of carbon dioxide with clouds of acid droplets.",
  "orbit": {"semi_major_axis_au": 0.723, "eccentricity": 0.0068, "inclination_deg": 3.4, "orbital_period_days": 224.7, "perihelion_au": 0.718, "aphelion_au": 0.728},
  "game_notes": "Brightest object after the Moon — pale yellow with swirling cloud decks. From orbit, surface is a dull orange glow through haze; 'landing' means descending through thick clouds."
}
```

Wow facts:
- Venus spins backward — on Venus, the Sun rises in the west.
- One Venus day lasts longer than its whole year.
- Venus hides under thick clouds that trap heat like a super-blanket.

Did you know? Venus is nearly Earth's twin in size, but its surface is hot enough to melt metal.

---

## Earth

```json
{
  "id": "earth",
  "name": "Earth",
  "type": "planet",
  "diameter_km": 12742,
  "mass_earth": 1.0,
  "mass_kg": 5.972e24,
  "distance_from_sun_au": 1.0,
  "orbital_period_days": 365.26,
  "rotation_hours": 23.93,
  "mean_temp_c": 15,
  "moons": 1,
  "composition": "Rocky world with a liquid iron core, oceans, and a nitrogen–oxygen air blanket full of life.",
  "orbit": {"semi_major_axis_au": 1.0, "eccentricity": 0.0167, "inclination_deg": 0.0, "orbital_period_days": 365.26, "perihelion_au": 0.983, "aphelion_au": 1.017},
  "game_notes": "Home world and spawn point: blue oceans, white clouds, green-brown continents. Landing is friendly; use it as the tutorial hub with fact-card kiosks."
}
```

Wow facts:
- Earth is the only world we know of bursting with rivers, forests, and whales.
- About 71% of Earth is ocean — that's why it glows blue from space.
- Earth's air acts like a cozy blanket keeping us warm and safe.

Did you know? Earth moves around the Sun at about 107,000 km/h — yet we feel no motion at all.

---

## Mars

```json
{
  "id": "mars",
  "name": "Mars",
  "type": "planet",
  "diameter_km": 6779,
  "mass_earth": 0.107,
  "mass_kg": 6.417e23,
  "distance_from_sun_au": 1.524,
  "orbital_period_days": 687,
  "rotation_hours": 24.62,
  "mean_temp_c": -63,
  "temp_range_c": "−153 °C at the poles to 20 °C at the equator in daylight",
  "moons": 2,
  "composition": "Rusty rocky planet with a thin carbon-dioxide air, polar ice caps, and giant canyons.",
  "orbit": {"semi_major_axis_au": 1.524, "eccentricity": 0.0934, "inclination_deg": 1.85, "orbital_period_days": 687, "perihelion_au": 1.381, "aphelion_au": 1.666},
  "game_notes": "Red-orange deserts, white polar caps, the vast Valles Marineris canyon. Landable everywhere; a day feels almost exactly like Earth's — perfect first colony world."
}
```

Wow facts:
- Mars hosts the solar system's tallest volcano — Olympus Mons.
- Mars looks red because its dust is covered in rust.
- Mars has two tiny potato-shaped moons: Phobos and Deimos.

Did you know? Olympus Mons is almost three times taller than Mount Everest.

---

## Jupiter

```json
{
  "id": "jupiter",
  "name": "Jupiter",
  "type": "planet",
  "diameter_km": 139820,
  "mass_earth": 317.8,
  "mass_kg": 1.898e27,
  "distance_from_sun_au": 5.204,
  "orbital_period_days": 4332.6,
  "rotation_hours": 9.93,
  "mean_temp_c": -110,
  "temp_range_c": "cloud tops about −110 °C; interior grows hotter with depth",
  "moons": 115,
  "composition": "Gas giant of hydrogen and helium with colorful cloud bands and a storm bigger than Earth.",
  "orbit": {"semi_major_axis_au": 5.204, "eccentricity": 0.0489, "inclination_deg": 1.3, "orbital_period_days": 4332.6, "perihelion_au": 4.95, "aphelion_au": 5.46},
  "game_notes": "No surface — 'landing' means floating down through swirling tan/orange/white cloud bands until the game bounces you gently back up. Show the Great Red Spot as a landmark."
}
```

Wow facts:
- More than 1,300 Earths could fit inside Jupiter.
- Jupiter's Great Red Spot is a storm wider than Earth, raging for centuries.
- Jupiter spins so fast it looks squashed, fatter at the middle than the poles.

Did you know? Jupiter has 115 official moons — a tiny solar system of its own.

---

## Saturn

```json
{
  "id": "saturn",
  "name": "Saturn",
  "type": "planet",
  "diameter_km": 116460,
  "mass_earth": 95.2,
  "mass_kg": 5.683e26,
  "distance_from_sun_au": 9.537,
  "orbital_period_days": 10747,
  "rotation_hours": 10.7,
  "mean_temp_c": -140,
  "moons": 274,
  "composition": "Gas giant of hydrogen and helium, famous for a dazzling ring system of ice and rock.",
  "orbit": {"semi_major_axis_au": 9.537, "eccentricity": 0.0542, "inclination_deg": 2.49, "orbital_period_days": 10747, "perihelion_au": 9.02, "aphelion_au": 10.05},
  "game_notes": "The postcard planet: pale gold with enormous bright rings of ice chunks. Rings should be visible from afar and sparkly up close. Gas giant — no landing, float instead."
}
```

Wow facts:
- Saturn's rings are billions of sparkling chunks of ice and rock.
- Saturn is so light it would float if you found a big enough bathtub.
- Saturn has 274 known moons — the moon champion of the solar system.

Did you know? The rings are 280,000 km wide but in most places only tens of meters thick.

---

## Uranus

```json
{
  "id": "uranus",
  "name": "Uranus",
  "type": "planet",
  "diameter_km": 50724,
  "mass_earth": 14.5,
  "mass_kg": 8.681e25,
  "distance_from_sun_au": 19.19,
  "orbital_period_days": 30589,
  "rotation_hours": 17.2,
  "retrograde": true,
  "mean_temp_c": -195,
  "moons": 28,
  "composition": "Ice giant: slushy water, ammonia and methane oceans under cold hydrogen-helium air.",
  "orbit": {"semi_major_axis_au": 19.19, "eccentricity": 0.0472, "inclination_deg": 0.77, "orbital_period_days": 30589, "perihelion_au": 18.29, "aphelion_au": 20.1},
  "game_notes": "Pale cyan, almost featureless, with thin dark rings — and tilted on its side, so render it rolling like a bowling ball along its orbit. Ice giant: no landing."
}
```

Wow facts:
- Uranus rolls around the Sun on its side like a bowling ball.
- One year on Uranus lasts 84 Earth years.
- Uranus gets its blue-green color from methane in its air.

Did you know? Because Uranus is tilted, each pole gets 42 years of sunlight, then 42 years of darkness.

---

## Neptune

```json
{
  "id": "neptune",
  "name": "Neptune",
  "type": "planet",
  "diameter_km": 49244,
  "mass_earth": 17.1,
  "mass_kg": 1.024e26,
  "distance_from_sun_au": 30.07,
  "orbital_period_days": 59800,
  "rotation_hours": 16.1,
  "mean_temp_c": -200,
  "moons": 16,
  "composition": "Ice giant of water, ammonia and methane ices under supersonic-wind hydrogen-helium skies.",
  "orbit": {"semi_major_axis_au": 30.07, "eccentricity": 0.0112, "inclination_deg": 1.77, "orbital_period_days": 59800, "perihelion_au": 29.81, "aphelion_au": 30.33},
  "game_notes": "Deep vivid blue with wispy white clouds and a dark storm spot. Windiest world in the game — animate fast cloud streaks. Farthest planet: reward for long expeditions."
}
```

Wow facts:
- Neptune's winds are the fastest anywhere — over 2,000 km/h.
- Neptune was found with math before anyone ever saw it through a telescope.
- Light from the Sun takes more than 4 hours to reach Neptune.

Did you know? Neptune completed its first full orbit since discovery in 2011 — a 165-year lap.

---

## Pluto (dwarf planet)

```json
{
  "id": "pluto",
  "name": "Pluto",
  "type": "dwarf-planet",
  "diameter_km": 2377,
  "mass_earth": 0.00218,
  "mass_kg": 1.303e22,
  "distance_from_sun_au": 39.5,
  "orbital_period_days": 90410,
  "rotation_hours": 153.3,
  "mean_temp_c": -229,
  "moons": 5,
  "composition": "Rocky ice world with nitrogen-methane glaciers and a whiff of nitrogen air.",
  "orbit": {"semi_major_axis_au": 39.48, "eccentricity": 0.2488, "inclination_deg": 17.16, "orbital_period_days": 90410, "perihelion_au": 29.66, "aphelion_au": 49.3},
  "game_notes": "Tan and reddish with a huge bright HEART-shaped plain — the signature landmark. Its tilted, stretchy orbit sometimes dips inside Neptune's. Small but landable; icy nitrogen cliffs."
}
```

Wow facts:
- Pluto has a giant heart-shaped plain made of frozen nitrogen.
- Pluto's biggest moon, Charon, is so large they dance around each other.
- A day on Pluto lasts longer than 15 Earth days.

Did you know? Pluto is smaller than Earth's Moon — tiny but full of surprises.

---

## Ceres (dwarf planet in the asteroid belt)

```json
{
  "id": "ceres",
  "name": "Ceres",
  "type": "dwarf-planet",
  "diameter_km": 940,
  "mass_earth": 0.00016,
  "mass_kg": 9.38e20,
  "distance_from_sun_au": 2.77,
  "orbital_period_days": 1680,
  "rotation_hours": 9.07,
  "mean_temp_c": -105,
  "moons": 0,
  "composition": "Rocky, dusty crust over a slushy interior that may hide a briny underground ocean.",
  "orbit": {"semi_major_axis_au": 2.77, "eccentricity": 0.0758, "inclination_deg": 10.6, "orbital_period_days": 1680, "perihelion_au": 2.55, "aphelion_au": 2.98},
  "game_notes": "Largest object in the asteroid belt — the 'gateway' asteroid stop between Mars and Jupiter. Gray, cratered, with one mysterious bright spot (Occator crater's salt glint)."
}
```

Wow facts:
- Ceres holds about a third of the whole asteroid belt's mass.
- Ceres may hide a slushy salty ocean beneath its dusty skin.
- A day on Ceres is just 9 hours — a fast sunrise to fast sunset.

Did you know? Ceres is big enough to be round — that's what makes it a dwarf planet.

---

## Earth's Moon

```json
{
  "id": "moon",
  "name": "Moon",
  "type": "moon",
  "parent": {"body": "Earth", "distance_km": 384400},
  "diameter_km": 3474,
  "mass_earth": 0.0123,
  "mass_kg": 7.342e22,
  "orbital_period_days": 27.3,
  "rotation_hours": 655.7,
  "mean_temp_c": -20,
  "temp_range_c": "−173 °C to 127 °C",
  "composition": "Airless rock: gray dust, flat lava plains called maria, and billions of craters.",
  "game_notes": "Classic landing target with low gravity (1/6 of Earth's) — big jumps! Show Earth hanging in the black sky. Footpad trails and a flag are natural touches."
}
```

Wow facts:
- The Moon always shows Earth the same face — we never see its back.
- Moon footprints will last millions of years: there's no wind to erase them.
- The Moon's gravity makes Earth's oceans rise and fall as tides.

Did you know? You could fit all seven continents inside the Moon's width, easily.

---

## Phobos

```json
{
  "id": "phobos",
  "name": "Phobos",
  "type": "moon",
  "parent": {"body": "Mars", "distance_km": 9376},
  "diameter_km": 22.5,
  "mass_earth": 1.8e-09,
  "mass_kg": 1.07e16,
  "orbital_period_days": 0.319,
  "mean_temp_c": -40,
  "composition": "Dark, dusty potato-shaped rock covered in one giant crater called Stickney.",
  "game_notes": "Tiny, irregular and fast — orbits Mars in under 8 hours, rising in the west and setting in the east twice a day. Gravity so weak a thrown rock escapes. Ladder-on, suit-on landing."
}
```

Wow facts:
- Phobos races around Mars faster than Mars spins.
- Phobos is potato-shaped and only about 22 kilometers across.
- In about 50 million years Phobos will break apart into a ring.

Did you know? Phobos is thin — you could cover huge US states with it, twice.

---

## Deimos

```json
{
  "id": "deimos",
  "name": "Deimos",
  "type": "moon",
  "parent": {"body": "Mars", "distance_km": 23460},
  "diameter_km": 12.4,
  "mass_earth": 3.4e-10,
  "mass_kg": 2.0e15,
  "orbital_period_days": 1.263,
  "mean_temp_c": -40,
  "composition": "Dark, crater-dusty rock, smoother than Phobos, covered in loose soil.",
  "game_notes": "Even smaller than Phobos and slower — from its surface, Mars looks tiny in the sky. A quiet, remote achievement-badge landing spot."
}
```

Wow facts:
- Deimos is so small you could barely call it a mountain-sized rock.
- From Deimos, Mars looks about one-third as wide as the Moon looks from Earth.
- Deimos drifts around Mars in a little over a day.

Did you know? Deimos orbits in the same direction Mars spins, so it rises in the east.

---

## Io

```json
{
  "id": "io",
  "name": "Io",
  "type": "moon",
  "parent": {"body": "Jupiter", "distance_km": 421700},
  "diameter_km": 3643,
  "mass_earth": 0.015,
  "mass_kg": 8.93e22,
  "orbital_period_days": 1.769,
  "mean_temp_c": -143,
  "composition": "Volcanic world: sulfur and sulfur-dioxide make it yellow, orange, and black like a pizza.",
  "game_notes": "The most volcanically active world in the game — erupting plumes up to 400 km tall. Colorful sulfur-stained terrain; land between eruptions for safety."
}
```

Wow facts:
- Io is a pizza-colored world with over 400 active volcanoes.
- Io's volcanoes spray stuff 400 km straight up — taller than any mountain.
- Jupiter's gravity kneads Io like dough, keeping its insides hot and melt-y.

Did you know? Io is almost exactly the size of Earth's Moon.

---

## Europa

```json
{
  "id": "europa",
  "name": "Europa",
  "type": "moon",
  "parent": {"body": "Jupiter", "distance_km": 671000},
  "diameter_km": 3122,
  "mass_earth": 0.008,
  "mass_kg": 4.8e22,
  "orbital_period_days": 3.551,
  "mean_temp_c": -171,
  "composition": "Ice shell over a salty ocean — the ice is crisscrossed with rusty brown cracks.",
  "game_notes": "Smoothest icy surface in the solar system: pale with reddish line cracks. Drilling through ice to a hidden ocean is the headline 'wow' moment. Slippery landing zone!"
}
```

Wow facts:
- Europa hides an ocean with twice as much water as all of Earth's oceans.
- Europa's smooth ice is streaked with brown cracks hundreds of kilometers long.
- Scientists think Europa's hidden ocean might be a good place to look for life.

Did you know? Europa is about 90% the size of Earth's Moon.

---

## Ganymede

```json
{
  "id": "ganymede",
  "name": "Ganymede",
  "type": "moon",
  "parent": {"body": "Jupiter", "distance_km": 1070400},
  "diameter_km": 5268,
  "mass_earth": 0.0248,
  "mass_kg": 1.48e23,
  "orbital_period_days": 7.155,
  "mean_temp_c": -163,
  "composition": "Icy moon with dark ancient terrain and bright grooved bands; has its own magnetic field.",
  "game_notes": "The largest moon in the game — bigger than Mercury! Show dusty bright grooves and icy cliffs. The only moon with a magnetic compass field: fun aurora effect near poles."
}
```

Wow facts:
- Ganymede is the biggest moon — even bigger than the planet Mercury.
- Ganymede is the only moon with its own magnetic field, like a tiny Earth.
- Bright icy bands crisscross Ganymede like frozen river deltas.

Did you know? Ganymede would make a fine planet — it's bigger than both Mercury and Pluto.

---

## Callisto

```json
{
  "id": "callisto",
  "name": "Callisto",
  "type": "moon",
  "parent": {"body": "Jupiter", "distance_km": 1883000},
  "diameter_km": 4821,
  "mass_earth": 0.018,
  "mass_kg": 1.08e23,
  "orbital_period_days": 16.69,
  "mean_temp_c": -139,
  "composition": "Dark, ancient, crater-covered ice-rock — the most heavily cratered world known.",
  "game_notes": "A billion-year-old face pockmarked with craters, brightest one is the Valhalla basin's pale rings. Safe, quiet frontier outpost vibe; possibly a salty ocean below."
}
```

Wow facts:
- Callisto's face is so old and cratered it looks like a giant cosmic pin cushion.
- Callisto may hide a salty ocean deep beneath its frozen surface.
- Callisto is the safest place to park a base near Jupiter — few radiations.

Did you know? Callisto is the third-largest moon, only slightly smaller than Mercury.

---

## Titan

```json
{
  "id": "titan",
  "name": "Titan",
  "type": "moon",
  "parent": {"body": "Saturn", "distance_km": 1221870},
  "diameter_km": 5149,
  "mass_earth": 0.0225,
  "mass_kg": 1.35e23,
  "orbital_period_days": 15.95,
  "mean_temp_c": -179,
  "composition": "Thick nitrogen air like Earth's, with rivers, lakes and rain of liquid methane.",
  "game_notes": "Orange haze hides the surface from space; landing reveals methane lakes and dunes under smog. Dense air means a parachute-and-wing suit could work — light gravity too."
}
```

Wow facts:
- Titan is the only moon with real air — thicker at the ground than Earth's!
- On Titan it rains methane, and rivers carve it into lakes.
- Titan is bigger than Mercury, but made of ice and rock.

Did you know? Titan's air is so thick that with arm-wings you could almost fly, like video-game Peter Pan.

---

## Enceladus

```json
{
  "id": "enceladus",
  "name": "Enceladus",
  "type": "moon",
  "parent": {"body": "Saturn", "distance_km": 238000},
  "diameter_km": 504,
  "mass_earth": 3.7e-07,
  "mass_kg": 1.08e20,
  "orbital_period_days": 1.37,
  "mean_temp_c": -201,
  "composition": "Brilliant white ice with south-pole geysers spraying salty water into space.",
  "game_notes": "The shiniest object in the game — near-perfect reflection. South-pole 'tiger stripe' geysers jet ice grains; fly through a gentle spray cloud for drama, then land on old cratered ice."
}
```

Wow facts:
- Enceladus blasts icy geysers hundreds of kilometers into space.
- Enceladus is the shiniest world we know — it reflects almost all light that hits it.
- The geyser spray comes from a hidden salty ocean under its ice.

Did you know? Enceladus is only about 500 km wide — barely 1/25th the width of Earth's Moon.

---

## Triton

```json
{
  "id": "triton",
  "name": "Triton",
  "type": "moon",
  "parent": {"body": "Neptune", "distance_km": 354800},
  "diameter_km": 2707,
  "mass_earth": 0.00359,
  "mass_kg": 2.14e22,
  "orbital_period_days": -5.877,
  "retrograde": true,
  "mean_temp_c": -235,
  "composition": "Frozen nitrogen world with pinkish ices, cryovolcanoes, and geyser plumes.",
  "game_notes": "Orbits Neptune BACKWARD — it was captured long ago from the Kuiper Belt. Icy cantaloupe-terrain plains, nitrogen geysers, and a frozen southern cap. Chilly achievement landing."
}
```

Wow facts:
- Triton orbits Neptune backward — it's a visitor from the outer solar system.
- Triton is one of the coldest worlds: a chilly −235 °C.
- Triton's geysers blast nitrogen gas up to 8 km into the sky.

Did you know? Triton is the only big moon in the solar system that orbits backward.

---

## Rhea

```json
{
  "id": "rhea",
  "name": "Rhea",
  "type": "moon",
  "parent": {"body": "Saturn", "distance_km": 152950},
  "diameter_km": 1528,
  "mass_earth": 3.9e-07,
  "mass_kg": 2.31e21,
  "orbital_period_days": 4.528,
  "mean_temp_c": -183,
  "composition": "Bright icy moon of water ice with bright ice cliffs and lots of craters.",
  "game_notes": "Second-biggest icy moon of Saturn: bright, cratered, and streaked with bluish ice cliffs. Quick hop from Saturn — good side-quest stop with panoramic ring views."
}
```

Wow facts:
- Rhea sparkles with bright ice cliffs cut by impacts.
- Rhea may wear its own thin, wispy ring of icy dust.
- Rhea is the biggest icy moon orbiting all by itself, no ocean inside.

Did you know? Rhea is big enough to be a dwarf planet — but not big enough to be one.

---

## Mimas

```json
{
  "id": "mimas",
  "name": "Mimas",
  "type": "moon",
  "parent": {"body": "Saturn", "distance_km": 185540},
  "diameter_km": 396,
  "mass_earth": 6.6e-09,
  "mass_kg": 3.75e19,
  "orbital_period_days": 0.942,
  "mean_temp_c": -209,
  "composition": "Small icy moon dominated by the enormous Herschel Crater — a giant impact basin.",
  "game_notes": "The mini 'Death Star' moon: one colossal crater covers a third of its width. Fun physics moment — at Mimas, a 30 km/h hop could launch you clean over the crater rim."
}
```

Wow facts:
- Mimas has a crater so big it looks like a giant cosmic eye.
- The Herschel impact nearly shattered Mimas — it's still in one piece!
- Mimas's Herschel Crater is nearly 130 km wide — a third of Mimas itself!

Did you know? Mimas orbits Saturn in less than a single Earth day.

---

## Umbriel

```json
{
  "id": "umbriel",
  "name": "Umbriel",
  "type": "moon",
  "parent": {"body": "Uranus", "distance_km": 428000},
  "diameter_km": 1169,
  "mass_earth": 3.7e-07,
  "mass_kg": 1.17e21,
  "orbital_period_days": 4.144,
  "mean_temp_c": -198,
  "composition": "The darkest of Uranus's big moons: charcoal-gray ice rock with one bright crater.",
  "game_notes": "Charcoal-dark with a single bright crater (Wunda) like a flashlight beam. Deep-space outpost with a view of Uranus's tilted rings. Quiet, eerie, atmospheric landing."
}
```

Wow facts:
- Umbriel is the darkest large moon in the solar system — coal-colored.
- One bright crater makes Umbriel look like it's winking at us.
- Umbriel was discovered in 1851 and stayed a mystery until spacecraft visited in 1986.

Did you know? Umbriel is about one-ninth the size of Earth.

---

## Comet Halley (1P/Halley)

```json
{
  "id": "comet-halley",
  "name": "Halley's Comet",
  "type": "comet",
  "diameter_km": 11,
  "diameter_note": "nucleus is roughly 15 × 8 km — a lumpy potato",
  "mass_earth": 3.7e-15,
  "mass_kg": 2.2e14,
  "orbital_period_days": 27510,
  "orbital_period_years": 75.3,
  "mean_temp_c": -70,
  "composition": "Dirty snowball of ice, dust and rocky gunk; grows a glowing tail near the Sun.",
  "orbit": {"semi_major_axis_au": 17.8, "eccentricity": 0.967, "inclination_deg": 162.3, "orbital_period_days": 27510, "perihelion_au": 0.586, "aphelion_au": 35.1, "retrograde": true},
  "game_notes": "The famous visitor — returns every ~75 years (next perihelion 2061). Elliptical orbit tipped 162°, so it loops backward past the planets. Tail always points AWAY from the Sun; render a blue ion tail and a curved dust tail that brightens near perihelion."
}
```

Wow facts:
- Halley's Comet visits Earth's skies about once every 75 years.
- Halley's tail always points away from the Sun — even on the way out.
- People have painted Halley in caves; it's been watched for 2,000 years.

Did you know? Halley's nucleus is darker than coal — it reflects only 4% of light.

---

## Comet 67P (Churyumov–Gerasimenko)

```json
{
  "id": "comet-67p",
  "name": "67P Churyumov–Gerasimenko",
  "type": "comet",
  "diameter_km": 4.1,
  "diameter_note": "two lobes joined — total length about 4.1 km, duck-shaped",
  "mass_earth": 1.7e-15,
  "mass_kg": 1.0e13,
  "orbital_period_days": 2357,
  "orbital_period_years": 6.45,
  "mean_temp_c": -70,
  "composition": "Dark dusty ice-rock in two joined lobes — shaped like a rubber duck.",
  "orbit": {"semi_major_axis_au": 3.46, "eccentricity": 0.641, "inclination_deg": 13.6, "orbital_period_days": 2357, "perihelion_au": 1.24, "aphelion_au": 5.68},
  "game_notes": "The duck comet! A probe (Rosetta) orbited and landed here in 2014. Two-lobed body makes a memorable landing site: 'land on the head' or 'land on the body'. Cliffs, boulders and pits everywhere."
}
```

Wow facts:
- Comet 67P is shaped like a giant rubber duck floating in space.
- A spacecraft named Rosetta flew alongside 67P for two years and landed on it.
- 67P is dark, dusty, and pitted — like a piece of space toast.

Did you know? A day on 67P is only 12.4 hours long.

---

## Comet Hale–Bopp (C/1995 O1)

```json
{
  "id": "comet-hale-bopp",
  "name": "Hale–Bopp",
  "type": "comet",
  "diameter_km": 40,
  "diameter_note": "nucleus estimated 30–60 km across",
  "mass_earth": 3e-13,
  "mass_kg": 2e18,
  "orbital_period_days": 925000,
  "orbital_period_years": 2533,
  "mean_temp_c": -100,
  "composition": "Huge icy nucleus with spectacular twin tails — gas and dust streaming away from the Sun.",
  "orbit": {"semi_major_axis_au": 186, "eccentricity": 0.995, "inclination_deg": 89.4, "orbital_period_days": 925000, "perihelion_au": 0.914, "aphelion_au": 370.7},
  "game_notes": "The great comet of 1997 — visible to the naked eye for a record 18 months. Extreme oval orbit reaching ~370 AU out. Spawn it far away and let players wait (or fast-forward) for its once-in-2,500-years close pass."
}
```

Wow facts:
- Hale–Bopp was visible to the naked eye for 18 months straight.
- Hale–Bopp comes from the far Oort Cloud, a billion comets strong.
- Hale–Bopp has two tails: straight blue gas and a curved golden dust fan.

Did you know? Hale–Bopp swings out nearly 4× farther than Pluto's orbit.

---

## Data provenance

- Planet & moon physical/orbital data: NASA NSSDCA Planetary Fact Sheets, JPL Solar System Dynamics.
- Moon counts (late 2026): Jupiter 115 (IAU-recognized, per NASA), Saturn 274 confirmed (128 announced March 2025), Uranus 28, Neptune 16, Mars 2, Pluto 5.
- Comet elements: JPL Small-Body Database (1P/Halley, 67P/CG, C/1995 O1).
- Temperatures are means unless `temp_range_c` says otherwise; cloud-top values for gas/ice giants.
- `mass_earth` values rounded to 3 significant figures.