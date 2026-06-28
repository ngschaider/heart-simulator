# CONTEXT.md

## Domain Glossary

### Simulator
The web application that visualizes electrical activity inside a human heart and generates corresponding ECG diagrams. Designed for educational use.

### Learner
The primary user of the simulator. May be a student, teacher, or anyone exploring cardiac electrophysiology. The learner interacts with the simulator by adjusting parameters and observing the resulting electrical propagation and ECG output.

### Parameterized Sandbox
The core interaction model: the learner adjusts parameters and immediately sees the effects on the heart's electrical activity and the resulting ECG. This is the primary design target.

### Simulation Parameters
The learner can adjust the following categories of parameters:
- **Conduction properties** — Global or regional conduction velocity, refractory period
- **Heart rate / pacing** — SA node firing rate, ectopic pacing sites
- **Pathology simulation** — Block locations (AV block, bundle branch blocks), re-entry circuit creation, regions of slowed conduction or scar tissue
- **ECG settings** — Lead placement (which ECG lead is displayed), paper speed, amplitude gain

The primary parameters (conduction velocity, heart rate, block locations, ectopic sites) produce the most dramatic and educationally valuable visual changes.

### Preset Scenarios
The simulator includes a library of pre-configured scenarios covering common cardiac rhythms and pathologies. Initial presets include: Normal Sinus Rhythm, Atrial Fibrillation, Ventricular Tachycardia, AV Block (1st/2nd/3rd degree), Left Bundle Branch Block, and WPW Syndrome. Each preset configures all simulation parameters to produce the target condition. Learners can modify any preset to explore "what if" variations. Save/load of custom configurations is deferred to a future iteration.

### Realism
A key quality attribute. The visual output — including excitation waves, propagation patterns, and ECG traces — must appear physiologically realistic to be educationally valuable. This drives the choice of simulation model and ECG generation approach.

### Excitable Media Model
The mathematical framework used to simulate electrical wave propagation in cardiac tissue. The simulator uses a tissue-level approach (e.g., Aliev-Panfilov model) that balances physiological realism with real-time browser performance. This produces realistic arrhythmias including spiral waves and re-entry patterns.

### Internationalization
The simulator launches in English. All user-facing strings are centralized in a single constants/strings file (not scattered through components) to make adding translations straightforward in a future iteration. i18n framework integration is deferred.

### Tech Stack
- **Framework:** React with TypeScript
- **3D Rendering:** Three.js via React Three Fiber (R3F)
- **Simulation Core:** GPU-based 3D volumetric simulation via WebGL 2.0 ping-pong buffer shaders
- **3D Rendering:** Three.js via React Three Fiber (R3F) — heart model + slicing plane visualization
- **2D Slice Rendering:** Cross-section extraction from 3D volume, rendered to a 2D canvas
- **ECG Display:** Canvas 2D
- **State Management:** Zustand (lightweight, TypeScript-friendly)
- **Build Tool:** Vite (fast HMR, excellent TS + React support)
- **Package Manager:** pnpm
- **Monorepo:** Single repository with clear module boundaries

### Computational Architecture
The simulation core runs on the **GPU via WebGL 2.0 shaders**. The 3D voxel grid state is stored in 3D textures (or 2D texture arrays) and updated each frame using ping-pong buffer rendering — each voxel's new state is computed from its current state and neighbor states in a fragment shader pass. A typical resolution of 128×128×128 voxels (~2M cells) runs at 60fps. The 3D volume is the single source of truth: the 3D heart view samples it directly for the slicing plane rendering, the 2D slice view extracts a cross-section at the slicing plane position, and the ECG computation integrates over the full volume. ECG computation (dot product of cardiac dipole with lead vectors) runs on the CPU as it is trivially cheap.

### ECG (Electrocardiogram)
The generated output trace representing the heart's electrical activity as measured from the body surface. Computed from the spatial dynamics of the simulation (e.g., from the gradient of transmembrane potential across the tissue).

### ECG Display Mode
The ECG uses a **static window with triggered measurement** — the learner presses a measurement button, and the ECG is recorded and displayed for a fixed time window. This mirrors real clinical workflow (e.g., Corpuls C3 defibrillator), where an ECG is captured on demand rather than continuously scrolling. The trace is then available for analysis (zoom, examine morphology).

### ECG Computation
The ECG is computed from the simulation using the **lead field method with fixed lead vectors** (Wilson's standard lead orientations). The net cardiac electrical activity is derived from the spatial gradient of transmembrane potential across the simulated tissue, projected onto each lead's fixed vector. This captures how regional changes (block locations, ectopic sites) affect specific leads, producing realistic PQRST morphology and pathological patterns.

A simplified torso mesh may be added in the future for more realistic precordial lead computation, but fixed lead vectors are sufficient for the initial implementation.

### Lead Placement Simulation
The simulator can model **incorrect lead placement** (e.g., swapped left/right arm electrodes, misplaced precordial electrodes). This is an educational feature that shows learners how lead misplacement affects the ECG trace — a common real-world clinical error.

### ECG Lead Modes
The simulator supports three lead configurations, selectable by the learner:
1. **Single Lead** — One lead displayed. Represents the scenario where only defibrillator pads are attached (limited lead access).
2. **3-Channel (Einthoven + Goldberger)** — The three limb leads (I, II, III) derived from Einthoven's triangle and Goldberger's augmented leads (aVR, aVL, aVF). Represents a basic monitoring setup.
3. **Full 12-Lead ECG** — All 12 standard leads (I, II, III, aVR, aVL, aVF, V1–V6). Represents a complete diagnostic ECG.

### 3D Heart Model
The Visible Human Male anatomical heart (`public/VH_M_Heart.glb`), used as both the 3D view geometry and the source for the simulation domain. Contains 14 named sub-meshes in three groups: four cardiac chamber structures (left ventricle, right ventricle, left atrium, right atrium), the interventricular septum, four cardiac valves (mitral, tricuspid, aortic, pulmonary), and five papillary muscles. Each chamber mesh represents the outer (epicardial) boundary of that chamber — there are no explicit endocardial surfaces.
_Avoid_: heart shell, procedural heart, heart.glb

### Volumetric Simulation
The simulation runs on a **3D volumetric grid (voxels)** pre-computed from the 3D Heart Model at build time. Each voxel carries a per-chamber label identifying its anatomical region: outside (0), LV wall (1), LV cavity (2), RV wall (3), RV cavity (4), LA wall (5), LA cavity (6), RA wall (7), RA cavity (8), or interventricular septum (9). The simulation runs only on wall and septal voxels; cavity voxels are excluded. This grid is the single source of truth for all visualizations and ECG computation. A typical resolution is 128×128×128 voxels (~2M cells), updated in real time on the GPU.

### Chamber Cavity
The blood-filled hollow interior of a cardiac chamber (left ventricle, right ventricle, left atrium, or right atrium). Cavity voxels carry a distinct per-chamber label, are not electrically active, and are excluded from the simulation. In the Slice View, cavities appear as hollow dark space surrounded by a myocardial wall ring. In the 3D Heart View, the slicing plane reveals cavity regions as the learner moves it through the heart.
_Avoid_: blood pool (use Chamber Cavity), lumen

### Slicing Plane
The learner can position and orient a **slicing plane** through the 3D heart model to examine internal electrical activity. The slice is rendered as a colored cross-section showing excitation state within the myocardial wall. The learner can translate and rotate the plane to explore any internal region.

### Heart Dissection Mode
The learner can choose to dissect the 3D heart model by removing the mesh geometry on one side of the slicing plane. Three states: **No Cut** (full heart visible), **Cut Front** (geometry on the normal-facing side removed), **Cut Back** (geometry on the opposite side removed). The slicing plane's cross-section texture serves as the visual cut face, showing the excitation state at the cut surface. Dissection mode is independent of the slicing plane's position and orientation — the learner can move the plane freely while in any dissection state.
_Avoid_: clipping mode, section mode

### Dual-View Visualization
The simulator presents two linked views of the same volumetric simulation state:
1. **3D Heart View** — The anatomical 3D heart model, rendered with the slicing plane cutting through it. The cut surface shows the excitation state inside the heart wall. The external heart surface may also show excitation coloring (semi-transparent).
2. **2D Slice View** — A flat 2D rendering of the cross-section extracted from the 3D volume at the slicing plane position. Excitation waves are shown as colored wavefronts on this 2D slice. This view makes wave physics (spiral waves, re-entry, conduction blocks) clearly visible.
Both views are driven by the same underlying 3D volumetric simulation state and update in real time.
