---
title: Fuji Link protocol
nav_order: 7
---

# Fuji Link protocol (app ⇄ ESP32 remote)

The ESP32 remote (`firmware/`) advertises a Bluetooth LE
service. The app connects as a central and the two exchange **newline-terminated
JSON messages**, one object per line, UTF-8.

## GATT

| What           | UUID                                   | Properties             |
| -------------- | -------------------------------------- | ---------------------- |
| Service        | `f0f1e000-5c1d-4d8e-9a3b-1f2e3d4c5b6a` | primary, advertised    |
| RX (app → ESP) | `f0f1e001-5c1d-4d8e-9a3b-1f2e3d4c5b6a` | write, write w/o resp. |
| TX (ESP → app) | `f0f1e002-5c1d-4d8e-9a3b-1f2e3d4c5b6a` | notify                 |

The device advertises as `Fuji Remote`.

A message longer than one write is split into chunks of `MTU - 3` bytes. The
receiver appends chunks to a buffer and handles every complete line. The native
module (`react-native-fuji-link`) does the chunking and reassembly, so the app
only sees whole lines. The firmware accepts lines up to 16 KiB.

## Requests and replies

Every request carries an integer `id` and an `op`. The device answers with
exactly one reply that repeats the `id`:

```json
{"id":4,"op":"slots"}
{"id":4,"ok":true,"slots":[...]}
{"id":4,"ok":false,"error":"camera not connected"}
```

Long operations may send `progress` events with the same `id` before the reply.
The device also sends unsolicited events, which have an `event` field and no
`id`.

| op            | request fields                 | reply fields                                                                               |
| ------------- | ------------------------------ | ------------------------------------------------------------------------------------------ |
| `hello`       | `app` (version string)         | `fw`, `camera` (see below), `library` `{count, rev}`, `ota` (true from 0.3.0)              |
| `library.get` |                                | `recipes` (array of Recipe), `rev`                                                         |
| `library.put` | `recipes` (array of Recipe)    | `count`, `rev`; the device stores the list (max 32) and shows it in its menu               |
| `slots`       |                                | `slots`: `[{slot, recipe \| null, error?}]` for C1–C3, read from the camera                |
| `slot.write`  | `slot` (1–3), `recipe`         | `slot`, `recipe` (read back). Progress events: `{"id":n,"event":"progress","step":"film"}` |
| `slot.undo`   | `slot` (1–3)                   | `slot`, `recipe` (restored)                                                                |
| `ota.begin`   | `size` (bytes), `sha256` (hex) | `chunk`: the most raw bytes one `ota.data` may carry (8192)                                |
| `ota.data`    | `off`, `data` (base64)         | `received` (bytes so far); `off` must equal it                                             |
| `ota.end`     |                                | the remote checks the SHA-256, switches app slots and restarts ~0.5 s after replying       |
| `ota.abort`   |                                | drops the partial image                                                                    |

`camera` is `{"state": "none" | "opening" | "ready" | "error" | "wrong-mode", "model"?: string, "error"?: string}`.

Events:

```json
{"event":"camera","camera":{"state":"ready","model":"X-M5"}}
{"event":"library","rev":7}
```

`library` is sent when the list changes on the device (another app wrote it).

## Recipe

The same shape as the firmware's `data/recipes.json`:

```json
{
  "name": "Warm Chrome",
  "film": "Classic Chrome",
  "grain": "weak-small",
  "color_chrome": "strong",
  "fx_blue": "weak",
  "wb": "auto",
  "wb_shift": [2, -4],
  "dr": 400,
  "highlight": -1,
  "shadow": -1,
  "color": 2,
  "sharpness": -2,
  "nr": -4,
  "clarity": 0
}
```

| field                     | values                                                                                                                                                                                                      |
| ------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `film`                    | Provia, Velvia, Astia, Pro Neg Hi, Pro Neg Std, Monochrome, Mono+Ye, Mono+R, Mono+G, Sepia, Classic Chrome, Acros, Acros+Ye, Acros+R, Acros+G, Eterna, Classic Neg, Eterna Bleach, Nostalgic Neg, Reala Ace |
| `grain`                   | off, weak-small, strong-small, weak-large, strong-large                                                                                                                                                     |
| `color_chrome`, `fx_blue` | off, weak, strong (ignored for monochrome films)                                                                                                                                                            |
| `wb`                      | auto, auto-white, auto-ambience, daylight, shade, incandescent, fluor1, fluor2, fluor3, underwater, or Kelvin (number)                                                                                      |
| `wb_shift`                | `[red, blue]`, each −9…9                                                                                                                                                                                    |
| `dr`                      | 100, 200, 400; omitted or 0 leaves the camera's setting                                                                                                                                                     |
| `highlight`, `shadow`     | −2…4 in steps of 0.5                                                                                                                                                                                        |
| `color`, `sharpness`      | −4…4                                                                                                                                                                                                        |
| `nr`                      | −4…4                                                                                                                                                                                                        |
| `clarity`                 | −5…5                                                                                                                                                                                                        |
| `name`                    | the camera stores the first 14 printable ASCII characters                                                                                                                                                   |

Optional `shoot` object, shooting notes the remote keeps but never writes to a slot
(the X-M5's custom slots can't hold them). The firmware stores the library JSON as
sent, so they survive a push and a pull.

```json
"shoot": { "iso": { "auto": true, "min": 320, "max": 6400 }, "ev": [0.33, 1], "dr_priority": "off" }
```

- `iso`: `auto` plus optional `min` / `max`; a fixed ISO has `auto: false` and `min == max`.
  Values are the camera's steps (64…51200).
- `ev`: exposure compensation `[from, to]` in 1/3 stops (0.33, 0.67), −5…5.
- `dr_priority`: `off`, `weak`, `strong` or `auto`.

## Firmware update (0.3.0+)

The app reads `firmware.json` from the docs site (`/firmware/firmware.json`, a copy
of the [newest firmware release](https://github.com/angelo-hub/fuji-recipes/releases?q=firmware-v)'s),
downloads the image named in it from that `firmware-vX.Y.Z` release, then sends `ota.begin`, one `ota.data` per `chunk` bytes in order, waiting for each
reply, and `ota.end`. The image goes into the inactive app slot; the remote refuses
images whose project name is not `fuji-recipe-remote`, and checks the SHA-256 at
`ota.end`. The new firmware boots on trial and rolls back if it fails to start.
An error reply, `ota.abort` or a disconnect cancels the update and leaves the
running firmware alone.

Firmware 0.2.0 has a single app slot and no `ota` in `hello`; it has to be
flashed over USB once (see the firmware docs).
