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

Run the checks with:

```sh
npm test
npm run lint
npm run build
```

## Deployment

Pushes to `main` trigger Cloud Build, which builds the Docker image and deploys the existing Cloud Run service. The live site is <https://sirenzero.ai.studio>. The AI Studio editor does not automatically sync changes deployed through GitHub; pull the latest repository changes into AI Studio before republishing there.
