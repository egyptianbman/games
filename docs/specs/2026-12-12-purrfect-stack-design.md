# Purrfect Stack — Cat Stacking Game (Design)

Date: 2026-12-12 · Status: approved · Maker: Anna

## Purpose
A fullscreen 3D stacking game for the Vibes family arcade. Pull adorable cats
out of a magic bag and stack them in a cozy bedroom. Stack precision decides
how high the tower grows; eventually it topples and the round ends. Playable
on iPad (touch) and desktop (mouse).

## Layout
```
games/purrfect-stack/
  index.html            # importmap → vendored three + cannon-es (no CDN)
  vendor/three/         # r160 + addons, copied from games/tunnel
  vendor/cannon-es/     # cannon-es 0.20.0 ESM
  assets/audio/         # CC0 cat sounds + CREDITS.md
  src/                  # ES modules: main, scene, cats, bag, physics,
                        # gameplay, audio, hud
  styles/main.css
```
Self-contained like Ring Runner; runs standalone at `/games/purrfect-stack/`
and inside the portal's iframe overlay. `file://` guard (ES modules need HTTP).

## Gameplay loop
1. A magic bag (purple velvet, gold stars, glowing seam, sparkles) sits on the
   bedroom rug and wriggles.
2. Press-and-hold anywhere → a cat pops out of the bag and hovers above the
   stack. Drag to position; release → the cat drops with real physics.
3. Precision scoring: landing near the stack's center of mass is a "Perfect!"
   (bonus points, combo up). Off-center drops add lean and wobble.
4. The tower falls when lean/velocity passes a threshold or a stacked cat
   touches the floor → cats tumble, round over.
5. Score = cats stacked + perfect bonuses. Best saved to localStorage.
   Game-over panel offers retry.

## Camera
Fixed three-quarter side view; rises and pulls back smoothly as the tower
grows, with slight pointer parallax.

## Art direction — "as adorable as possible"
- Fully procedural three.js cats (no downloaded models): chibi proportions —
  oversized head, huge sparkly eyes, small body, stubby legs, expressive tail.
- ~12 handcrafted breeds/palettes: orange tabby, tuxedo, calico, Siamese
  seal-point, gray, black, white odd-eyed, cream, brown mackerel tabby,
  cow-spotted, blue point, ginger — plus per-cat randomization: size
  (kitten→chonky), eye color, markings, accessories (bow, bell collar,
  tiny star hat). Every cat looks different.
- Bedroom at night: wood floor, round rug, warm bedside lamp, moonlit window,
  bed and bookshelf silhouettes, soft shadows, gentle glow on bag sparkles.

## Physics
cannon-es rigid bodies. Each cat is a compound collider approximating its
silhouette (body + head), high friction, low restitution. Settled cats sleep
(perf + stability). Topple detection: any stacked cat displaced/rotated past
threshold, or floor contact.

## Audio (CC0, vendored, no attribution required)
- SFXMint cat meows (CC0 1.0): meow-soft, meow-short, meow-kitten, meow-tiny,
  meow-asking, meow-distress, yowl-upset (collapse), meow-food.
- OpenGameArt "Cat Purr & Meow" (CC0 1.0): purr-loop for cozy ambience.
- Loudness-normalized (−18 LUFS), silence-trimmed, mono 44.1 kHz MP3.
  Sources recorded in `assets/audio/CREDITS.md`.
- WebAudio with unlock-on-first-gesture (iOS requirement); mute toggle
  persisted in localStorage.

## Controls
- Pointer events only (unified mouse + touch); `touch-action: none`;
  `viewport-fit=cover` + safe-area insets; devicePixelRatio capped at 2;
  no hover-dependent UI.
- Hold = pull cat out · drag = position · release = drop.
- Desktop conveniences: M mute, R restart.

## Portal integration
Registry entry: slug `purrfect-stack`, title "Purrfect Stack", creator
"Anna", tags `["casual","3d","cats","stacking"]`, cover
`assets/img/covers/purrfect-stack.jpg` (headless screenshot after build),
url `games/purrfect-stack/index.html`.

## Credit
Title and game-over screens show "Made by Anna ♥"; registry creator badge.