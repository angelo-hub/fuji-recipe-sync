# Fuji Recipes

An ESP32 remote and its companion app for Fujifilm film-simulation recipes
([docs](https://angelo-hub.github.io/fuji-recipes/)). Edit your recipes on the
phone, sync them to the remote, and write them into the X-M5's C1–C3 custom slots.
Sharing recipes publicly is opt-in; everything else stays on your devices.

This is the whole project in one Turborepo: the app, the remote's firmware, its
enclosure, the docs site and the opt-in sharing API and gallery.

```
phone app ──Bluetooth LE──▶ ESP32 remote ──USB (PTP)──▶ X-M5
```

The camera only accepts custom-slot writes over USB, so the remote stays in the
middle: the phone talks to the remote, the remote talks to the camera.

## Layout

A Turborepo with pnpm workspaces. The app follows the OrcaSlicer mobile project's
split: the Expo app, a Nitro Module for everything system-level, and the pure logic
in its own package.

```
apps/fuji              the Expo app (expo-router, NativeWind)
  app/                 screens: home, remote finder, recipe editor, C1–C3 slot, settings
  lib/                 state and services: library store, link store, sync bookkeeping
  ui/                  shared components (Button, Card, Chip, Stepper, …)
packages/fuji-link     react-native-fuji-link: Nitro Module, Bluetooth LE central
  src/specs/           the TypeScript spec nitrogen generates both platforms from
  ios/                 Swift on CoreBluetooth
  android/             Kotlin on android.bluetooth
packages/fuji-ai       react-native-fuji-ai: Nitro Module, the on-device language model
  ios/                 Swift on Apple Foundation Models (Apple Intelligence, iOS 26+)
  android/             Kotlin on ML Kit's Prompt API (Gemini Nano via AICore)
packages/recipes       @fuji-sync/recipes: recipe model, validation, formatting, the
                       protocol client, versions and forks, and the assistant's prompt
                       and answer reading (agent.ts, rules.ts). Pure TypeScript, unit tested.
apps/api               opt-in recipe sharing API (Hono, Postgres, R2), on Railway
apps/web               the public recipe gallery (Astro), on Railway
packages/share         the sharing contract (zod schemas)
firmware/              the ESP32-S3 remote (ESP-IDF on PlatformIO); see firmware/README.md
hardware/enclosure/    the 3D-printed case
docs/                  the docs site (Jekyll, GitHub Pages) and the browser installer
docs/protocol.md       the Bluetooth protocol between the app and the firmware
```

`pnpm dev` runs the sharing API and gallery against local Postgres and RustFS
(`pnpm services:up`); see `apps/api/README.md`.

### Android parity

Every native feature is one Nitro spec (`packages/fuji-link/src/specs/FujiLink.nitro.ts`)
with a Swift and a Kotlin implementation that mirror each other: the same states, the
same MTU-sized chunking and the same line reassembly. Nothing in the app branches on
platform, except Bluetooth permissions (`apps/fuji/lib/permissions.ts`): Android asks
for its runtime permissions, iOS shows its own prompt.

| Feature                        | iOS                            | Android                                      |
| ------------------------------ | ------------------------------ | -------------------------------------------- |
| Scan for the remote by service | CoreBluetooth                  | BluetoothLeScanner with a service ScanFilter |
| Connect, MTU, subscribe        | CBPeripheral                   | BluetoothGatt (requestMtu 247, CCCD write)   |
| Write chunks with response     | `.withResponse`, one at a time | `WRITE_TYPE_DEFAULT`, one at a time          |
| Bluetooth on/off, permission   | CBManager state                | ACTION_STATE_CHANGED + runtime permissions   |
| Icons                          | SF Symbols                     | Material Icons                               |
| Haptics                        | expo-haptics                   | expo-haptics                                 |
| Recipe assistant model         | Foundation Models (iOS 26+)    | Gemini Nano, ML Kit Prompt API (API 26+)     |
| Model download                 | the system, with Apple Intell. | `download()` from the assistant screen       |

## Recipe assistant, versions and forks

Every save of a recipe (editor, assistant, restore) becomes a version in its
history (`packages/recipes/src/versions.ts`), kept on the phone only; the remote
still gets plain recipes. **Fork** copies a recipe into a new library entry that
remembers its source, named so it stays distinct in the camera's 14 characters.

The assistant runs entirely on the phone. The model never writes a recipe: it
answers with a short reply and the settings to change, as JSON; `agent.ts` snaps
those onto the camera's ranges, validates them, and retries once with what was
wrong. You see the change and choose **Apply** (a new version) or **Save as fork**.
The prompt and answer reading are shared TypeScript, so both platforms behave the
same; the native module only exposes `status`, `download`, `generate` and `cancel`.

**Studio** (home screen) writes new recipes. It sends the model the ~10 recipes
from your library and the starters that best match the request, one compact
line each (the model has a few thousand tokens), and the model answers with the
reference to start from plus what to change (`studio.ts`). Follow-ups refine the
draft; **Add to library** saves it, linked to the recipe it started from.

Without an on-device model (older iPhones, Apple Intelligence off, Android phones
without Gemini Nano) the assistant falls back to basic rules (`rules.ts`) that
understand warmer/cooler, contrast, saturation, grain, softness, exposure,
black and white and film stocks by name.

**Film knowledge** (`knowledge.ts`): what each film simulation looks like and
when it arrived, the sensor generations (Bayer, X-Trans I to V) and how recipes
move between them, and ~20 classic stocks (Kodachrome, Portra, Tri-X, Superia,
CineStill, …), each with a starting recipe. A request carries only the notes it
names, at most five short lines; a named stock is also offered to the Studio as
a reference, and the basic rules start from it.

**Tools.** The assistant has two, both shared TypeScript so iOS and Android
behave the same:

- **Adapt** (`adapt.ts`) makes a recipe written for another camera fit yours:
  a missing film simulation becomes its nearest stand-in with tone and colour
  moved toward the original (Reala Ace → Provia with more contrast, Nostalgic
  Neg → warmer Classic Neg, Eterna Bleach → Eterna with less colour), Clarity
  on a body without it becomes a sharpness step, and Color Chrome FX Blue moves
  a step between X-Trans IV and V. It is deterministic, so it works without a
  model; the recipe page offers **Adapt for my …** when needed, and asking
  "adapt this", "convert it" or "make it work on my camera" in the chat runs it.
- **Lookup** (`apps/fuji/lib/lookup.ts`) reads a short Wikipedia summary. It
  runs when the request names a film the knowledge base lacks ("Natura 1600",
  "Aerochrome"), or when the model answers `{"lookup": "<topic>"}`; at most
  once per request. Only the search term leaves the phone, and a term the model picks must be made of the user's own words plus film vocabulary (`topicAllowed`), so recipe names and the conversation never do; the chat shows the
  lookup while it runs and links the page under the reply.

## Prerequisites

- Node 22 and pnpm 12 (`.tool-versions`; `corepack enable` or mise)
- iOS: Xcode 26+, CocoaPods
- Android: Android SDK with NDK 29, JDK 17
- The remote running firmware 0.2.0 or newer (adds the Bluetooth service); 0.3.0+ for
  over-the-air updates from the app

## First run

```sh
pnpm install
pnpm specs           # nitrogen: regenerates packages/fuji-link/nitrogen/generated
pnpm typecheck
pnpm test
cd apps/fuji
pnpm expo prebuild
pnpm expo run:ios --device       # or
pnpm expo run:android --device
```

Bluetooth does not work in the iOS Simulator or the Android emulator; use real devices.

## CI builds

`.github/workflows/native.yml` builds the app only when a release is cut:
merging the release-please PR publishes the release, and the Release workflow
then runs the native builds. It can also be run by hand from the Actions tab.
PRs and other pushes get only the JS checks in `ci.yml`. Android builds on
Linux, and only iOS uses a macOS runner. Each run uploads these artifacts, kept for 30 days:

- `fuji-recipes-<version>-<run>-android`: `.aab` and `.apk` (release build,
  signed with the template's debug key, so not ready for a store)
- `fuji-recipes-<version>-<run>-ios`: an unsigned `.xcarchive`, zipped; sign
  and export it with `xcodebuild -exportArchive` once publishing is set up

The run number becomes the build number (`APP_BUILD_NUMBER`). Caches (pnpm,
Gradle, NDK, CocoaPods, ccache) are written from main only; manual runs on
other branches read them.

## Checks and hooks

```sh
pnpm lint            # oxlint
pnpm format          # oxfmt; format:check only reports
pnpm typecheck
pnpm test            # vitest: packages/recipes and apps/fuji/lib
pnpm hooks           # once per clone: lefthook (lint, format, conventional commits)
```

## Recipes

The library uses the firmware's `recipes.json` shape (see `docs/protocol.md`), so
Settings › Import / Export moves a list between the app, the remote and a text editor.
The app starts with the remote's six sample recipes; they are placeholders, not
published recipes.

### Finding and importing recipes

- **Browse** (home › Find recipes) lists Fuji X Weekly's recipe posts through the
  public WordPress.com API, with search and sensor/film filters. Opening one reads
  its settings lines and shows what will be added.
- **Import** takes a recipe page's link or pasted settings lines
  (`Film Simulation: Classic Chrome`, `Grain Effect: Weak, Small`, …). Fuji X Weekly
  links go through the API; other sites are fetched and their article text parsed.
  `fujirecipes://import?url=<link>` opens the same screen with the link filled in.
- Settings a custom slot can't hold (ISO, exposure compensation, Area Optimal DR)
  and values the app had to round or assume are listed as notes before you add it.
- Imported recipes keep a link back to their source page. Recipes belong to their
  authors; the app reads public pages and sends nothing about you.

Parsing lives in `packages/recipes/src/importText.ts` and `sources.ts` and is
covered by tests (`pnpm test`).

### Cameras

Settings › Camera picks the body recipes are checked against (`packages/recipes/src/cameras.ts`):
X-Trans V bodies (X-M5, X100VI, X-T50, X-E5, X-T5, X-H2, X-H2S, X-S20) and X-Trans IV bodies
(X100V, X-T4, X-S10, X-E4, X-T30 II, X-Pro3). When the remote reports a camera over USB the app
switches to it. Browse colours posts by fit, and recipe pages warn about films or settings the
camera lacks. The remote has been built against the X-M5 only.

### Photos and sharing

A recipe page can tag photos from your library (the system picker, no library permission).
Copies live in the app's documents folder. A tagged photo opens as a share card — the
picture with the recipe under it — that shares as an image. "Share recipe as text" sends the
settings lines, which the importer reads back; `fujirecipes://import?text=…` opens them.

### Remote firmware updates

Settings › Remote firmware compares the remote's version (from `hello`) with
`firmware.json` of the newest `firmware-v*` release, read from the docs site
(`/firmware/firmware.json`). **Update** downloads the
image and streams it over the same Bluetooth link (`ota.*` in
[docs/protocol.md](docs/protocol.md)); the remote checks the SHA-256, restarts into
it and the app reconnects. Remotes on 0.2.0 get a link to the one-time USB install.
The release lookup and base64 framing are in `packages/recipes/src/firmware.ts`, the
download in `apps/fuji/lib/firmware.ts`. No native code is involved, so iOS and
Android behave the same.

## Releases

[release-please](https://github.com/googleapis/release-please) reads Conventional
Commits on `main` and keeps a release PR open, with the app and the firmware as
separate components that each count only their own paths. The app bumps
`package.json`, `apps/fuji/package.json` and `apps/fuji/app.json`, updates
`CHANGELOG.md` and tags `vX.Y.Z`. The firmware bumps `firmware/version.txt`, updates
`firmware/CHANGELOG.md` and tags `firmware-vX.Y.Z`. See
[docs/contributing.md](docs/contributing.md).

## License

[MIT](LICENSE). Not affiliated with or endorsed by Fujifilm.
