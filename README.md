# House Studio

Plan a house to exact dimensions in the browser, then design its interior. The floor plan, the 3D view, the wall view, tile layouts and quantities all come from one project model, so they always agree.

House Studio runs entirely on your own computer. There is no account, no server and no API key. Projects are saved in the browser, and can be downloaded as backup files.

## What it does

- **Plan:** walls, rooms, doors, windows and cut-outs with typed or dragged sizes, in mm, cm, m, inches or feet and inches. Import an image of an existing plan and trace it to scale.
- **Floors and versions:** several floors, and named versions of a project to go back to.
- **3D and wall views:** look around the house, walk inside, or work on one wall straight on.
- **Building parts:** partitions, platforms, false ceilings, columns, beams and stairs.
- **Finishes and tiles:** paint, materials and tile layouts with cuts and quantities.
- **Furniture:** 196 items with editable sizes, a cabinet editor, your own 3D models (GLB, glTF, OBJ), and warnings when things collide or a door cannot open.

Lighting and a realistic walkthrough are next. [The roadmap](docs/ROADMAP.md) lists what is planned and the known limitations.

House Studio is a layout and design tool. It does not check structure or building rules.

## Run it

You need Node.js 22.12 or later.

```bash
npm install
npm run dev
```

Then open http://localhost:5180.

| Command | Purpose |
| --- | --- |
| `npm run check` | Types, lint, dependency boundaries, unit tests and production build |
| `npm run test:e2e` | Browser tests with Playwright (run `npx playwright install` once first) |

## How it is built

TypeScript, React, Konva for the plan and three.js for 3D. The geometry, project model and furniture are plain TypeScript packages that know nothing about the interface. Start with [the architecture](docs/ARCHITECTURE.md) and [the data model](docs/DATA_MODEL.md).
