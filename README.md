# @webwriter/floor-plan

Draw and furnish a measured floor plan in WebWriter. A new widget opens on an empty canvas. Click **Add room** and drag to draw the first room, or insert an **Apartment**, **Office**, **Classroom** or **Furnished studio** snippet to start from an editable example.

![The furnished studio in WebWriter editing mode](docs/editor.png)

## Draw a plan

- Type a name in the heading. An unnamed plan shows the grey *Floor plan* placeholder. Enter or leaving the field saves the name. Escape cancels. WebWriter undo and redo work from the drawing and its editing fields.
- Hover, focus or select the widget to reveal the two authoring actions. **Add room** turns the cursor into a crosshair. Pick a floor finish if desired, then drag between opposite corners to draw one room. **Add furniture** opens a two-column picker of labelled furniture icons in browsers with customizable selects. Other browsers show their native list. Choose a piece and click to place its blue preview at the cursor. Each action returns to selecting and panning after one addition. Escape cancels a pending placement.
- Click a room name to edit its name, floor finish or the coordinate of any of its four walls. You can also click the room floor to select it and drag a circular wall handle. Moving a shared wall resizes both rooms. **Delete room** or Backspace removes the selected room and its attached openings.
- Click a room floor to select it, then drag that room to move it. Dragging an unselected room pans the drawing and keeps the current selection. You can also enter coordinates under **Room position**. Furniture whose centre lies inside moves with the room. Drawing a new room and moving a selected room use the same placement rules. When walls meet, they become a shared partition. Placing a room across another room cuts the covered floor out of it. Connected floor stays one room, even around a corner or around another room. When the placement separates the remaining floor, the largest piece keeps the original name and other pieces get numbered names and the same finish. If an opening loses its wall, it is removed with that wall. Undo restores the whole move.
- Click a wall away from its handles to preview a plain opening. Click that preview again to cut the opening, click another location to move the preview, or press Escape to cancel. Choose a door or window from **Fitting** if needed. You can change or remove the fitting later without losing the opening’s width and location.
- Click a furniture piece to edit it or drag it to move it. Backspace deletes the selected piece when the drawing has focus. Focus the canvas and press Enter to access exact placement and selection with the keyboard. The fields use metres. Room corners and wall changes snap to 100 mm. New furniture is centred on the pointer to the nearest millimetre.
- Drag empty space to pan and scroll the wheel to zoom around the pointer. In the WebWriter editor, click the drawing first to give it wheel input. By default, each background grid square measures 1 m × 1 m at every zoom level. Opening a palette crops the canvas while preserving the scale. The view bar groups the north arrow, scale, zoom buttons and **Fit**. Use the arrow keys to pan when the canvas has focus.
- Switch to **3D** in the top-right corner to orbit or zoom the finished plan. This opens [ArchLang’s original 3D viewer](https://github.com/ChanMeng666/archlang/tree/9db7410/packages/archlang-3d) on demand. Switch back to **2D** to edit at the same position and zoom. The fullscreen control next to the switch expands either view.
- Printing fits the current 2D plan to the page and groups the title, measured scale and north arrow in a single row above it. The editing controls, grid and paper background are omitted. Printing from 3D uses the same measured plan.
- The bottom-left status button shows a checkmark for a clear plan. A warning triangle and count indicate issues. Open it to see the individual findings.

ArchLang calculates dimensions from the drawing. The header totals the room areas, measured to their wall centrelines. The outer dimension lines include exterior wall thickness. Changing the view or previewing an opening leaves the saved plan untouched.

## Widget options

Select the widget and open WebWriter’s **Widget** drawer. Under **Editing**, you can turn **Allow adding rooms** and **Allow adding furniture** on or off independently. Existing rooms and furniture remain editable. Under **View**, choose whether to offer the **3D view**, show **issues**, and show the **grid**. **Grid square size** sets the side length in metres. For example, 0.25 gives each square a side of 25 cm. The legend follows this value. Changing it preserves the camera, plan geometry and editing snap distance.

All five switches are on by default. WebWriter saves these choices with each widget and includes changes in document undo and redo. Printed plans always omit the grid.

## Run locally

Run these commands from the package directory with Node.js 22 or later.

```sh
npm ci
npm run build
npm run preview
```

Open [the loopback preview](http://127.0.0.1:4178). In WebWriter choose **Develop → Local packages → Load** and select this package directory. The built widget has no runtime network dependency. No ArchLang CLI, separate renderer, or remote service is required.

## Authored content

The custom element is `webwriter-floor-plan`. One direct, inert `script[type="text/x-archlang"]` contains the plan. There is no source editor. The plain element displays an empty sheet and creates its data block on the first plan edit. Each snippet contains explicit plan data. A saved drawing keeps its existing content when the package is updated.

The widget edits rooms with right-angled walls on one storey. A valid self-contained ArchLang drawing outside the visual editor's supported syntax opens for viewing. If a plan cannot be compiled, the widget preserves the original block and reports the problem. An externally replaced block cancels any in-progress drag or label edit. The inspector, palette, preview geometry and viewport live in the shadow DOM.

## Checks

```sh
npm test
npm run build
npm run test:browser
```

The browser tests use locally installed Google Chrome. Set `CHROME` to an alternate Chromium executable. To verify the package inside a built WebWriter editor, set `WEBWRITER_DIST` to its distribution directory and run `npm run test:webwriter`. That check uses an isolated browser context and serves the existing editor files read-only over loopback.

See the [ArchLang review and implementation plan](docs/design.md) for the upstream feature inventory, editing scope, storage contract, and verification criteria. The bundled renderers include the [ArchLang license](licenses/ArchLang.txt), the [3D viewer license](licenses/ArchLang-3D.txt) and its [third-party notices](licenses/ArchLang-3D-Third-Party.txt).
