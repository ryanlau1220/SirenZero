# SirenZero

SirenZero is a neighbourhood-based disaster preparedness rehearsal. Its scenarios, shelters and routes are simulations, not live emergency guidance.

## Local development

Use Node.js 22 or newer and npm. From the project directory:

```sh
npm ci
cp .env.example .env
npm run dev
```

Set `GEMINI_API_KEY` in `.env` to use the AI rehearsal. Open <http://localhost:3000>. Location search also requires access to OpenStreetMap services. Do not commit `.env` or API keys.

Run all checks (lint, type-check, unit tests, production build) with:

```sh
npm run check
```

## Data limitations

- Shelters are simulated placeholders. For live areas they are public buildings tagged in OpenStreetMap (schools, community centres, town halls, places of worship), never designated PPS. If none are mapped, no shelter is shown.
- Roads connect only where OpenStreetMap says they share a node. If home or a shelter is more than 60 m from a mapped road, or the roads do not connect, no route is drawn.
- Ground elevation is estimated from distance to mapped waterways, or flat when none are mapped. It is not measured terrain.

## API limits

The API routes rate-limit each client address and cap request body size. Limits are kept in memory on each server instance, so they are best-effort rather than a global quota. Location searches are cached and spaced at least 1.1 s apart per instance to respect the Nominatim usage policy. If a CDN or proxy sits in front of Cloud Run, set `TRUSTED_PROXY_HOPS` (see `.env.example`).

## Deployment

Pull requests and pushes to `main` run `.github/workflows/pipeline.yml` (lint, type-check, tests, build). Pushes to `main` also trigger Cloud Build, which runs lint, type-check and tests again, then builds the Docker image and deploys the existing Cloud Run service only if they pass. The live site is <https://sirenzero.ai.studio>. The AI Studio editor does not automatically sync changes deployed through GitHub; pull the latest repository changes into AI Studio before republishing there.
