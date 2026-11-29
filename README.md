# SirenZero

SirenZero is a neighbourhood-based disaster preparedness rehearsal. Its scenarios, shelters and routes are simulations, not live emergency guidance.

## Local development

Use Node.js 22 or newer and npm. From the project directory:

```sh
npm ci
cp .env.example .env
npm run dev
```

## Deployment

Pull requests and pushes to `main` run `.github/workflows/pipeline.yml` (lint, type-check, tests, build). Pushes to `main` also trigger Cloud Build, which runs lint, type-check and tests again, then builds the Docker image and deploys the existing Cloud Run service only if they pass. The live site is <https://sirenzero.ai.studio>. The AI Studio editor does not automatically sync changes deployed through GitHub; pull the latest repository changes into AI Studio before republishing there.
