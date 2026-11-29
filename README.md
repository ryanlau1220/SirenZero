# SirenZero

<p align="center">
  <img src="public/siren-logo.png" alt="SirenZero logo" width="120" />
</p>
<p align="center">
  <img src="https://img.shields.io/badge/Next.js-15-000000?logo=nextdotjs&amp;logoColor=white" alt="Next.js 15" />
  <img src="https://img.shields.io/badge/React-19-149ECA?logo=react&amp;logoColor=white" alt="React 19" />
  <img src="https://img.shields.io/badge/Gemini-API-8E75B2?logo=googlegemini&amp;logoColor=white" alt="Gemini API" />
  <img src="https://img.shields.io/badge/Three.js-3D-000000?logo=threedotjs&amp;logoColor=white" alt="Three.js 3D" />
  <img src="https://github.com/ryanlau1220/SirenZero/actions/workflows/pipeline.yml/badge.svg" alt="CI status" />
</p>

SirenZero turns a familiar neighbourhood into an interactive disaster preparedness rehearsal, helping households think through their choices before an emergency.

- **Deployed project:** [sirenzero.ai.studio](https://sirenzero.ai.studio/)
- **Demo video:** [Watch SirenZero in action](https://youtu.be/7mFmBZGC1ko)

> SirenZero is a preparedness and training prototype inspired by Malaysia's MySiren warning system. It is not an official alert service, a live flood forecast, or an emergency navigation tool. Flood conditions, routes and shelter availability are simulated and unverified. Follow official guidance in a real emergency.

## Table of Contents

- [Project Overview](#project-overview)
- [Installation & Setup](#installation--setup)
- [Project Structure](#project-structure)
- [System Architecture](#system-architecture)
- [Tech Stack](#tech-stack)
- [Core Features](#core-features)
- [Essential Commands](#essential-commands)
- [Data & Limitations](#data--limitations)

## Project Overview

An emergency warning can reach a phone without answering the questions a household faces next: Who needs assistance? What if a familiar road is blocked? Is an emergency kit ready? SirenZero connects those questions to an illustrative 3D environment and a decision-based flood rehearsal.

1. **Choose a neighbourhood:** search for a place using OpenStreetMap or select a curated example.
2. **Explore the environment:** inspect buildings, roads, waterways and simulated shelter placeholders; change hypothetical flood and road conditions.
3. **Rehearse as a household:** select a scenario and provide household details, then make decisions across three rounds as the simulated situation changes.
4. **Review preparedness:** read the resulting strengths, gaps and household actions, and copy the plan for later use.

The two features to evaluate are **3D neighbourhood reconstruction** and the **adaptive disaster rehearsal**. Gemini-generated scenarios may include interactive visual aids; the exact responses and components vary. If Gemini is unavailable, the application switches to labelled guided practice rather than presenting the fallback as an AI response.

## Installation & Setup

### Prerequisites

- [Node.js](https://nodejs.org/) 22 or newer and npm.
- A WebGL-capable browser for the 3D environment.
- Network access for OpenStreetMap location search and reconstruction. A Gemini API key is needed for AI-generated rehearsals; guided practice is available without one.

### Run the application

```sh
git clone https://github.com/ryanlau1220/SirenZero.git
cd SirenZero
npm ci
cp .env.example .env
```

For Gemini responses, replace the `GEMINI_API_KEY` placeholder in `.env` with a key from [Google AI Studio](https://aistudio.google.com/apikey). Keep the key server-side and do not commit it. Leave the placeholder in place to use guided practice without a Gemini key.

```sh
npm run dev
```

Open [http://localhost:3000](http://localhost:3000). Curated examples are available without a live map lookup; their layouts are illustrative rather than exact reconstructions. Live location searches depend on public geocoding and Overpass services and may fail or time out.

### Deployment

The application uses a standalone Next.js build in a Docker image. The provided [Cloud Build configuration](cloudbuild.yaml) installs dependencies, runs lint, type-checking and tests, then builds and deploys the `sirenzero` Cloud Run service in `asia-southeast1`. A configured Cloud Build trigger and suitable Google Cloud permissions, container registry and runtime configuration are needed for deployment.

[GitHub Actions](.github/workflows/pipeline.yml) validates app changes on pull requests and pushes to `main`; Markdown-only changes are skipped. The AI Studio editor does not automatically sync changes deployed through GitHub: pull the latest repository changes into AI Studio before republishing there.

## Project Structure

```text
SirenZero/
├── app/
│   ├── api/geospatial/       # Location search and OpenStreetMap reconstruction
│   ├── api/rehearsal/        # Gemini requests, streaming and guided fallback
│   ├── globals.css           # Application styles
│   └── page.tsx              # Application entry point
├── components/               # Workspace, 3D viewport, controls and rehearsal UI
│   └── genui/                # Validated interactive visual components
├── lib/
│   ├── geospatial/           # Map parsing, curated examples and routing
│   ├── genui/                # Component catalog, validation and actions
│   ├── rehearsal/            # Simulation, schemas, streaming and fallback
│   ├── server/               # Request limits and server helpers
│   └── three/                # Three.js scene construction
├── public/                   # Logo and static assets
├── .github/workflows/        # CI checks
├── cloudbuild.yaml           # Cloud Build and Cloud Run deployment
├── Dockerfile                # Production container
└── package.json              # npm scripts and dependencies
```

## System Architecture

```mermaid
flowchart LR
    OSM["OpenStreetMap<br/>Nominatim + Overpass"] --> Geo["Geospatial API<br/>search + reconstruction"]
    Geo --> App["Browser<br/>3D neighbourhood + household setup"]
    App --> Rehearsal["Rehearsal API<br/>household, location + decisions"]
    Rehearsal --> Gemini["Gemini API<br/>scenario + visual components"]
    Gemini --> Validate["Response and UI validation"]
    Rehearsal --> Fallback["Guided fallback<br/>when AI is unavailable"]
    Fallback --> Validate
    Validate -->|"streamed updates + result"| App
    App --> Simulation["Deterministic simulation<br/>flood, roads + route conditions"]
    Simulation --> App
    App --> Report["Preparedness report<br/>strengths, gaps + actions"]
```

The Next.js application and its API routes are deployed on Google Cloud Run. Gemini can propose scenario changes and UI components; the application validates responses and applies bounded scene directives. Simulation readings are calculated from application state rather than supplied as model-generated measurements. Streaming provides status, previews and completed results, not a model's private reasoning.

## Tech Stack

| Area | Technology | Purpose |
| --- | --- | --- |
| Application | Next.js, React, TypeScript, Tailwind CSS | Interface, API routes and styling |
| 3D and motion | Three.js, Motion | Neighbourhood rendering and interface animation |
| AI | Gemini API, Google Gen AI SDK, Zod | Scenario generation, streaming and structured response validation |
| Geography | OpenStreetMap, Nominatim, Overpass API | Place search and mapped buildings, roads and waterways |
| Hosting and delivery | Docker, Google Cloud Build, Cloud Run | Build and deploy the application |
| Quality | ESLint, TypeScript, Node test runner, GitHub Actions | Linting, type-checking, tests and CI |

## Core Features

- **3D neighbourhood reconstruction:** search for a place and build an interactive environment from available OpenStreetMap features, or use a curated illustration.
- **Hypothetical disaster controls:** explore simulated flood depth, road disruptions, shelter placeholders and route conditions in the 3D scene.
- **Household-aware rehearsal:** choose a flood scenario and provide household size, dependants, transport and emergency-kit details. Three decisions shape the rehearsal and debrief.
- **Generative visual aids:** validated components can include decision trees, flow diagrams, comparison cards, timelines, metrics, checklists and decision cards. Availability depends on the response.
- **Preparedness Gap Report:** review a readiness summary, strengths, identified gaps and a household checklist; copy the plan from the application.
- **Resilient response flow:** streamed progress and previews give feedback while responses are prepared. When a model cannot provide a usable response, the app can retry configured models and use clearly labelled guided practice.

## Essential Commands

Run from the repository root.

| Command | Purpose |
| --- | --- |
| `npm ci` | Install dependencies from the lockfile |
| `npm run dev` | Start the local development server |
| `npm run lint` | Run ESLint |
| `npm run typecheck` | Check TypeScript types |
| `npm test` | Run the library test suite |
| `npm run build` | Create a production build |
| `npm run start` | Start the built application |
| `npm run check` | Run lint, type-checking, tests and the production build |

## Data & Limitations

| Area | What the application provides | Important boundary |
| --- | --- | --- |
| Geography | OpenStreetMap-derived buildings, roads and waterways for searched locations | Map coverage and freshness vary; heights and terrain can be estimated. Curated locations are illustrative. |
| Flood and routes | A deterministic, interactive simulation of flood and road conditions | Flood depths, terrain estimates, disruptions and routes are hypothetical, not validated forecasts or real-time navigation. |
| Shelters | Simulated placeholders based on example or mapped public buildings | A listed building is not a verified, open, accessible or designated evacuation centre. |
| Rehearsal | Context-aware Gemini scenarios and a labelled guided fallback | AI output is variable and can be wrong; neither mode is certified emergency advice or a guarantee of safety. |
| External services | Public OpenStreetMap services and the Gemini API support the experience | Availability, rate limits, model access and network latency affect live requests. The app tries a configured list of models; it does not discover every available model automatically. |
| Information sent | Place searches and coordinates are sent to map services; rehearsal context, household details and decisions are sent to Gemini when AI is used | Avoid entering sensitive personal details. External providers process requests under their own terms. |

Built during [Road-To-DevFest: Buildathon](https://gdg.community.dev/events/details/google-gdg-george-town-presents-road-to-devfest-buildathon/).
