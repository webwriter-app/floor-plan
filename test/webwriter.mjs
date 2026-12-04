import assert from "node:assert/strict";
import { once } from "node:events";
import { readFile, readdir } from "node:fs/promises";
import { createServer } from "node:http";
import { resolve, extname, sep } from "node:path";
import { chromium } from "playwright-core";

// Run after npm run build. WEBWRITER_DIST points to an existing editor build.
const editorDist = process.env.WEBWRITER_DIST;
assert(editorDist, "Set WEBWRITER_DIST to a built WebWriter dist directory.");
const root = resolve(editorDist);
const contentTypes = {
  ".html": "text/html", ".js": "text/javascript", ".css": "text/css",
  ".svg": "image/svg+xml", ".json": "application/json", ".woff2": "font/woff2",
};
const server = createServer(async (request, response) => {
  try {
    const url = new URL(request.url, "http://127.0.0.1");
    const pathname = decodeURIComponent(url.pathname);
    const path = resolve(root, "." + pathname, ...(pathname.endsWith("/") ? ["index.html"] : []));
    if (!path.startsWith(root + sep)) throw Error("Outside the editor distribution");
    const content = await readFile(path);
    response.writeHead(200, {
      "Content-Type": contentTypes[extname(path)] ?? "application/octet-stream",
      "Access-Control-Allow-Origin": "*",
    });
    response.end(content);
  } catch {
    response.writeHead(404);
    response.end();
  }
});

async function chunkPaths(relative = "") {
  const directory = new URL(`../dist/chunks/${relative ? `${relative}/` : ""}`, import.meta.url);
  const entries = (await readdir(directory, {withFileTypes: true})).sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0);
  const paths = [];
  for (const entry of entries) {
    const child = relative ? `${relative}/${entry.name}` : entry.name;
    if (entry.isDirectory()) paths.push(...await chunkPaths(child));
    else if (entry.isFile() && entry.name.endsWith(".js")) paths.push(`dist/chunks/${child}`);
  }
  return paths;
}

const packagePaths = [
  "package.json", "custom-elements.json", "dist/webwriter-floor-plan.js",
  ...((await readdir(new URL("../snippets/", import.meta.url))).filter(path => path.endsWith(".html")).map(path => `snippets/${path}`)),
  "assets/icon.svg",
  ...await chunkPaths(),
];
const files = await Promise.all(packagePaths.map(async (path) => [
  path, await readFile(new URL("../" + path, import.meta.url), "utf8"),
]));
server.listen(0, "127.0.0.1");
await once(server, "listening");
const {port} = server.address();
const origin = "http://127.0.0.1:" + port;
const frameOrigin = "http://localhost:" + port;
let browser;
try {
  browser = await chromium.launch({
    channel: 'chrome',
    executablePath: process.env.CHROME || process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || undefined,
  });
  const context = await browser.newContext({locale: "en-US", viewport: {width: 1280, height: 900}});
  const failedRequests = [];
  await context.route(/^https?:/, (route) => {
    const {origin: target} = new URL(route.request().url());
    return target === origin || target === frameOrigin ? route.continue() : route.abort();
  });
  await context.routeWebSocket(/^ws?s?:/, (socket) => socket.close());
  await context.addInitScript(() => {
    if (location.hostname === "127.0.0.1" && location.pathname === "/editor/") {
      localStorage.setItem("webwriter_app_settings_v1", JSON.stringify({language: "en", showGuidedTour: false}));
    }
  });
  const page = await context.newPage();
  page.on("requestfailed", request => failedRequests.push({url:request.url(), error:request.failure()?.errorText}));
  page.setDefaultTimeout(20000);
  await page.goto(origin + "/editor/?lang=en", {waitUntil: "domcontentloaded"});
  const host = page.locator("dom-editor");
  await host.waitFor();
  await page.waitForFunction(() => {
    const host = document.querySelector("dom-editor");
    return host?.editorWindow && !host.documentFramePending;
  });
  await page.evaluate(async (files) => {
    const storage = await navigator.storage.getDirectory();
    const directory = await storage.getDirectoryHandle("floor-plan", {create: true});
    for (const [path, content] of files) {
      const names = path.split("/");
      const file = names.pop();
      let folder = directory;
      for (const name of names) folder = await folder.getDirectoryHandle(name, {create: true});
      const handle = await folder.getFileHandle(file, {create: true});
      const stream = await handle.createWritable();
      await stream.write(content);
      await stream.close();
    }
    window.showDirectoryPicker = async () => directory;
  }, files);
  await host.evaluate((editor) => editor.addLocalPackage());
  const loaded = await host.evaluate((editor) => ({
    error: editor.localPackageError,
    installed: editor.installedPackages.find((pkg) => pkg.name === "@webwriter/floor-plan")?.name,
  }));
  assert.deepEqual(loaded, {error: "", installed: "@webwriter/floor-plan"});
  console.log("The editor installed the floor-plan package.");
  await host.evaluate(async (editor) => {
    const pkg = editor.installedPackages.find((entry) => entry.name === "@webwriter/floor-plan");
    const snippet = pkg?.members.find((entry) => entry.kind === "snippet" && entry.insertable && entry.label === "Furnished studio");
    if (!snippet) throw Error("The starter snippet did not appear in WebWriter's insertion catalog.");
    await editor.insertPackageMember(snippet);
    if (editor.packageError) throw Error(editor.packageError);
  });
  console.log("The editor inserted the furnished studio snippet.");
  const editorFrame = page.frameLocator("iframe.editor-frame");
  const widget = editorFrame.locator("webwriter-floor-plan").first();
  const emptyWidget = editorFrame.locator("webwriter-floor-plan").nth(1);
  const captureSelected = () => widget.evaluate((element) => element.selectionStates.has("ww-element-capture-selected"));
  const waitForCapture = (expected) => widget.evaluate(async (element, wanted) => {
    const deadline = performance.now() + 3000;
    await new Promise((resolve) => {
      const check = () => element.selectionStates.has("ww-element-capture-selected") === wanted || performance.now() >= deadline
        ? resolve() : requestAnimationFrame(check);
      check();
    });
  }, expected);
  const waitForWidgetCapture = (target, expected) => target.evaluate(async (element, wanted) => {
    const deadline = performance.now() + 3000;
    await new Promise(resolve => {
      const check = () => element.selectionStates.has("ww-element-capture-selected") === wanted || performance.now() >= deadline
        ? resolve() : requestAnimationFrame(check);
      check();
    });
  }, expected);
  const source = widget.locator('script[type="text/x-archlang"]');
  const drawing = widget.locator(".floor-drawing > svg");
  await drawing.scrollIntoViewIfNeeded();
  assert.equal(await captureSelected(), false);
  const beforePan = await source.textContent();
  const fitted = await drawing.getAttribute("viewBox");
  const board = await drawing.boundingBox();
  await page.mouse.move(board.x + 8, board.y + 14);
  await page.mouse.down();
  assert.equal(await captureSelected(), false);
  await page.mouse.move(board.x + 60, board.y + 45, {steps: 4});
  await waitForCapture(true);
  assert.equal(await captureSelected(), true);
  await page.mouse.up();
  assert.notEqual(await drawing.getAttribute("viewBox"), fitted);
  assert.equal(await source.textContent(), beforePan);
  assert.equal(await captureSelected(), true);
  assert.equal(await widget.evaluate((element) => element.shadowRoot.activeElement === element.controls.container), true);
  await widget.getByRole("button", {name: "Fit drawing"}).click();
  assert.equal(await drawing.getAttribute("viewBox"), fitted);
  console.log("A mouse pan drag kept capture selected through the drag; Fit restored the drawing.");
  const label = widget.locator('svg text[data-arch-id="room_3"]').filter({hasText: /^Bath$/});
  await label.click();
  const field = widget.getByRole("textbox", {name: "Name", exact: true});
  await field.fill("Guest bath");
  await field.press("Enter");
  const renamed = widget.getByRole("button", {name:"Edit Guest bath", exact:true});
  await renamed.waitFor();
  assert.match(await source.textContent(), /"Guest bath"/);
  const modifier = await page.evaluate(() => /Mac/i.test(navigator.platform) ? "Meta" : "Control");
  await field.press(modifier + "+z");
  await label.waitFor();
  assert.match(await source.textContent(), /"Bath"/);
  await field.press(modifier + "+Shift+z");
  await renamed.waitFor();
  assert.match(await source.textContent(), /"Guest bath"/);
  for (const [command, restored] of [["historyUndo", label], ["historyRedo", renamed]]) {
    const handled = await field.evaluate((el, inputType) => !el.dispatchEvent(new InputEvent("beforeinput", {
      inputType, bubbles: true, composed: true, cancelable: true,
    })), command);
    assert.equal(handled,true);
    await restored.waitFor();
  }
  console.log("The document handled keyboard and native-menu undo/redo from the focused room field.");
  await widget.getByRole("button",{name:"Close precise editing"}).click();
  const title = widget.getByRole("textbox",{name:"Plan title"});
  await title.fill("West wing"); await title.press("Enter");
  assert.match(await source.textContent(), /plan "West wing"/);
  await title.press(modifier + "+z");
  assert.equal(await title.inputValue(),"");
  await title.press(modifier + "+Shift+z");
  assert.equal(await title.inputValue(),"West wing");
  console.log("The header title follows document undo and redo.");

  assert.equal(await host.evaluate((editor) => editor.showPreview()), true);
  const preview = page.frameLocator("iframe.preview-frame").locator("webwriter-floor-plan");
  await preview.locator("svg text").filter({hasText: /^Guest bath$/}).waitFor();
  assert.equal(await preview.getByRole("heading",{name:"West wing",exact:true}).isVisible(),true);
  assert.equal(await preview.evaluate((element) => element.isContentEditable), false);
  assert.equal(await preview.getByRole("group", {name: "Drawing tools"}).count(), 0);
  assert.equal(await host.evaluate((editor) => editor.exitPreview()), true);
  assert.equal(await widget.evaluate((element) => element.isContentEditable), true);
  console.log("The editor toggled between editable and reader views, which both displayed the saved room name.");

  const savedBefore3d = await source.textContent();
  const viewMode = widget.getByRole("group", {name: "View mode"});
  await widget.evaluate(async element => {
    const deadline = performance.now() + 5000;
    while ((!element.views || element.views.mode !== "2d") && performance.now() < deadline) {
      await new Promise(resolve => requestAnimationFrame(resolve));
    }
    if (!element.views || element.views.mode !== "2d" || !element.allow3D) throw Error("The 3D switcher was not ready in 2D edit mode.");
  });
  await viewMode.getByRole("button", {name: "3D", exact: true}).click();
  await widget.evaluate(async element => {
    const deadline = performance.now() + 5000;
    while (element.views.mode !== "3d" && performance.now() < deadline) await new Promise(resolve => requestAnimationFrame(resolve));
    if (element.views.mode !== "3d") throw Error("The editor did not commit the 3D mode change.");
  });
  const threeDimensional = widget.locator(".floor-3d[data-ready]");
  try { await threeDimensional.waitFor({timeout:45000}); }
  catch (error) {
    const state = await widget.evaluate(element => ({message:element.views.message.textContent, mode:element.views.mode,
      hasStage:element.views.stage.isConnected, dataReady:element.views.stage.hasAttribute("data-ready")}));
    throw Error(`3D rendering did not become ready: ${JSON.stringify({state,failedRequests})}; ${error.message}`);
  }
  await widget.locator('canvas[aria-label="3D floor plan"]').waitFor({state: "visible"});
  assert.equal(await widget.locator(".floor-board").isVisible(), false);
  assert.equal(await widget.getByRole("group", {name: "Drawing tools"}).isVisible(), false);
  assert.equal(await title.isVisible(), false);
  assert.equal(await source.textContent(), savedBefore3d);
  await viewMode.getByRole("button", {name: "2D", exact: true}).click();
  assert.equal(await widget.locator(".floor-3d").isVisible(), false);
  assert.equal(await widget.locator(".floor-board").isVisible(), true);
  assert.equal(await widget.getByRole("group", {name: "Drawing tools"}).isVisible(), true);
  assert.equal(await title.isVisible(), true);
  assert.equal(await source.textContent(), savedBefore3d);
  console.log("WebWriter switched between live 3D and editable 2D without changing the saved plan block.");

  await widget.getByRole("button", {name: "Enter fullscreen"}).click();
  const fullscreenState = await widget.evaluate((element) => {
    const shell = element.shadowRoot.querySelector(".floor-shell");
    const button = shell.querySelector(".floor-fullscreen");
    const bounds = button.getBoundingClientRect();
    return {
      kind: element.matches(":fullscreen") ? "native" : shell.hasAttribute("data-expanded") ? "frame fallback" : "none",
      documentFullscreenElement: element.ownerDocument.fullscreenElement === element ? "webwriter-floor-plan" : element.ownerDocument.fullscreenElement?.localName ?? null,
      expanded: shell.hasAttribute("data-expanded"),
      buttonBounds: {x: bounds.x, y: bounds.y, width: bounds.width, height: bounds.height},
    };
  });
  assert.notEqual(fullscreenState.kind, "none", "Fullscreen should enter using native fullscreen or its frame fallback.");
  await page.screenshot({path: "/private/tmp/ww-floor-host-fullscreen.png"});
  const exitBox = await widget.getByRole("button", {name: "Exit fullscreen"}).boundingBox();
  const outerHit = await host.evaluate((editor, point) => {
    const root = editor.shadowRoot;
    let node = root?.elementFromPoint(point.x, point.y) ?? null;
    const path = [];
    while (node) {
      path.push(node.localName);
      const nested = node.shadowRoot?.elementFromPoint(point.x, point.y);
      if (!nested || nested === node) break;
      node = nested;
    }
    return {
      path,
      fullscreenElement: root?.fullscreenElement?.localName ?? null,
      frameBounds: (() => {
        const rect = root?.querySelector("iframe.editor-frame")?.getBoundingClientRect();
        return rect ? {x:rect.x,y:rect.y,width:rect.width,height:rect.height} : null;
      })(),
    };
  }, {x:exitBox.x + exitBox.width / 2,y:exitBox.y + exitBox.height / 2});
  console.log("Fullscreen exit hit test", outerHit);
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  await page.mouse.click(exitBox.x + exitBox.width / 2, exitBox.y + exitBox.height / 2);
  await widget.getByRole("button", {name: "Enter fullscreen"}).waitFor();
  assert.equal(await widget.evaluate((element) => {
    const shell = element.shadowRoot.querySelector(".floor-shell");
    return !shell.matches(":fullscreen") && !shell.hasAttribute("data-expanded");
  }), true);
  console.log(`WebWriter entered and exited fullscreen: ${JSON.stringify(fullscreenState)}.`);

  // Open the actual WebWriter toolbox settings and edit the element through its
  // labelled controls, then verify the values live on authored attributes.
  const outerToolbox = page.locator("dom-editor-toolbox");
  await outerToolbox.evaluate(toolbox => toolbox.selectTool("Edit", true));
  await widget.evaluate(element => {
    const editor = element.ownerDocument.defaultView.editor;
    editor.features.selection.selectElement(element);
    editor.postSelectionChange?.();
  });
  const allowRoom = outerToolbox.getByRole("checkbox", {name: "Allow adding rooms", exact: true});
  const allowFurniture = outerToolbox.getByRole("checkbox", {name: "Allow adding furniture", exact: true});
  const allow3d = outerToolbox.getByRole("checkbox", {name: "Allow 3D view", exact: true});
  const showIssues = outerToolbox.getByRole("checkbox", {name: "Show issues", exact: true});
  const showGrid = outerToolbox.getByRole("checkbox", {name: "Show grid", exact: true});
  const gridScale = outerToolbox.getByRole("spinbutton", {name: "Grid square size", exact: true});
  for (const control of [allowRoom, allowFurniture, allow3d, showIssues, showGrid]) assert.equal(await control.isChecked(), true);
  await allowRoom.uncheck(); await allowFurniture.uncheck(); await allow3d.uncheck();
  await showIssues.uncheck();
  await gridScale.fill("0.5"); await gridScale.press("Enter");
  const settings = () => widget.evaluate(element => ({
    attrs: ["no-add-room", "no-add-furniture", "no-3d", "no-issues", "no-grid", "grid-scale"].map(name => element.getAttribute(name)),
    getters: [element.allowAddRoom, element.allowAddFurniture, element.allow3D, element.showIssues, element.showGrid, element.gridScale],
  }));
  assert.deepEqual(await settings(), {
    attrs: ["", "", "", "", null, "0.5"], getters: [false, false, false, false, true, 0.5],
  });
  assert.equal(await widget.locator(".floor-grid-key").isVisible(), true);
  await widget.getByText("1 square = 0.5 m × 0.5 m", {exact:true}).waitFor();
  assert.equal(await widget.getByRole("group", {name: "Drawing tools"}).isVisible(), false);
  await host.evaluate(editor => editor.execute({type:"undo"}));
  assert.equal((await settings()).getters[5], 1);
  await host.evaluate(editor => editor.execute({type:"redo"}));
  assert.equal((await settings()).getters[5], 0.5);
  assert.equal(await widget.getByText("1 square = 0.5 m × 0.5 m", {exact:true}).isVisible(), true);
  console.log("WebWriter authored settings as attributes, synced toolbar and legend state, and undid/redid grid scale.");

  const html = await host.evaluate(async (editor) => {
    const result = await editor.prepareSave("html");
    return result.source;
  });
  assert.match(html, /plan "West wing"/);
  assert.match(html, /<script type="text\/x-archlang">[^]*"Guest bath"/);
  for (const attribute of ["no-add-room", "no-add-furniture", "no-3d", "no-issues", "grid-scale=\"0.5\""]) {
    assert.ok(html.includes(attribute), `WebWriter export should preserve ${attribute}.`);
  }
  const emptySnippet = files.find(([path]) => path === "snippets/empty.html")?.[1];
  assert.ok(emptySnippet, "The empty-plan fixture must be bundled.");
  const htmlWithOutside = html.replace(/<\/body>/i, `<p>Outside canvas</p>${emptySnippet}</body>`);
  assert.notEqual(htmlWithOutside, html, "The integration document needs an outside click target.");
  assert.equal(await host.evaluate((editor, html) => editor.loadDocument(html, {name: "Floor plan smoke test"}), htmlWithOutside), true);
  await widget.locator("svg text").filter({hasText: /^Guest bath$/}).waitFor();
  assert.deepEqual(await settings(), {
    attrs: ["", "", "", "", null, "0.5"], getters: [false, false, false, false, true, 0.5],
  });
  await widget.getByText("1 square = 0.5 m × 0.5 m", {exact:true}).waitFor();
  assert.equal(await widget.getByRole("group", {name: "Drawing tools"}).isVisible(), false);
  assert.match(await source.textContent(), /"Guest bath"/);
  assert.equal(await title.inputValue(),"West wing");
  assert.equal(await captureSelected(), false);
  const blank = await drawing.boundingBox();
  await page.mouse.click(blank.x + 4, blank.y + 4);
  await waitForCapture(true);
  assert.equal(await captureSelected(), true);
  const viewBeforeWheel = await drawing.getAttribute("viewBox");
  await page.mouse.move(blank.x + blank.width / 2, blank.y + blank.height / 2);
  await page.mouse.wheel(0, -120);
  assert.notEqual(await drawing.getAttribute("viewBox"), viewBeforeWheel);
  assert.equal(await captureSelected(), true);
  await page.frameLocator("iframe.editor-frame").getByText("Outside canvas", {exact: true}).click();
  await waitForCapture(false);
  assert.equal(await captureSelected(), false);
  console.log("A real click on blank canvas acquired capture; an outside click released it.");
  const captureLabel = widget.locator('svg text[data-arch-id="room_3"]').filter({hasText: /^Guest bath$/});
  await captureLabel.click();
  await waitForCapture(true);
  assert.equal(await captureSelected(), true);
  await page.frameLocator("iframe.editor-frame").getByText("Outside canvas", {exact: true}).click();
  await waitForCapture(false);
  assert.equal(await captureSelected(), false);
  console.log("WebWriter capture-selected the widget on a real canvas click and released capture after an outside click.");
  await emptyWidget.locator(".floor-drawing > svg").waitFor();
  assert.equal(await emptyWidget.evaluate(element => element.plan.rooms.length), 0);
  assert.equal(await emptyWidget.evaluate(element => element.selectionStates.has("ww-element-capture-selected")), false);
  await emptyWidget.hover();
  await emptyWidget.getByRole("button", {name: "Add room", exact: true}).click();
  assert.equal(await emptyWidget.evaluate(element => element.selectionStates.has("ww-element-capture-selected")), true);
  await page.frameLocator("iframe.editor-frame").getByText("Outside canvas", {exact: true}).click();
  await emptyWidget.evaluate(async (element) => {
    const deadline = performance.now() + 3000;
    await new Promise(resolve => {
      const check = () => !element.selectionStates.has("ww-element-capture-selected") || performance.now() >= deadline
        ? resolve() : requestAnimationFrame(check);
      check();
    });
  });
  assert.equal(await emptyWidget.evaluate(element => element.selectionStates.has("ww-element-capture-selected")), false);
  const emptyDrawing = emptyWidget.locator(".floor-drawing > svg");
  const drawingBox = await emptyDrawing.boundingBox();
  const from = {x:drawingBox.x + drawingBox.width * .3, y:drawingBox.y + drawingBox.height * .25};
  const to = {x:drawingBox.x + drawingBox.width * .65, y:drawingBox.y + drawingBox.height * .5};
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  assert.equal(await emptyWidget.evaluate(element => element.selectionStates.has("ww-element-capture-selected")), false);
  await page.mouse.move(to.x, to.y, {steps: 3});
  await waitForWidgetCapture(emptyWidget,true);
  assert.equal(await emptyWidget.evaluate(element => element.selectionStates.has("ww-element-capture-selected")), true);
  const roomCount = await emptyWidget.evaluate(element => element.plan.rooms.length);
  await page.mouse.up();
  assert.equal(await emptyWidget.evaluate(element => element.plan.rooms.length), roomCount + 1);
  assert.equal(await emptyWidget.evaluate(element => element.selectionStates.has("ww-element-capture-selected")), true);
  assert.equal(await emptyWidget.evaluate(element => element.shadowRoot.activeElement === element.controls.container), true);
  const newRoomId = await emptyWidget.evaluate(element => element.plan.rooms.at(-1).id);
  const furniture = emptyWidget.getByRole("combobox", {name: "Add furniture"});
  const furnitureOptions = await furniture.locator("option").evaluateAll(options => options.map(option => option.value).filter(Boolean));
  assert.ok(furnitureOptions.length, "The native furniture picker should offer placement choices.");
  const itemCount = await emptyWidget.evaluate(element => element.plan.items.length);
  await emptyWidget.hover();
  await furniture.selectOption(furnitureOptions[0]);
  const placement = await emptyWidget.evaluate((element, roomId) => {
    const room = element.plan.rooms.find(entry => entry.id === roomId);
    const svg = element.shadowRoot.querySelector(".floor-drawing svg");
    const point = new DOMPoint(room.x + room.w / 2, room.y + room.h / 2).matrixTransform(svg.getScreenCTM());
    return {x:point.x,y:point.y};
  }, newRoomId);
  const frameBox = await page.locator("iframe.editor-frame").boundingBox();
  placement.x += frameBox.x;
  placement.y += frameBox.y;
  await page.mouse.click(placement.x, placement.y);
  await emptyWidget.evaluate(async (element, count) => {
    const deadline = performance.now() + 3000;
    await new Promise(resolve => {
      const check = () => element.plan.items.length === count + 1 || performance.now() >= deadline
        ? resolve() : requestAnimationFrame(check);
      check();
    });
  }, itemCount);
  assert.equal(await emptyWidget.evaluate(element => element.plan.items.length), itemCount + 1);
  console.log(`The native furniture picker placed ${furnitureOptions[0]} in the new room.`);
  await emptyWidget.getByRole("button", {name: "Edit Room 1", exact: true}).click();
  await emptyWidget.getByRole("button", {name: "Close precise editing"}).click();
  await page.frameLocator("iframe.editor-frame").getByText("Outside canvas", {exact: true}).click();
  const resizeHandle = emptyWidget.locator(`[data-plan-room="${newRoomId}"][data-plan-side="right"] ellipse`).first();
  await resizeHandle.waitFor();
  const handle = await resizeHandle.boundingBox();
  await emptyWidget.evaluate(element => {
    const root = element.shadowRoot;
    const trace = [];
    element.__testFocusTrace = trace;
    for (const [target,scope] of [[element.ownerDocument,"document"],[root,"shadow"]]) {
      for (const type of ["focusin","focusout","pointerdown","pointermove","pointerup"]) {
        target.addEventListener(type, event => trace.push({scope,type,target:event.target?.localName,
          path:event.composedPath().slice(0,5).map(node => node.localName ?? node.nodeName),
          active:root.activeElement?.className?.baseVal ?? root.activeElement?.className ?? root.activeElement?.localName,
          optOut:element.shadowRoot.querySelector(".floor-drawing")?.getAttribute("data-ww-capture-selection"),
        }),true);
      }
    }
  });
  const emptySource = emptyWidget.locator('script[type="text/x-archlang"]');
  const sourceBeforeResize = await emptySource.textContent();
  await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2);
  await page.mouse.down();
  const handlePointerDown = await emptyWidget.evaluate(element => element.__testFocusTrace.find(entry => entry.type === "pointerdown"));
  assert.ok(handlePointerDown?.path.includes("ellipse"), `Resize press should hit the handle ellipse: ${JSON.stringify(handlePointerDown)}`);
  assert.equal(await emptyWidget.evaluate(element => element.selectionStates.has("ww-element-capture-selected")), false);
  await page.mouse.move(handle.x + handle.width / 2 + 24, handle.y + handle.height / 2, {steps: 3});
  await waitForWidgetCapture(emptyWidget,true);
  assert.equal(await emptyWidget.evaluate(element => element.selectionStates.has("ww-element-capture-selected")), true,
    JSON.stringify(await emptyWidget.evaluate(element => ({trace:element.__testFocusTrace,active:element.shadowRoot.activeElement?.localName,
      board:element.controls.container.matches(":focus"),optOut:element.shadowRoot.querySelector(".floor-drawing")?.getAttribute("data-ww-capture-selection")}))));
  await page.mouse.up();
  assert.notEqual(await emptySource.textContent(), sourceBeforeResize);
  assert.equal(await emptyWidget.evaluate(element => element.selectionStates.has("ww-element-capture-selected")), true);
  await emptyWidget.getByRole("button", {name: "Edit Room 1", exact: true}).click();
  const positionGroup = emptyWidget.getByRole("group", {name: "Room position", exact: true});
  const roomX = positionGroup.getByRole("spinbutton", {name: "X (m)", exact: true});
  const sourceBeforeMove = await emptySource.textContent();
  const positionBefore = await emptyWidget.evaluate((element, roomId) => {
    const {x,y} = element.plan.rooms.find(room => room.id === roomId);
    return {x,y};
  }, newRoomId);
  await roomX.fill(String(positionBefore.x / 1000 + 1));
  await positionGroup.getByRole("button", {name: "Move room", exact: true}).click();
  const sourceAfterMove = await emptySource.textContent();
  assert.notEqual(sourceAfterMove, sourceBeforeMove);
  const positionAfter = await emptyWidget.evaluate((element, roomId) => {
    const {x,y} = element.plan.rooms.find(room => room.id === roomId);
    return {x,y};
  }, newRoomId);
  assert.deepEqual(positionAfter, {x:positionBefore.x + 1000, y:positionBefore.y});
  await emptyWidget.getByRole("group", {name: "Room position", exact: true})
    .getByRole("spinbutton", {name: "X (m)", exact: true}).press(modifier + "+z");
  assert.equal(await emptySource.textContent(), sourceBeforeMove);
  await emptyWidget.getByRole("group", {name: "Room position", exact: true})
    .getByRole("spinbutton", {name: "X (m)", exact: true}).press(modifier + "+Shift+z");
  assert.equal(await emptySource.textContent(), sourceAfterMove);
  console.log("Room position moved 1 m and WebWriter undo/redo restored exact source snapshots.");
  console.log("Completed room drawing and wall-handle resizing kept their native canvas focus.");
  await page.frameLocator("iframe.editor-frame").getByText("Outside canvas", {exact:true}).click();
  const widgetCountBeforeInsert = await editorFrame.locator("webwriter-floor-plan").evaluateAll(elements => {
    window.__floorPlanWidgetsBeforeInsert = new Set(elements);
    return elements.length;
  });
  await host.evaluate(async editor => {
    const pkg = editor.installedPackages.find(entry => entry.name === "@webwriter/floor-plan");
    const blank = pkg?.members.find(entry => entry.kind === "snippet" && entry.insertable && entry.label === "Blank floor plan");
    if (!blank) throw Error("The blank floor-plan snippet did not appear in WebWriter's insertion catalog.");
    for (const label of ["Apartment", "Office", "Classroom"]) {
      if (!pkg.members.some(entry => entry.kind === "snippet" && entry.insertable && entry.label === label)) throw Error(`${label} did not appear in WebWriter's insertion catalog.`);
    }
    await editor.insertPackageMember(blank);
    if (editor.packageError) throw Error(editor.packageError);
  });
  const insertedIndex = await editorFrame.locator("webwriter-floor-plan").evaluateAll(elements => elements.findIndex(element => !window.__floorPlanWidgetsBeforeInsert.has(element)));
  assert.equal(await editorFrame.locator("webwriter-floor-plan").count(), widgetCountBeforeInsert + 1);
  assert.notEqual(insertedIndex, -1, "The blank snippet should create a new floor-plan element.");
  const insertedBlank = editorFrame.locator("webwriter-floor-plan").nth(insertedIndex);
  await insertedBlank.locator(".floor-drawing > svg").waitFor();
  assert.equal(await insertedBlank.evaluate(element => element.plan.rooms.length), 0);
  assert.equal(await insertedBlank.evaluate(element => [element.allowAddRoom, element.allowAddFurniture, element.allow3D, element.showIssues, element.showGrid, element.gridScale]
    .every((value, index) => value === [true, true, true, true, true, 1][index])), true);
  console.log("Inserting the blank floor-plan snippet in WebWriter produced an empty plan with default settings.");
  console.log("WebWriter exported the plan source in HTML and reopened it with the renamed room.");
} finally {
  await browser?.close();
  await new Promise((resolve) => server.close(resolve));
}
