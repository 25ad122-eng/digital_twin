# Engine Air Intake Pipeline Digital Twin (Demo)

A self-contained browser demo of a **digital twin** for an **engine air intake pipeline**. It includes a parametric 3D pipeline model, CAD import/upload, live (simulated) telemetry, and derived flow/pressure metrics.

## What it models

- **Asset (CAD/3D):** engine air intake pipeline with straight sections, a bend, and flanges (parametric). You can also import your own CAD object.
- **Telemetry (sensors):** air mass flow (g/s), boost pressure (kPa), air temperature (°C), pressure drop (kPa), vibration (mm/s) — with warning/alarm thresholds.
- **Derived values:** flow velocity, estimated pressure drop, and in-pipe air mass (based on current readings + geometry).
- **Twin behavior:** visual flow particles and thermal tint respond to live readings; health state and event log track threshold crossings and changes.

## Files

- `index.html` – UI
- `styles.css` – styling
- `app.js` – 3D model, CAD import, simulation, twin logic
- `twin-model.json` – twin definition (parameters, sensor limits)
- `sample-engine-air-pipeline.stl` – sample CAD model (downloadable)

## Run

Serve the folder over HTTP (needed for module/JSON loading):

```powershell
cd "C:\Users\Admin.LAB-7-43\OneDrive\Documents\Default Project\engine-air-pipeline-twin"
python -m http.server 5174
```

Open http://localhost:5174

> Three.js loads from a CDN (import map), so first load needs internet access. Alternative: `npx serve -l 5174 .`

## How to use

1. **View the model:** drag to rotate, scroll to zoom, right-drag to pan. Use **Reset view** / **Wireframe**.
2. **Download sample CAD:** click **Download sample STL** to get `sample-engine-air-pipeline.stl`.
3. **Import/upload a CAD object:** click **Import CAD** or drag-and-drop a file onto the 3D view.
   - Supported: **`.glb`, `.gltf`, `.stl`, `.obj`**
   - The imported model is centered/scaled and becomes the active twin object.
4. **Tune parameters:** adjust pipe length/radius, wall thickness, bend angle/radius, flange size, and material. Changes rebuild the parametric model and update derived values. (**Use parametric** switches back to the built-in model.)
5. **Monitor telemetry:** watch gauges/health; toggle **Simulate** to pause/resume. Events appear in the log.

## CAD format note

Native CAD formats like **STEP/SLDPRT/IGES** are not browser-loadable directly. Export/convert to **GLB** (recommended) or **STL**, then import.

## Connect real data

Replace `tickSimulation()` in `app.js` with your real sensor feed (WebSocket/REST/MQTT bridge) by writing into `state.readings` keys: `airFlow`, `boostPressure`, `airTemp`, `pressureDrop`, `vibration`. Adjust limits/defaults in `twin-model.json`.