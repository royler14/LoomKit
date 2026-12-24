# LoomKit

Build an interactive 3D wiring demo from local STL files and a small JSON description. Share a single offline HTML file. The viewer runs in a WebGL browser and its controls are currently in Russian.

[Русская документация](README.ru.md) · [Minimal project](example/quickstart.json) · [Moving panel](example/panel.json) · [Twisted pair](example/pair.json)

![LoomKit demo with four wires between two terminal strips](preview.png)

## Try it in a minute

Download the repository and open **Demo.html** in a browser. Drag **example/quickstart.json** and **example/rail.stl** into the window together. Click a wire to inspect it. Use the first slider to change the design lift and the second to move the panel with the chosen wire lengths. Click **Сохранить HTML** to save an offline copy.

With Node.js 20+ you can build the same demo directly. No package installation is required for the CLI.

~~~sh
node index.js example/quickstart.json View.html
~~~

Open View.html. Each part can reuse a mesh with its own rotation, position and ports. The minimal example has two instances of rail.stl, one moving, connected by one wire.

## Describe your assembly

- Use millimetres. Export one STL per component. Use a box for an early mock-up. Closed position is the origin of motion, positive Z opens the panel.
- Put each port on its part in local coordinates. The vector dir points out of the part along the cable. To measure it, load a project with an empty wires array, expand **Координаты клеммы**, click the button and pick a face. Check that the normal points out.
- Connect named ports with from and to. Set d to the outside diameter including insulation. Set slack for extra length or length for a fixed target.
- For interchangeable contacts, specify a destination pool and the same net on all members. Assignment minimizes total straight-line distance in the closed assembly. See [panel.json](example/panel.json).
- Use lead for a straight exit, via for routing guides, loop for the direction of bowing and twist for winding around an axis. The [pair example](example/pair.json) uses opposite phases.

## Use it as a library

~~~js
const kit = require('./index.js')
const spec = require('./example/panel.json')
spec.heights = [40, 60, 90]
kit.build(spec, 'Panel.html', 'example')
~~~

For an in-memory build use kit.compile(spec, assets) with filenames mapped to Uint8Array, then kit.html(project). Use the exported HTML in a browser to change paths, compare variants, isolate components or export a BOM and wire lengths as CSV. Exported project JSON contains meshes, motion frames and edits. Keep your compact input recipe separately.

## Working with a coding assistant

> Read README.md and example/quickstart.json. Build a new recipe for my STL files, leaving the renderer untouched. Ask for port locations and outward directions if missing. First generate an unwired view so I can pick unknown points. Connect only the requested nets. Run node index.js project.json View.html and check the open and closed positions. Report any intersections, guessed dimensions and tight bends.

## Controls

| Action | Control |
|---|---|
| Orbit, pan, zoom | Left drag, right drag, wheel |
| Select | Click a part, wire or list row |
| Clear the selection | Click the background or press Escape |
| Hide or restore | H |
| Inspect alone or return | F |
| Set reference wire in edit mode | Shift + click |
| Help | ? |

## Scope and testing

This is a geometry preview. It does not simulate material stiffness or automatically route around obstacles. The intersection count covers different wires, excluding hardware and self-intersections. The default bend warning uses five outside diameters as a visual heuristic. All lengths are centreline estimates with no termination allowance.

Run **node test.js** for core checks. Use **npm run demo** to rebuild Demo.html. The optional browser check **node selection.test.cjs** requires Playwright and Chromium. For STEP conversion install Python and CadQuery separately and run **python step_to_stl.py base.step lid.step --out models**. Each STEP becomes a single mesh.

MIT · [License](LICENSE)
