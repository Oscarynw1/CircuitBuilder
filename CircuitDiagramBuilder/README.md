# Circuit Diagram Builder (Power Apps PCF)

This project is a **Power Apps Component Framework (PCF)** control that gives you a circuit-diagram builder inside **Canvas Apps**, **Custom Pages**, or **Model-driven apps**.

## Included features

- Draw straight wires on an SVG canvas
- Add electrical templates:
  - Busbar
  - RMU
  - Capacitor bank
  - Transformer
- Drag and reposition symbols
- Connector points that keep wires attached when assets move
- Export / persist the whole diagram as JSON through a bound property (`DiagramJson`)
- Optional properties for canvas width, canvas height, and read-only mode

## Project structure

- `ControlManifest.Input.xml` – PCF manifest
- `index.ts` – main control logic
- `css/CircuitDiagramBuilder.css` – scoped styles
- `strings/CircuitDiagramBuilder.1033.resx` – labels / descriptions
- `generated/ManifestTypes.d.ts` – stub typings (run `npm run refreshTypes` to regenerate)

## How to build

```powershell
npm install
npm run refreshTypes
npm run build
```

To run the local PCF test harness:

```powershell
npm start
```

## How to package into a Dataverse solution

Create a solution folder beside this control and add a reference:

```powershell
mkdir CircuitBuilderSolution
cd CircuitBuilderSolution
pac solution init --publisher-name "Engineering" --publisher-prefix "eng"
pac solution add-reference --path ..\CircuitDiagramBuilder
msbuild /t:build /restore
```

This will generate a Dataverse solution ZIP under the solution's `bin\Debug` (or `bin\Release`) folder for import to Power Apps.

## Recommended Power Apps setup

1. Import the solution into your environment.
2. In a **Canvas App** or **Custom Page**, choose **Get more components** and import the code component.
3. Bind `DiagramJson` to a text column or variable if you want persistence.
4. Set optional inputs:
   - `CanvasWidth` → `1400`
   - `CanvasHeight` → `900`
   - `ReadOnly` → `false`

### Example Power Fx

Use a variable to hold the current diagram:

```powerfx
// App.OnStart
Set(varCircuitJson, Blank())
```

Bind the control's `DiagramJson` property to `varCircuitJson`, and if you want to save to Dataverse / SharePoint, patch that text value into your data source when the user clicks Save.

## Notes / extension ideas

- Current wire routing is **straight-line**. You can extend it to orthogonal routing (90° elbows) by storing intermediate points.
- You can add more templates by:
  1. Extending the `TemplateType` union in `index.ts`
  2. Adding the symbol SVG in `symbolMarkup`
  3. Adding connector coordinates in `getConnectors`
  4. Adding a toolbox button in `renderToolbox`
- If you want labels to be editable, you can add a small property panel and update `node.label`.

## JSON schema example

```json
{
  "version": 1,
  "nodes": [
    {
      "id": "node-1",
      "type": "Transformer",
      "label": "Transformer",
      "x": 250,
      "y": 150
    }
  ],
  "wires": [
    {
      "id": "wire-1",
      "from": { "kind": "connector", "nodeId": "node-1", "connectorId": "right" },
      "to": { "kind": "point", "x": 550, "y": 150 }
    }
  ]
}
```
