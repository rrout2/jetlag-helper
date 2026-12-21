# Jet Lag Helper

Jet Lag Helper is a map companion for *Jet Lag: The Game* hide-and-seek rounds in San Francisco. The Seeker uses answers to narrow the search area, and the Hider can open shared questions and send back confirmed answers.

## Seeker

1. Open **Ask** and choose a question type.

   | Question | What it asks |
   | --- | --- |
   | **Radar** | Is the Hider inside or outside a circle centered on a point you pick? |
   | **Matching** | Does the Hider have the same nearest landmark in the selected category, or the same supervisor district? |
   | **Thermometer** | Is the Hider closer to the finish (**Hotter**) or the start (**Colder**) of your walk? |

2. Set up the question. For Thermometer, you can track the walk with your browser’s location or place the endpoints manually.
3. Enter the answer yourself, mark the question **Awaiting answer** to record it later, or use **Share question** to send a link to the Hider. When the Hider sends back an answer link, open it to review the answer before recording it.
4. Review the shaded map and remaining-area percentage. Open **Clues** to edit answers or toggle clues as you go.

The playable area covers San Francisco’s populated land, including Treasure Island and Yerba Buena Island. See the [map data sources](public/data/SOURCE.md) for boundary details.

Your active game, saved draft, preferences, and past games are stored in the current browser. In Settings, use **Start new game** to archive the current round and **Past games** to restore an earlier one.

## Hider

1. Open the Seeker’s question link. To get an answer suggestion, confirm a pin for your hiding spot. The pin stays in your browser and is kept for later questions until you change or clear it.
2. Choose an answer, select **Confirm answer**, then use **Share answer** or **Copy message** to send the answer link back to the Seeker. You can also answer manually without setting a pin.

## Interface

The Seeker uses the F paper/ink interface on top of the decluttered phone map and Ask flow: one compact dock for secondary controls and status, with one Ask/Close control that floats outside the dock and is the sole exit when safe. Collapse remains separate from Close and oldest work is preserved; Hider surfaces, shared links, saved rounds/drafts, map preferences, question rules and area calculations stay unchanged. [Field Kit](DESIGN.md) owns the interface rules, the [F migration spec](.scratch/design-f/spec.md) owns behavior, and the [verification companion](.scratch/design-f/verification.md) records commands, measurements and evidence.

Existing Streets, Light, Dark, Outdoors and Satellite map styles remain available and saved preferences are preserved. The existing basemaps remain the default pending a real-map and outdoor comparison. The rail starts at 720px; the floating Close capability depends on viewport height as documented in [Field Kit](DESIGN.md). See the [verification companion](.scratch/design-f/verification.md) for results and outstanding checks.

## Run locally

Use Node.js 24 and npm. Copy the following into `.env.local` in the repository root and replace `your_public_mapbox_token` with your Mapbox public access token.

```dotenv
VITE_MAPBOX_TOKEN=your_public_mapbox_token
```

```sh
npm ci
npm run dev
```

Open `http://localhost:5173/jetlag-helper/` or use the URL printed by Vite.

## Build and test

```sh
npx playwright-core install chromium
npm run build
node --test tests/*.test.ts
npm run preview
```

The Node test suite includes browser tests that use Chromium and the build in `dist/`. For the Tear suite, run the following command. It builds with a placeholder Mapbox token and uses a stub basemap.

```sh
npm run test:tear
```

Pushes to `main` trigger the [GitHub Pages deployment](.github/workflows/deploy-vite.yaml), which builds with the repository’s `VITE_MAPBOX_TOKEN` secret and publishes `dist/` under `/jetlag-helper/`.

Follow [Field Kit](DESIGN.md) for interface changes.
