---
title: Contributing and releases
nav_order: 8
---

# Contributing and releases

## Layout

The repository is a [Turborepo](https://turborepo.com) with pnpm workspaces.

| Path                         | What                                                  |
| ---------------------------- | ----------------------------------------------------- |
| `apps/fuji`                  | the companion app (Expo, React Native)                |
| `packages/recipes`           | recipe model, app protocol client, firmware updates   |
| `packages/fuji-link`, `fuji-ai` | native Bluetooth and on-device assistant modules   |
| `firmware/src/main.c`        | start-up: display, buttons, camera, Bluetooth         |
| `firmware/src/ptp.c`         | USB host and the PTP session with the camera          |
| `firmware/src/fuji.c`        | Fujifilm custom-slot properties, backup and undo      |
| `firmware/src/recipes.c`     | the recipe library (built-in JSON, then NVS)          |
| `firmware/src/ui.c`          | the three-button menu on the OLED                     |
| `firmware/src/ble.c`, `link.c` | the Bluetooth service and the app protocol          |
| `firmware/src/ota.c`         | over-the-air updates                                  |
| `hardware/enclosure/`        | the 3D-printed case                                   |
| `apps/api`                   | opt-in recipe sharing API (Hono, Postgres, R2)        |
| `apps/web`                   | the public recipe gallery (Astro)                     |
| `packages/share`             | the sharing contract (zod schemas)                    |
| `docs/`                      | this site (Jekyll, GitHub Pages)                      |

`pnpm turbo run typecheck test build --filter='!@fuji/firmware'` checks the
TypeScript side; the firmware builds with `pio run` in `firmware/`.

## Commits

Commit messages follow [Conventional Commits](https://www.conventionalcommits.org):
`feat: …`, `fix: …`, `docs: …`, `chore: …`. They decide the next version.

## Releases

[release-please](https://github.com/googleapis/release-please) keeps one release pull
request open on `main` with a component for the app and one for the firmware. Each
counts only the commits that touch its own paths, so the two version independently.

The **app** (`vX.Y.Z` tags) bumps `package.json`, `apps/fuji/package.json` and
`app.json`, updates `CHANGELOG.md`, and builds the native apps.

The **firmware** (`firmware-vX.Y.Z` tags) bumps `firmware/version.txt` (which becomes the
firmware's version) and updates `firmware/CHANGELOG.md`. Releasing it:

1. tags `firmware-vX.Y.Z` and publishes the GitHub release,
2. builds the firmware and attaches `fuji-remote-ota.bin`, the USB-flash pieces,
   `firmware.json` (read by the app) and `manifest.json` (read by the browser installer),
3. redeploys this site so the installer and the app's update check
   (`/firmware/firmware.json`) serve the new release.

The sharing
site and API are not versioned: Railway deploys them from `main`.
