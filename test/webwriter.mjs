import assert from "node:assert/strict";
import { once } from "node:events";
import { readFile } from "node:fs/promises";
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

const packagePaths = [
  "package.json", "custom-elements.json", "dist/webwriter-floor-plan.js",
  "snippets/empty.html", "snippets/studio.html", "assets/icon.svg",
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
  const widget = page.frameLocator("iframe.editor-frame").locator("webwriter-floor-plan");
  const source = widget.locator('script[type="text/x-archlang"]');
  const drawing = widget.locator(".floor-drawing > svg");
  await drawing.scrollIntoViewIfNeeded();
  const beforePan = await source.textContent();
  const fitted = await drawing.getAttribute("viewBox");
  const board = await drawing.boundingBox();
  await page.mouse.move(board.x + 8, board.y + 14);
  await page.mouse.down();
  await page.mouse.move(board.x + 60, board.y + 45, {steps: 4});
  await page.mouse.up();
  assert.notEqual(await drawing.getAttribute("viewBox"), fitted);
  assert.equal(await source.textContent(), beforePan);
  await widget.getByRole("button", {name: "Fit drawing"}).click();
  assert.equal(await drawing.getAttribute("viewBox"), fitted);
  console.log("Dragging the background panned inside WebWriter and left the document unchanged.");
  const label = widget.locator('svg text[data-arch-id="room_3"]').filter({hasText: /^Bath$/});
  await label.dblclick();
  const field = widget.getByRole("textbox", {name: "Room label"});
  await field.fill("Guest bath");
  await field.press("Enter");
  await widget.locator("svg text").filter({hasText: /^Guest bath$/}).waitFor();
  assert.match(await source.textContent(), /"Guest bath"/);
  console.log("WebWriter loaded the directory, inserted the starter snippet, and saved an in-place room rename in the document.");

  await host.evaluate((editor) => editor.execute({type: "undo"}));
  await label.waitFor();
  assert.match(await source.textContent(), /"Bath"/);
  await host.evaluate((editor) => editor.execute({type: "redo"}));
  await widget.locator("svg text").filter({hasText: /^Guest bath$/}).waitFor();
  assert.match(await source.textContent(), /"Guest bath"/);
  console.log("WebWriter undo and redo restored the corresponding labels in the source and drawing.");

  const precise = widget.getByText("Precise editing", {exact: true});
  await precise.click();
  const roomName = widget.getByRole("group", {name: "Room name"});
  const name = roomName.getByRole("textbox", {name: "Name"});
  await name.fill("Bathroom");
  await roomName.getByRole("button", {name: "Rename"}).click();
  assert.match(await source.textContent(), /"Bathroom"/);
  await name.fill("Guest bath");
  await name.press("Enter");
  await widget.locator("svg text").filter({hasText: /^Guest bath$/}).waitFor();
  assert.match(await source.textContent(), /"Guest bath"/);
  console.log("Precise room naming worked with both click and keyboard activation inside the editor sandbox.");

  assert.equal(await host.evaluate((editor) => editor.showPreview()), true);
  const preview = page.frameLocator("iframe.preview-frame").locator("webwriter-floor-plan");
  await preview.locator("svg text").filter({hasText: /^Guest bath$/}).waitFor();
  assert.equal(await preview.evaluate((element) => element.isContentEditable), false);
  assert.equal(await preview.getByRole("group", {name: "Drawing tools"}).count(), 0);
  assert.equal(await host.evaluate((editor) => editor.exitPreview()), true);
  assert.equal(await widget.evaluate((element) => element.isContentEditable), true);
  console.log("The editor toggled between editable and reader views, which both displayed the saved room name.");

  const html = await host.evaluate(async (editor) => {
    const result = await editor.prepareSave("html");
    return result.source;
  });
  assert.match(html, /<script type="text\/x-archlang">[^]*"Guest bath"/);
  assert.equal(await host.evaluate((editor, html) => editor.loadDocument(html, {name: "Floor plan smoke test"}), html), true);
  await widget.locator("svg text").filter({hasText: /^Guest bath$/}).waitFor();
  assert.match(await source.textContent(), /"Guest bath"/);
  console.log("WebWriter exported the plan source in HTML and reopened it with the renamed room.");
} finally {
  await browser?.close();
  await new Promise((resolve) => server.close(resolve));
}
