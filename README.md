# ASHLAR

An endless 3D runner. You are a courier on a broken causeway above the clouds, and the Warden, a stone gate that got up and walked, is right behind you.

Built with Three.js 0.180 and Theatre.js 0.5.1. Every texture, model and sound is generated in code, so there are no asset files.

```
npm install
npm run dev
```

`npm run build` writes a static site to `dist/`.

## Controls

| Action | Keys | Touch |
| --- | --- | --- |
| Change lane, take a corner | A / D or arrows | Swipe sideways |
| Jump | Space, W, Up | Swipe up |
| Slide (drops fast in mid-air) | S, Down | Swipe down |
| Use the held relic | E, Shift | Tap the relic slot |
| Pause | P, Esc | Pause button |
| Frame counter / depth of field / sound | F / B / M | Pause menu |
| Theatre.js Studio (development only) | T | |

One stumble brings the Warden into view. A second one while it is close ends the run. Clean running and coins push it back.

## Tuning

- `src/config.js`: speeds, late-game difficulty (`LATE_*`), jump, Warden distances, ability tables, upgrade prices, save key.
- `src/theatre/timeline.js`: every keyframe, by clip.
- `src/world/track.js`: module weights and hazard layouts.

### Editing in Studio

Press T during a run. The run freezes while Studio is open, and scrubbing a clip previews it on the live scene. All clips share one sheet, `AshlarRunner`, and each owns a slice of its timeline:

| Clip | Seconds | Object |
| --- | --- | --- |
| Fly-in | 0 to 3.2 | Intro Camera |
| Jump, land | 4 to 4.6, 5 to 5.4 | Runner Body |
| Corner bank | 6 to 6.65 | Corner Bank |
| Stumble | 7 to 7.85 | Stumble Shake, Runner Body |
| Warden lunge | 8 to 9.7 | Warden Lunge |
| Boost in, out | 11 to 11.5, 11.5 to 12.3 | Boost Warp |
| Caught | 13 to 15.4 | Catch Camera, Warden Lunge |
| Golden hour, sunset, night, golden hour | 20, 21, 22, 23 | Mood |

Lens (depth of field, bloom, vignette) has no keyframes and can be changed directly.

Studio keeps your edits in this browser only. To ship them, select the project in Studio, export it to JSON, save it as `src/theatre/state.json`, and in `src/theatre/director.js` replace the `state` import with `import state from './state.json'`.

Studio is licensed AGPL-3.0 (`@theatre/core` is Apache-2.0), so it is available in `npm run dev` but left out of `npm run build`. To include it, build with `STUDIO=1 npm run build`. It is then a separate chunk, fetched only when T is first pressed.

## Performance notes

- The scene, shadow pass included, takes about 30 draw calls. Post-processing adds 14 full-screen draws (13 with depth of field off).
- The simulation runs at a fixed 120 Hz and is interpolated for display.
- In Auto quality the render scale steps down from 100% to as low as 50% when frames run late, and back up when there is room. Depth of field switches off below 100%.
- The game's own frame code reuses preallocated objects. Three.js and Theatre.js still allocate a little internally.
- Open the game with `?debug` to get `window.ashlar` for profiling.
