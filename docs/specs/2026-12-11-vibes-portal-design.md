# Vibes — Family Game Portal (Design)

Date: 2026-12-11 · Status: approved

## Purpose
A beautiful, family-friendly static site showcasing games made by the family
(Baba, Amira, Anna, …). No ads, no trackers, no build step. Shipped as a
Docker image (nginx) for Kubernetes.

## Layout
```
index.html              # portal SPA (only page)
games/
  registry.json         # game metadata (source of truth)
  <slug>/               # each game copied verbatim, self-contained
assets/
  css/ portal.css
  js/  portal.js
  img/covers/<slug>.jpg # captured in-game screenshots
Dockerfile              # nginx:alpine
nginx.conf
docker-compose.yml      # local preview
.github/workflows/build.yml  # build & push to GHCR
```

## Registry schema (`games/registry.json`)
```json
{ "games": [ {
  "slug": "tunnel",
  "title": "Ring Runner",
  "creator": "Baba",
  "description": "…",
  "tags": ["arcade","3d"],
  "cover": "assets/img/covers/tunnel.jpg",
  "url": "games/tunnel/index.html"
} ] }
```

## Portal behavior
- Cosmic-dark theme: animated starfield canvas backdrop, glassmorphic cards,
  glow hover, neon accents. Responsive grid.
- Cards show cover screenshot (gradient fallback if missing), title, creator
  badge, tags, description, Play button.
- Author filter chips ("All", "Baba", "Amira", …) derived from registry.
- Play → game opens edge-to-edge in a full-viewport overlay `<iframe>`.
  Only the current game is mounted; switching unmounts the previous.
- Floating switcher pill: fades out during play, reappears on pointer move.
  Contains: game switcher, fullscreen toggle (Fullscreen API on the overlay),
  back-to-portal.
- Deep link: `/?game=<slug>` opens that game directly. Each game is also
  reachable standalone at `/games/<slug>/`.
- Family-friendly: no third-party scripts added by the portal itself; no
  analytics; games run same-origin.

## Delivery
- nginx:alpine serving the repo root statically; gzip; `try_files` fallback to
  index.html; `/healthz` endpoint; short cache for game files, long cache for
  assets.
- docker-compose for local preview on :8080.
- GitHub Actions on push to `main`: build and push `ghcr.io/<owner>/<repo>`
  with tags `latest` + short SHA.

## Cover art
Real in-game screenshots captured with a headless browser after the games are
in place; stored under `assets/img/covers/`.