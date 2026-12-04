<!-- webwriter:metadata:start -->
[License: MIT](LICENSE) · Version 1.0.0 · `npm install @webwriter/floor-plan`
<!-- webwriter:metadata:end -->

<!-- webwriter:manual:start -->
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

## Languages

The drawing controls, furniture picker, inspector, settings, and snippet labels support all 60 WebWriter widget locales. Set the document language or the widget’s own `lang` attribute. English (United States) is the fallback.

Language changes preserve the measured drawing and authored names. New rooms get a default name in the current language. The issue list uses localized summaries and offers the original ArchLang diagnostic text for technical detail.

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
<!-- webwriter:manual:end -->

<!-- webwriter:reference:start -->
## Usage
Each widget is a custom element with a script. From a CDN:

```html
<script type="module" src="https://cdn.jsdelivr.net/npm/@webwriter/floor-plan/dist/webwriter-floor-plan.js"></script>
<webwriter-floor-plan></webwriter-floor-plan>
```

With a bundler, run `npm install @webwriter/floor-plan` and import `@webwriter/floor-plan/widgets/webwriter-floor-plan.js`.

## `WebwriterFloorPlan` (`<webwriter-floor-plan>`)

Draw, furnish, and print a measured floor plan. One direct inert script of type
`text/x-archlang` holds the authored drawing.

| Name (Attribute Name) | Type | Description | Default |
| :-- | :-- | :-- | :-- |
| `no-add-room` | `boolean` | Disable adding rooms. Existing rooms remain editable. | - |
| `no-add-furniture` | `boolean` | Disable adding furniture. Existing items remain editable. | - |
| `no-3d` | `boolean` | Disable the 3D view. | - |
| `no-issues` | `boolean` | Hide plan diagnostics. | - |
| `no-grid` | `boolean` | Hide the drawing grid and its size key. | - |
| `grid-scale` | `number` | Side length of a grid square in metres. Defaults to 1. | - |

**Properties:**
- `selectionStates`: WebWriter maintains the widget’s element and capture selection states here.

**Events:** `ww-transactionstart`, `ww-transactionend`

**Methods:** `focus(options)`, `canAdd(action)`, `syncSettings()`, `refresh(force, keepView)`, `updateLevels()`, `showPage(reset, keepView)`, `updateControls()`, `inspect(id, anchor)`, `commit(command)`

**Editing config:** `label: Floor Plan` · `propagateEvents: keydown`

## Examples
Markup from the package's snippets: the most complete example of each widget variant, and one from each snippet. `…` marks a data URL shortened to its media type. Copy the structure and attribute encoding, then replace the content.

<details>
<summary>Blank floor plan: <code>&lt;webwriter-floor-plan&gt;</code></summary>

```html
<webwriter-floor-plan><script type="text/x-archlang">plan "Floor Plan" {
  units mm
  grid 1
  theme rendered
  dims auto overall
}
</script></webwriter-floor-plan>
```

</details>

<details>
<summary>Furnished studio: <code>&lt;webwriter-floor-plan&gt;</code></summary>

```html
<webwriter-floor-plan><script type="text/x-archlang">plan "Floor Plan" {
  units mm
  grid 1
  theme rendered
  dims auto overall
  wall id=wall_1 exterior thickness 160 { (0,0) (4800,0) }
  wall id=wall_2 exterior thickness 160 { (4800,0) (8000,0) }
  wall id=wall_3 exterior thickness 160 { (0,5300) (4800,5300) }
  wall id=wall_4 exterior thickness 160 { (4800,5300) (8000,5300) }
  wall id=wall_5 exterior thickness 160 { (0,0) (0,5300) }
  wall id=wall_6 partition thickness 100 { (4800,0) (4800,3100) }
  wall id=wall_7 partition thickness 100 { (4800,3100) (4800,5300) }
  wall id=wall_8 partition thickness 100 { (4800,3100) (8000,3100) }
  wall id=wall_9 exterior thickness 160 { (8000,0) (8000,3100) }
  wall id=wall_10 exterior thickness 160 { (8000,3100) (8000,5300) }
  room id=room_1 at (0,0) size 4800x5300 label "Living / Kitchen" floor timber
  room id=room_2 at (4800,0) size 3200x3100 label "Bedroom" floor carpeting
  room id=room_3 at (4800,3100) size 3200x2200 label "Bath" floor tile
  door id=gap_1 hinged on wall_3 at 3880 width 900 swing into room_1 # room_1.bottom
  door id=gap_2 hinged on wall_6 at 2395 width 850 swing into room_2 # room_2.left
  door id=gap_3 sliding on wall_7 at 1040 width 900 # room_3.left
  window id=gap_4 casement on wall_1 at 1950 width 2100 # room_1.top
  window id=gap_5 fixed on wall_5 at 1100 width 1300 # room_1.left
  window id=gap_6 casement on wall_9 at 1340 width 1600 # room_2.right
  window id=gap_7 tilt on wall_4 at 1820 width 800 # room_3.bottom
  furniture id=item_1 rug at (850,1120) size 2200x1600 rotate 0
  furniture id=item_2 sofa at (900,310) size 2100x900 rotate 0
  furniture id=item_3 coffee_table at (1450,1400) size 1000x500 rotate 0
  furniture id=item_4 armchair at (350,1900) size 850x850 rotate 0
  furniture id=item_5 table at (1700,3950) size 1400x800 rotate 0
  furniture id=item_6 chair at (1900,3450) size 450x450 rotate 0
  furniture id=item_7 chair at (2720,3450) size 450x450 rotate 0
  furniture id=item_8 counter at (145,4540) size 650x540 rotate 270
  furniture id=item_9 kitchen_sink at (145,3690) size 650x800 rotate 270
  furniture id=item_10 stove at (145,3000) size 650x650 rotate 270
  furniture id=item_11 bed at (6350,300) size 1500x2000 rotate 0
  furniture id=item_12 wardrobe at (4990,250) size 1250x600 rotate 0
  furniture id=item_13 shower at (6900,3270) size 900x900 rotate 0
  furniture id=item_14 basin at (7300,4510) size 560x450 rotate 90
  furniture id=item_15 wc at (6670,4500) size 400x650 rotate 180
}
</script></webwriter-floor-plan>
```

</details>

<details>
<summary>Apartment: <code>&lt;webwriter-floor-plan&gt;</code></summary>

```html
<webwriter-floor-plan><script type="text/x-archlang">plan "Family Apartment" {
  units mm
  grid 1
  theme rendered
  dims auto overall
  wall id=wall_1 exterior thickness 160 { (0,0) (5000,0) }
  wall id=wall_2 exterior thickness 160 { (5000,0) (8500,0) }
  wall id=wall_3 partition thickness 100 { (0,4000) (5000,4000) }
  wall id=wall_4 partition thickness 100 { (5000,4000) (8500,4000) }
  wall id=wall_5 exterior thickness 160 { (0,0) (0,4000) }
  wall id=wall_6 exterior thickness 160 { (0,4000) (0,5800) }
  wall id=wall_7 exterior thickness 160 { (0,5800) (0,8000) }
  wall id=wall_8 partition thickness 100 { (5000,0) (5000,4000) }
  wall id=wall_9 partition thickness 100 { (5000,5800) (5000,8000) }
  wall id=wall_10 exterior thickness 160 { (8500,0) (8500,4000) }
  wall id=wall_11 exterior thickness 160 { (8500,4000) (8500,5800) }
  wall id=wall_12 exterior thickness 160 { (8500,5800) (8500,8000) }
  wall id=wall_13 partition thickness 100 { (0,5800) (5000,5800) }
  wall id=wall_14 partition thickness 100 { (5000,5800) (8500,5800) }
  wall id=wall_15 exterior thickness 160 { (0,8000) (5000,8000) }
  wall id=wall_16 exterior thickness 160 { (5000,8000) (8500,8000) }
  room id=living at (0,0) size 5000x4000 label "Living Room" floor timber
  room id=kitchen at (5000,0) size 3500x4000 label "Kitchen" floor tile
  room id=hall at (0,4000) size 8500x1800 label "Hall" floor stone
  room id=bedroom at (0,5800) size 5000x2200 label "Bedroom" floor carpeting
  room id=bath at (5000,5800) size 3500x2200 label "Bathroom" floor tile
  door id=entry hinged on wall_6 at 900 width 900 swing in # hall.left
  door id=living_hall hinged on wall_3 at 2500 width 900 swing in # living.bottom
  door id=kitchen_hall sliding on wall_4 at 1750 width 1000 # kitchen.bottom
  door id=bed_hall hinged on wall_13 at 2500 width 900 swing in # bedroom.top
  door id=bath_hall sliding on wall_14 at 1750 width 900 # bath.top
  window id=window1 casement on wall_1 at 1800 width 1800 # living.top
  window id=window2 sliding on wall_2 at 1750 width 1500 # kitchen.top
  window id=window3 casement on wall_15 at 2500 width 1600 # bedroom.bottom
  window id=window4 tilt on wall_16 at 1700 width 800 # bath.bottom
  furniture id=sofa sofa at (400,400) size 2100x900 rotate 0
  furniture id=coffee coffee_table at (900,1650) size 1000x500 rotate 0
  furniture id=rug rug at (300,1000) size 2200x1600 rotate 0
  furniture id=table table at (6200,2100) size 1400x800 rotate 0
  furniture id=stove stove at (5200,300) size 600x650 rotate 0
  furniture id=sink kitchen_sink at (7400,300) size 850x600 rotate 0
  furniture id=counter counter at (6200,300) size 1200x600 rotate 0
  furniture id=bed bed at (300,5900) size 1500x2000 rotate 0
  furniture id=wardrobe wardrobe at (3000,5900) size 1600x600 rotate 0
  furniture id=shower shower at (7400,5900) size 900x900 rotate 0
  furniture id=chair chair at (7700,2300) size 450x450 rotate 90
}
</script></webwriter-floor-plan>
```

</details>

<details>
<summary>Office: <code>&lt;webwriter-floor-plan&gt;</code></summary>

```html
<webwriter-floor-plan><script type="text/x-archlang">plan "Studio Office" {
  units mm
  grid 1
  theme rendered
  dims auto overall
  wall id=wall_1 exterior thickness 160 { (0,0) (5600,0) }
  wall id=wall_2 exterior thickness 160 { (5600,0) (9200,0) }
  wall id=wall_3 partition thickness 100 { (0,4700) (3600,4700) }
  wall id=wall_4 partition thickness 100 { (3600,4700) (5600,4700) }
  wall id=wall_5 partition thickness 100 { (5600,4700) (9200,4700) }
  wall id=wall_6 exterior thickness 160 { (0,0) (0,4700) }
  wall id=wall_7 exterior thickness 160 { (0,4700) (0,7700) }
  wall id=wall_8 partition thickness 100 { (5600,0) (5600,4700) }
  wall id=wall_9 exterior thickness 160 { (9200,0) (9200,4700) }
  wall id=wall_10 exterior thickness 160 { (9200,4700) (9200,7700) }
  wall id=wall_11 exterior thickness 160 { (0,7700) (3600,7700) }
  wall id=wall_12 exterior thickness 160 { (3600,7700) (9200,7700) }
  wall id=wall_13 partition thickness 100 { (3600,4700) (3600,7700) }
  room id=open at (0,0) size 5600x4700 label "Open Office" floor carpeting
  room id=meeting at (5600,0) size 3600x4700 label "Meeting Room" floor timber
  room id=reception at (0,4700) size 3600x3000 label "Reception" floor stone
  room id=break at (3600,4700) size 5600x3000 label "Breakout Room" floor tile
  door id=entry double on wall_11 at 1800 width 1600 swing in # reception.bottom
  door id=open_meeting glazed_sliding on wall_8 at 2350 width 1800 # open.right
  door id=open_reception hinged on wall_3 at 2850 width 900 swing in # open.bottom
  door id=meeting_break sliding on wall_5 at 2700 width 1400 # meeting.bottom
  window id=window1 fixed on wall_1 at 2600 width 2000 # open.top
  window id=window2 tilt_turn on wall_2 at 1800 width 1000 hinge right # meeting.top
  window id=window3 casement on wall_7 at 1600 width 1400 # reception.left
  window id=window4 sliding on wall_12 at 2700 width 1800 # break.bottom
  door id=reception_break hinged on wall_13 at 1500 width 900 swing in # break.left
  furniture id=desk1 desk at (600,600) size 1200x600 rotate 0
  furniture id=desk2 desk at (2500,600) size 1200x600 rotate 0
  furniture id=desk3 desk at (600,2400) size 1200x600 rotate 0
  furniture id=desk4 desk at (2500,2400) size 1200x600 rotate 0
  furniture id=table table at (6500,1800) size 1400x800 rotate 0
}
</script></webwriter-floor-plan>
```

</details>

<details>
<summary>Classroom: <code>&lt;webwriter-floor-plan&gt;</code></summary>

```html
<webwriter-floor-plan><script type="text/x-archlang">plan "Primary Classroom" {
  units mm
  grid 1
  theme rendered
  dims auto overall
  wall id=wall_1 exterior thickness 160 { (0,0) (9000,0) }
  wall id=wall_2 exterior thickness 160 { (9000,0) (11600,0) }
  wall id=wall_3 exterior thickness 160 { (0,6800) (9000,6800) }
  wall id=wall_4 exterior thickness 160 { (9000,6800) (11600,6800) }
  wall id=wall_5 exterior thickness 160 { (0,0) (0,6800) }
  wall id=wall_6 partition thickness 100 { (9000,0) (9000,3000) }
  wall id=wall_7 partition thickness 100 { (9000,3000) (9000,6800) }
  wall id=wall_8 partition thickness 100 { (9000,3000) (11600,3000) }
  wall id=wall_9 exterior thickness 160 { (11600,0) (11600,3000) }
  wall id=wall_10 exterior thickness 160 { (11600,3000) (11600,6800) }
  room id=classroom at (0,0) size 9000x6800 label "Classroom" floor timber
  room id=storage at (9000,0) size 2600x3000 label "Teaching Store" floor concrete
  room id=quiet at (9000,3000) size 2600x3800 label "Reading Corner" floor carpeting
  door id=entry double on wall_3 at 7000 width 1600 swing in # classroom.bottom
  door id=store_door hinged on wall_6 at 1800 width 900 swing in # storage.left
  door id=reading_door sliding on wall_7 at 1800 width 1400 # quiet.left
  window id=window1 sliding on wall_1 at 2000 width 1800 # classroom.top
  window id=window2 sliding on wall_1 at 5000 width 1800 # classroom.top
  window id=window3 casement on wall_5 at 3200 width 1600 # classroom.left
  window id=window4 tilt on wall_10 at 1900 width 1300 # quiet.right
  furniture id=teacherdesk desk at (3700,500) size 1400x700 rotate 0
  furniture id=group1 table at (700,3300) size 1400x800 rotate 0
  furniture id=group2 table at (2700,3300) size 1400x800 rotate 0
  furniture id=group3 table at (5000,3300) size 1400x800 rotate 0
  furniture id=group4 table at (700,5000) size 1400x800 rotate 0
  furniture id=group5 table at (2700,5000) size 1400x800 rotate 0
  furniture id=group6 table at (5000,5000) size 1400x800 rotate 0
  furniture id=library bookshelf at (10800,1000) size 350x1800 rotate 90
  furniture id=readingrug rug at (9200,3100) size 2200x1000 rotate 0
  furniture id=armchair1 armchair at (10400,4000) size 850x850 rotate 0
  furniture id=armchair2 armchair at (10400,5600) size 850x850 rotate 0
  furniture id=store_shelf bookshelf at (10300,600) size 350x1800 rotate 90
}
</script></webwriter-floor-plan>
```

</details>

## Snippets
Examples and templates that WebWriter inserts as they are: Blank floor plan (`@webwriter/floor-plan/snippets/empty.html`), Furnished studio (`@webwriter/floor-plan/snippets/studio.html`), Apartment (`@webwriter/floor-plan/snippets/apartment.html`), Office (`@webwriter/floor-plan/snippets/office.html`), Classroom (`@webwriter/floor-plan/snippets/classroom.html`).

*Attributes configure a widget in HTML; properties, methods and events are its JavaScript API. Editing config describes how [WebWriter](https://webwriter.app) treats the widget.*
<!-- webwriter:reference:end -->

---
*Generated with @webwriter/build@1.16.0*
