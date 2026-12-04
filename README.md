# @webwriter/floor-plan

Draw and furnish a measured floor plan in WebWriter. Choose **Furnished studio** to explore the tools or **Blank floor plan** to start with an empty sheet.

![The furnished studio in WebWriter editing mode](docs/editor.png)

## Draw a plan

- Choose **Room**, pick a floor finish, and drag between two corners. The room preview shows its dimensions. The two corners can be drawn in any order.
- In **Select**, drag a wall to resize its room. A shared wall resizes the touching rooms together. Double-click a room label to rename it. Enter or **Save** commits the name. Escape cancels an unfinished gesture or label.
- Choose **Door**, **Window**, or **Opening**, then click a wall. The widget finds its wall segment and fits the requested opening into the available space. Select a placed opening to change its width, position, style, or applicable hinge, swing and slide settings under **Precise editing**.
- Choose **Furniture**, pick a piece, and click to place it. Use **Select** to drag it, turn it through 90 degrees, or remove it.
- **Precise editing** provides keyboard and single-click alternatives for drawing, selecting objects and moving a wall to an exact coordinate. The fields use metres. Pointer gestures snap to a 100 mm grid.
- Drag the background or an unoccupied part of a room to pan. A click still selects or places an object. **Room** reserves dragging for drawing a rectangle. Choose **Pan** to drag even over furniture and walls, or to pan with the arrow keys. **Fit** restores the original view. Reading mode also supports dragging and zooming. These view changes leave the saved plan untouched.

ArchLang calculates dimensions from the drawing and renders the room areas, wall openings, fixtures, and scale bar. The header totals the room rectangles, measured to their wall centrelines. The outer dimension lines include the exterior walls' thickness.

## Run locally

Run these commands from the package directory with Node.js 22 or later.

```sh
npm ci
npm run build
npm run preview
```

Open [the loopback preview](http://127.0.0.1:4178). In WebWriter choose **Develop → Local packages → Load** and select this package directory. The built widget has no runtime network dependency. No ArchLang CLI, separate renderer, or remote service is required.

## Authored content

The custom element is `webwriter-floor-plan`. One direct, inert `script[type="text/x-archlang"]` contains the plan. There is no source editor. The plain element displays a furnished starter and creates its data block on the first edit. Both supplied snippets contain explicit plan data.

The widget edits rectangular rooms on one storey. A valid self-contained ArchLang drawing outside the visual editor's supported syntax opens for viewing. If a plan cannot be compiled, the widget preserves the original block and reports the problem. An externally replaced block cancels any in-progress drag or label edit. The inspector, palette, preview geometry and viewport live in the shadow DOM.

## Checks

```sh
npm test
npm run build
npm run test:browser
```

The browser tests use locally installed Google Chrome. Set `CHROME` to an alternate Chromium executable. To verify the package inside a built WebWriter editor, set `WEBWRITER_DIST` to its distribution directory and run `npm run test:webwriter`. That check uses an isolated browser context and serves the existing editor files read-only over loopback.

See the [ArchLang review and implementation plan](docs/design.md) for the upstream feature inventory, editing scope, storage contract, and verification criteria. The [ArchLang MIT notice](licenses/ArchLang.txt) accompanies the bundled renderer.
