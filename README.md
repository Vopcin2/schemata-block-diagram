# Schemata — Block Diagram Web Application

Schemata is a client-side block diagram web app. You can run it on your local machine, share it on a local network, or deploy it to any static host or Docker host.

## Architecture

The project splits code into two clean layers behind a shared TypeScript contract in `src/types/diagram.ts`:

- **Logic Engine (`src/engine/`)**: Geometry, obstacle-aware orthogonal routing with rounded corners, Bezier and straight routing, magnetic port snapping, smart alignment guides, transactional undo/redo state store, templates, and JSON/SVG/PNG/Mermaid export.
- **UI Studio (`src/components/`, `src/hooks/`, `src/styles/`)**: Light Studio and Dark Blueprint themes, infinite zoom/pan canvas, magnetic port interactions, wire quick-add popover, contextual inspector, minimap, and keyboard shortcuts.

## Run Locally

1. Install dependencies:
   ```bash
   npm install
   ```
2. Start the development server:
   ```bash
   npm run dev
   ```
   Open the local URL shown in the terminal (default `http://localhost:5173`).

To let other machines on your local network open the dev server:
```bash
npm run dev:host
```

## Build and Run Production Server

1. Build the static bundle:
   ```bash
   npm run build
   ```
2. Start the included Node production server (`server.mjs`):
   ```bash
   npm start
   ```
   The server listens on `0.0.0.0:8080` by default. Set `PORT` or `HOST` environment variables to change the address.

## Deploy to Other Machines

### Option 1: Docker Compose

Run this command on any machine with Docker:
```bash
docker compose up -d --build
```
The app serves on port `8080` (or set `PORT=3000 docker compose up -d`).

### Option 2: Static Web Host

1. Run `npm run build`.
2. Copy the `dist/` folder to Nginx, Caddy, Apache, Netlify, Vercel, Cloudflare Pages, GitHub Pages, or Amazon S3.

No database or backend service is needed. Diagrams save in browser `localStorage` and export to JSON, SVG, PNG, and Mermaid files.

## Tests and Checks

Run the TypeScript check and Vitest unit tests:
```bash
npm run typecheck
npm test
```
