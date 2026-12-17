import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import ts from "typescript";

const appDir = resolve(dirname(fileURLToPath(import.meta.url)), "..");
function loadTsModule(relativePath) {
  const code = readFileSync(resolve(appDir, relativePath), "utf8");
  const compiled = ts.transpileModule(code, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText;
  const moduleObject = { exports: {} };
  new Function("module", "exports", compiled)(moduleObject, moduleObject.exports);
  return moduleObject;
}

const canvasModule = loadTsModule("src/canvas/image-core.ts");
const pixelsModule = loadTsModule("src/canvas/image-pixels.ts");
const {
  BoundedHistory,
  DEFAULT_MAX_PIXELS,
  adjustCropRect,
  brushBounds,
  clampRect,
  estimateRgbaBytes,
  fitWithin,
  historyOptionsForBytes,
  nextLayerName,
  normalizeOpacity,
  normalizeBlendMode,
  reorderLayers,
  resizeDimensions,
  rotateDimensions,
  unionRect,
  ASSET_PRESETS,
  EXPORT_PRESETS,
  arrowHeadPoints,
  constrainShape,
  constrainSquare,
  exportExtensionForMime,
  exportPathWithScale,
  hexToRgb,
  isImagePath,
  isValidDocumentSize,
  lineEndpoints,
  measureBetween,
  normalizeColor,
  normalizeExportPath,
  regularPolygonPoints,
  rgbToHex,
  rgbToHsl,
  snapPoint,
  starPoints,
  POSTER_PRESETS,
  alignRectInCanvas,
  rotatedBounds,
  wrapTextLines,
  snapObjectPosition,
  buildImagePdf,
} = canvasModule.exports;

const {
  NEUTRAL_GRADING,
  applyFilter,
  applyGrading,
  cleanupLogoPixels,
  computeHistogram,
  cropWithPaddingPixels,
  denoisePixels,
  enhanceClarityPixels,
  floodFillPixels,
  exposureMultiplier,
  extractPalette,
  isNeutralGrading,
  lanczosResize,
  normalizeGrading,
  photoCleanupPixels,
  removeBackgroundPixels,
  trimBounds,
  trimPixels,
  unsharpPixels,
  upscalePixels,
} = pixelsModule.exports;

function pixelImage(width, height, paint) {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const [r, g, b, a] = paint(x, y);
      const offset = (y * width + x) * 4;
      data[offset] = r;
      data[offset + 1] = g;
      data[offset + 2] = b;
      data[offset + 3] = a;
    }
  }
  return { width, height, data };
}

test("crop rectangles stay inside the image and keep at least one pixel", () => {
  assert.deepEqual(clampRect({ x: -20, y: -20, width: 500, height: 500 }, 200, 100), {
    x: 0, y: 0, width: 200, height: 100,
  });
  assert.deepEqual(clampRect({ x: 190, y: 90, width: 50, height: 50 }, 200, 100), {
    x: 190, y: 90, width: 10, height: 10,
  });
  assert.deepEqual(clampRect({ x: 10, y: 10, width: 0, height: 0 }, 200, 100), {
    x: 10, y: 10, width: 1, height: 1,
  });
  assert.equal(clampRect({ x: 0, y: 0, width: 10, height: 10 }, 0, 0), null);
});

test("resize keeps aspect ratio unless explicitly disabled", () => {
  assert.deepEqual(resizeDimensions(400, 200, 200, 200), { width: 200, height: 100 });
  assert.deepEqual(resizeDimensions(400, 200, 200, 50), { width: 100, height: 50 });
  assert.deepEqual(resizeDimensions(400, 200, 300, 80, false), { width: 300, height: 80 });
  assert.deepEqual(resizeDimensions(0, 0, 10, 10), { width: 1, height: 1 });
});

test("large images are downsampled to the pixel budget", () => {
  assert.deepEqual(fitWithin(4000, 3000), { width: 4000, height: 3000 });
  assert.equal(DEFAULT_MAX_PIXELS, 24_000_000);
  const fitted = fitWithin(10_000, 10_000);
  assert.ok(fitted.width * fitted.height <= DEFAULT_MAX_PIXELS);
  assert.ok(fitted.width > 0 && fitted.height > 0);
});

test("quarter turns swap dimensions", () => {
  const size = { width: 320, height: 180 };
  assert.deepEqual(rotateDimensions(size, 90), { width: 180, height: 320 });
  assert.deepEqual(rotateDimensions(size, 180), { width: 320, height: 180 });
  assert.deepEqual(rotateDimensions(size, 270), { width: 180, height: 320 });
});

test("layers have bounded opacity, unique names and stable reordering", () => {
  const layers = [
    { id: "a", name: "Layer 1", visible: true, opacity: 0.5 },
    { id: "b", name: "Layer 2", visible: false, opacity: 2 },
  ];
  assert.equal(nextLayerName(layers), "Layer 3");
  assert.equal(normalizeOpacity(layers[1].opacity), 1);
  assert.equal(normalizeOpacity(Number.NaN), 1);
  assert.deepEqual(reorderLayers(layers, 0, 1).map((layer) => layer.id), ["b", "a"]);
  assert.deepEqual(reorderLayers(layers, 3, 0), layers);
  assert.equal(reorderLayers(layers, 0, 1)[0].name, "Layer 2");
});

test("bounded history drops redo branches and evicts old snapshots", () => {
  const dropped = [];
  const history = new BoundedHistory({ maxEntries: 3, maxBytes: 100, onDrop: (v) => dropped.push(v) });
  history.reset("base", "Open", 10);
  history.push("a", "a", 30);
  history.push("b", "b", 30);
  history.push("c", "c", 30);
  assert.deepEqual(dropped, ["base"]);
  assert.equal(history.canUndo, true);
  assert.equal(history.undo(), "b");
  assert.equal(history.canRedo, true);
  history.push("d", "d", 10);
  assert.equal(history.canRedo, false);
  assert.equal(history.undo(), "b");
  assert.deepEqual(dropped, ["base", "c"]);
  history.clear();
  assert.deepEqual(dropped, ["base", "c", "a", "b", "d"]);
});

test("history drops entries when the byte budget is exceeded", () => {
  const dropped = [];
  const history = new BoundedHistory({ maxEntries: 10, maxBytes: 50, onDrop: (v) => dropped.push(v) });
  history.reset("base", "Open", 10);
  history.push("large", "large", 40);
  history.push("next", "next", 20);
  assert.deepEqual(dropped, ["base", "large"]);
  assert.ok(history.bytes <= 50);
});

test("history keeps one usable undo even when snapshots exceed the byte budget", () => {
  const history = new BoundedHistory({ maxEntries: 2, maxBytes: 250 });
  history.reset("base", "Open", 120);
  history.push("edited", "edited", 120);
  assert.equal(history.canUndo, true);
  assert.equal(history.undo(), "base");
  assert.equal(history.canRedo, true);
});

test("brush bounds cover the stroke and clamp to the image", () => {
  assert.deepEqual(brushBounds({ x: 10, y: 10 }, { x: 20, y: 14 }, 2, 40, 30), {
    x: 8, y: 8, width: 14, height: 8,
  });
  assert.deepEqual(brushBounds({ x: -5, y: 15 }, { x: 4, y: 25 }, 3, 10, 20), {
    x: 0, y: 12, width: 7, height: 8,
  });
  assert.deepEqual(unionRect({ x: 2, y: 3, width: 4, height: 5 }, { x: 8, y: 1, width: 2, height: 3 }), {
    x: 2, y: 1, width: 8, height: 7,
  });
});

test("crop handles resize and move within image bounds", () => {
  const original = { x: 10, y: 10, width: 20, height: 20 };
  assert.deepEqual(adjustCropRect(original, "se", 5, 5, 100, 100), {
    x: 10, y: 10, width: 25, height: 25,
  });
  assert.deepEqual(adjustCropRect(original, "nw", -20, -20, 100, 100), {
    x: 0, y: 0, width: 30, height: 30,
  });
  assert.deepEqual(adjustCropRect(original, "move", -15, 80, 100, 100), {
    x: 0, y: 90, width: 15, height: 10,
  });
  assert.deepEqual(adjustCropRect(original, "w", 100, 0, 100, 100), {
    x: 29, y: 10, width: 1, height: 20,
  });
});

test("large documents receive a history budget that preserves undo", () => {
  const options = historyOptionsForBytes(estimateRgbaBytes(4000, 3000));
  assert.equal(options.maxEntries, 2);
  assert.ok(options.maxBytes >= options.maxEntries * estimateRgbaBytes(4000, 3000));
  const history = new BoundedHistory(options);
  history.reset("base", "Open", estimateRgbaBytes(4000, 3000));
  history.push("edited", "edited", estimateRgbaBytes(4000, 3000));
  assert.equal(history.canUndo, true);
});

test("RGBA byte estimates are bounded and non-negative", () => {
  assert.equal(estimateRgbaBytes(100, 100), 40_000);
  assert.equal(estimateRgbaBytes(-1, 100), 0);
  assert.equal(estimateRgbaBytes(Number.NaN, 100), 0);
});

test("downsampling preserves the aspect ratio of panoramas", () => {
  const fitted = fitWithin(20_000, 2_000);
  assert.ok(fitted.width * fitted.height <= DEFAULT_MAX_PIXELS);
  assert.ok(Math.abs(fitted.width / fitted.height - 10) < 0.02);
  assert.ok(fitted.width > 10_000, "a panorama must not be shrunk to a square");
  assert.deepEqual(fitWithin(4_000, 3_000), { width: 4_000, height: 3_000 });
});

test("extreme aspect ratios still respect the pixel budget", () => {
  // One axis clamps to 1 before the shared scale fits, which used to leave the
  // image over budget (1,000,000×1 stayed at 800,000 pixels for a 640,000 cap).
  const wide = fitWithin(1_000_000, 1, 640_000);
  assert.ok(wide.width * wide.height <= 640_000, `${wide.width}×${wide.height} exceeds the budget`);
  assert.equal(wide.height, 1);
  const tall = fitWithin(1, 1_000_000, 640_000);
  assert.ok(tall.width * tall.height <= 640_000);
  assert.equal(tall.width, 1);
  // A normal panorama is unaffected.
  const panorama = fitWithin(50_000, 100, 640_000);
  assert.ok(panorama.width * panorama.height <= 640_000);
});

test("document sizes are bounded before a resize allocates memory", () => {
  assert.equal(isValidDocumentSize({ width: 512, height: 512 }), true);
  assert.equal(isValidDocumentSize({ width: 20_001, height: 10 }), false);
  assert.equal(isValidDocumentSize({ width: 20_000, height: 20_000 }), false);
  assert.equal(isValidDocumentSize({ width: 1.5, height: 10 }), false);
});

test("annotation geometry is deterministic", () => {
  const measured = measureBetween({ x: 3, y: 7 }, { x: 6, y: 3 });
  assert.equal(measured.distance, 5);
  assert.equal(measured.dx, 3);
  assert.equal(measured.dy, -4);
  assert.ok(Math.abs(measured.angle - 53.13) < 0.01);
  assert.deepEqual(constrainShape({ x: 0, y: 0 }, { x: 10, y: 2 }), { x: 10, y: 0 });
  assert.deepEqual(constrainShape({ x: 0, y: 0 }, { x: 10, y: 8 }), { x: 10, y: 10 });
  assert.deepEqual(constrainSquare({ x: 0, y: 0 }, { x: 10, y: 2 }), { x: 10, y: 10 });
  assert.deepEqual(lineEndpoints({ x: 0, y: 0 }, { x: 10, y: 8 }), [{ x: 0, y: 0 }, { x: 10, y: 10 }]);
  assert.equal(regularPolygonPoints({ x: 0, y: 0 }, 10, 6).length, 6);
  assert.equal(starPoints({ x: 0, y: 0 }, 10, 5, 5).length, 10);
  assert.equal(arrowHeadPoints({ x: 10, y: 0 }, { x: 0, y: 0 }, 6).length, 2);
  assert.deepEqual(snapPoint({ x: 17, y: 19 }, 8, 100, 100), { x: 16, y: 16 });
});

test("colors round-trip through hex, RGB and HSL", () => {
  assert.equal(normalizeColor("not-a-color", "#59c7d4"), "#59c7d4");
  assert.equal(normalizeColor("#AABBCC"), "#aabbcc");
  assert.deepEqual(hexToRgb("#ff0000"), { r: 255, g: 0, b: 0 });
  assert.equal(rgbToHex(255, 0, 0), "#ff0000");
  const hsl = rgbToHsl(255, 0, 0);
  assert.equal(Math.round(hsl.h), 0);
  assert.equal(Math.round(hsl.s), 100);
  assert.equal(Math.round(hsl.l), 50);
});

test("export paths always match the encoded format", () => {
  assert.equal(exportExtensionForMime("image/jpeg"), "jpg");
  assert.equal(exportExtensionForMime("image/webp"), "webp");
  assert.equal(normalizeExportPath("photo.svg", "image/png"), "photo.png");
  assert.equal(normalizeExportPath("no-extension", "image/webp"), "no-extension.webp");
  assert.equal(isImagePath("/tmp/Photo.JPEG"), true);
  assert.equal(isImagePath("/tmp/notes.txt"), false);
  for (const preset of ASSET_PRESETS) assert.ok(isValidDocumentSize({ width: preset.width, height: preset.height }));
  for (const preset of EXPORT_PRESETS) {
    assert.ok(["image/png", "image/jpeg", "image/webp"].includes(preset.mime));
    if (preset.width) assert.ok(isValidDocumentSize({ width: preset.width, height: preset.height }));
  }
});

function solid(width, height, r, g, b) {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let index = 0; index < width * height; index++) {
    data[index * 4] = r;
    data[index * 4 + 1] = g;
    data[index * 4 + 2] = b;
    data[index * 4 + 3] = 255;
  }
  return { width, height, data };
}

test("exposure is symmetric photographic stops", () => {
  assert.equal(exposureMultiplier(0), 1);
  assert.equal(exposureMultiplier(-100), 0.25);
  assert.equal(exposureMultiplier(100), 4);
});

test("neutral grading is an identity transform", () => {
  const source = solid(2, 2, 30, 90, 180);
  assert.deepEqual(isNeutralGrading(NEUTRAL_GRADING), true);
  assert.deepEqual(isNeutralGrading({ brightness: 1 }), false);
  assert.deepEqual(applyGrading(source, NEUTRAL_GRADING).data, source.data);
  assert.deepEqual(applyGrading(source, null).data, source.data);
});

test("color grading changes tonal and color channels predictably", () => {
  const mid = solid(1, 1, 128, 128, 128);
  const brighter = applyGrading(mid, { exposure: 50 });
  assert.ok(brighter.data[0] > mid.data[0]);
  const darker = applyGrading(mid, { exposure: -50 });
  assert.ok(darker.data[0] < mid.data[0]);
  const warmer = applyGrading(mid, { temperature: 100 });
  assert.ok(warmer.data[0] > mid.data[0]);
  assert.ok(warmer.data[0] > warmer.data[2]);
  const cool = applyGrading(mid, { temperature: -100 });
  assert.ok(cool.data[2] > cool.data[0]);
  const grey = applyGrading(solid(1, 1, 200, 100, 40), { saturation: -100 });
  assert.equal(grey.data[0], grey.data[1]);
  assert.equal(grey.data[1], grey.data[2]);
  const gamma = applyGrading(mid, { gamma: 50 });
  assert.ok(gamma.data[0] > mid.data[0]);
  const shadows = applyGrading(solid(1, 1, 20, 20, 20), { shadows: 100 });
  const highlights = applyGrading(solid(1, 1, 20, 20, 20), { highlights: 100 });
  assert.ok(shadows.data[0] - 20 > highlights.data[0] - 20);
});

test("filters transform pixels without a DOM", () => {
  const source = solid(1, 1, 200, 100, 50);
  assert.deepEqual([...applyFilter(source, "invert").data.slice(0, 3)], [55, 155, 205]);
  const grey = applyFilter(source, "grayscale");
  assert.equal(grey.data[0], grey.data[1]);
  assert.equal(grey.data[1], grey.data[2]);
  const sepia = applyFilter(source, "sepia");
  assert.ok(sepia.data[0] > sepia.data[2]);
  const graded = applyGrading(source, { contrast: 40, vibrance: 30, hue: 30, tint: 20 });
  assert.ok([...graded.data.slice(0, 3)].every((value) => value >= 0 && value <= 255));
  assert.equal(normalizeGrading({ brightness: 500 }).brightness, 100);
  assert.equal(normalizeGrading({ hue: 180 }).hue, 180);
});

test("palette extraction is bounded and returns valid hex colors", () => {
  const image = solid(8, 8, 40, 90, 160);
  const palette = extractPalette(image, 6);
  assert.equal(palette.length, 1);
  assert.match(palette[0], /^#[0-9a-f]{6}$/);
  const many = solid(16, 16, 0, 0, 0);
  for (let index = 0; index < 16 * 16; index++) {
    if (index % 4 === 0) many.data[index * 4] = 255;
    if (index % 4 === 1) many.data[index * 4 + 1] = 255;
  }
  assert.ok(extractPalette(many, 12).length <= 12);
});

test("pixel results become real ImageData before canvas drawing", () => {
  for (const file of ["src/canvas/canvas-ui.ts", "src/canvas/image-worker.ts"]) {
    const code = readFileSync(resolve(appDir, file), "utf8");
    assert.match(code, /new ImageData\(/, file);
    assert.doesNotMatch(code, /putImageData\([^;]*\bas ImageData\b/, file);
  }
});

test("canvas overlays never paint blue lines on opened images", () => {
  const html = readFileSync(resolve(appDir, "index.html"), "utf8");
  const ui = readFileSync(resolve(appDir, "src/canvas/canvas-ui.ts"), "utf8");
  const gridRule = html.split("\n").find((line) => line.includes('data-grid="true"]::before'));
  const guideRule = html.split("\n").find((line) => line.includes('data-guides="true"]::after'));
  assert.ok(gridRule, "grid overlay rule exists");
  assert.ok(guideRule, "center guide overlay rule exists");
  assert.doesNotMatch(html, /rgba\(120,\s*190,\s*220/);
  assert.match(gridRule, /color: var\(--muted\); opacity: \.22;/);
  assert.match(guideRule, /color: var\(--muted\); opacity: \.45;/);
  assert.match(gridRule, /currentColor 1px/);
  assert.match(guideRule, /currentColor 50%/);
  assert.match(ui, /talos\.canvas\.overlays-reset-v2/);
  assert.match(ui, /removeWindowValue\("talos\.canvas\.grid"\)/);
  assert.match(ui, /removeWindowValue\("talos\.canvas\.guides"\)/);
  assert.match(ui, /removeWindowValue\("talos\.canvas\.snap"\)/);
});

test("Canvas rename uses a web dialog instead of a blocking native prompt", () => {
  const html = readFileSync(resolve(appDir, "index.html"), "utf8");
  const ui = readFileSync(resolve(appDir, "src/canvas/canvas-ui.ts"), "utf8");
  const dialogs = readFileSync(resolve(appDir, "src/ui/dialogs.ts"), "utf8");
  assert.doesNotMatch(ui, /window\.prompt\(/);
  assert.match(html, /id="shell-prompt-dialog"/);
  assert.match(html, /id="shell-prompt-input"/);
  assert.match(dialogs, /export async function askText\(/);
  assert.match(ui, /askText\("Rename layer"/);
  assert.match(ui, /async function renameLayer\(layer: Layer\)/);
});

test("removing a window preference also clears the legacy main-window key", () => {
  const state = readFileSync(resolve(appDir, "src/window-state.ts"), "utf8");
  assert.match(state, /if \(windowLabel === "main"\) localStorage\.removeItem\(key\);/);
});

test("canvas async, export, and keyboard invariants are enforced", () => {
  const ui = readFileSync(resolve(appDir, "src/canvas/canvas-ui.ts"), "utf8");
  assert.match(ui, /!layers\.length \|\| exportBusy \|\| transformBusy/);
  assert.match(ui, /const run = \+\+transformRun;/);
  assert.match(ui, /if \(run === transformRun\) transformBusy = false;/);
  assert.match(ui, /transformRun \+= 1;/);
  assert.match(ui, /const sourceLayers = layers\.slice\(\);/);
  assert.match(ui, /target\.closest\("#canvas"\)/);
  assert.match(ui, /select\("canvas-export-format"\)\.value = mime;/);
  assert.match(ui, /previewBase = layers\.map\(/);
});

test("locked resizing syncs the other dimension and reports no-op sizes", () => {
  const ui = readFileSync(resolve(appDir, "src/canvas/canvas-ui.ts"), "utf8");
  assert.match(ui, /function syncLockedAspect\(changed: "width" \| "height"\)/);
  assert.match(ui, /input\("canvas-width"\)\.addEventListener\("input", \(\) => syncLockedAspect\("width"\)\)/);
  assert.match(ui, /input\("canvas-height"\)\.addEventListener\("input", \(\) => syncLockedAspect\("height"\)\)/);
  assert.match(ui, /Canvas already has these dimensions\./);
});

test("full canvas repaints survive region updates in the same frame", () => {
  const ui = readFileSync(resolve(appDir, "src/canvas/canvas-ui.ts"), "utf8");
  // null used to mean both "nothing queued" and "repaint everything", so a
  // region request arriving after a full request silently shrank the repaint.
  assert.match(ui, /let pendingFull = false;/);
  assert.match(ui, /if \(!pendingFull\) pendingDirty = unionRect\(pendingDirty, clampRect\(region, width, height\)\)/);
  assert.match(ui, /composite\(full \? undefined : dirty \?\? undefined\)/);
});

test("brush strokes blend once so overlapping segments do not accumulate alpha", () => {
  const ui = readFileSync(resolve(appDir, "src/canvas/canvas-ui.ts"), "utf8");
  const pointerDown = ui.slice(ui.indexOf("function onPointerDown("), ui.indexOf("function onPointerMove("));
  const pointerMove = ui.slice(ui.indexOf("function onPointerMove("), ui.indexOf("function onPointerUp("));
  const pointerUp = ui.slice(ui.indexOf("function onPointerUp("), ui.indexOf("async function applyCrop("));
  assert.match(ui, /function redrawBrushPreview\(\): void \{/);
  assert.match(ui, /function commitBrushPreview\(erase: boolean\): void \{/);
  assert.doesNotMatch(pointerDown, /activeLayer\(\)\?\.canvas\.getContext/);
  assert.doesNotMatch(pointerMove, /ctx\.globalAlpha = brushOpacity \/ 100/);
  assert.match(pointerMove, /addStrokePoint\(dragCurrent\)/);
  assert.match(pointerUp, /commitBrushPreview\(finishedTool === \"eraser\"\)/);
});

test("typed canvas text survives tool changes and click-away", () => {
  const ui = readFileSync(resolve(appDir, "src/canvas/canvas-ui.ts"), "utf8");
  const setTool = ui.slice(ui.indexOf("function setTool("), ui.indexOf("function drawSelection("));
  const pointerDown = ui.slice(ui.indexOf("if (tool === \"text\") {"), ui.indexOf("clearAdjustmentPreview();\n  dragTool"));
  assert.match(setTool, /commitText\(\);/);
  assert.doesNotMatch(setTool, /hideTextInput\(\);/);
  assert.match(pointerDown, /commitText\(\);\n    startText\(point\);/);
  assert.match(ui, /input\("canvas-text-input"\)\.addEventListener\("blur", \(\) => commitText\(\)\)/);
});

test("transparent-edge trim finds the occupied bounds", () => {
  const image = pixelImage(5, 5, (x, y) => (
    x >= 1 && x <= 3 && y >= 2 && y <= 3 ? [10, 20, 30, 255] : [0, 0, 0, 0]
  ));
  assert.deepEqual(trimBounds(image, 4), { x: 1, y: 2, width: 3, height: 2 });
  const trimmed = trimPixels(image, 4);
  assert.equal(trimmed.width, 3);
  assert.equal(trimmed.height, 2);
  assert.equal(trimmed.data[0], 10);
  assert.deepEqual(trimBounds(pixelImage(2, 2, () => [0, 0, 0, 0]), 4), null);
  const sharedCrop = cropWithPaddingPixels(image, { x: 1, y: 2, width: 3, height: 2 }, 1);
  assert.equal(sharedCrop.width, 5);
  assert.equal(sharedCrop.height, 4);
  assert.equal(sharedCrop.data[((1 + 1) * 5 + (1 + 1)) * 4], 10);
});

test("logo cleanup removes border background and restores safe padding", () => {
  const image = pixelImage(7, 7, (x, y) => (
    x >= 2 && x <= 4 && y >= 2 && y <= 4 ? [220, 30, 40, 255] : [255, 255, 255, 255]
  ));
  const cleaned = removeBackgroundPixels(image, 18);
  assert.equal(cleaned.data[0 * 7 * 4 + 3], 0);
  assert.equal(cleaned.data[(3 * 7 + 3) * 4 + 3], 255);
  const padded = cleanupLogoPixels(image, 18, 2);
  assert.equal(padded.width, 7);
  assert.equal(padded.height, 7);
  assert.equal(padded.data[(3 * 7 + 3) * 4 + 3], 255);
  assert.equal(padded.data[0], 0);
});

test("photo cleanup and Lanczos upscale stay bounded and preserve alpha", () => {
  const image = pixelImage(3, 3, (x, y) => [(x + 1) * 40, (y + 1) * 30, 80, 255]);
  assert.equal(denoisePixels(image, 30).data.length, image.data.length);
  assert.equal(unsharpPixels(image, 30).data[(1 * 3 + 1) * 4 + 2], 80);
  const cleaned = photoCleanupPixels(image, 20, 30);
  assert.equal(cleaned.width, 3);
  assert.equal(cleaned.data[(1 * 3 + 1) * 4 + 3], 255);
  const resized = lanczosResize(image, 6, 6);
  assert.equal(resized.width, 6);
  assert.equal(resized.height, 6);
  assert.equal(resized.data.length, 6 * 6 * 4);
  assert.equal(resized.data[(3 * 6 + 3) * 4 + 3], 255);
  assert.equal(upscalePixels(image, 9, 9, 20, 30).width, 9);
});

test("multi-density export paths add suffixes before the extension", () => {
  assert.equal(exportPathWithScale("/tmp/logo.png", 1), "/tmp/logo.png");
  assert.equal(exportPathWithScale("/tmp/logo.png", 2), "/tmp/logo@2x.png");
  assert.equal(exportPathWithScale("C:\\assets\\icon.webp", 3), "C:\\assets\\icon@3x.webp");
  assert.equal(exportPathWithScale("no-extension", 2), "no-extension@2x");
});

test("main-thread fallback enforces the same document caps as the worker", () => {
  const ui = readFileSync(resolve(appDir, "src/canvas/canvas-ui.ts"), "utf8");
  // No effectively-unlimited dimension checks remain on the fallback path.
  assert.doesNotMatch(ui, /MAX_SAFE_INTEGER/);
  assert.match(ui, /bitmap\.width \* bitmap\.height > MAX_DOCUMENT_PIXELS/);
  assert.match(ui, /if \(!isValidDocumentSize\(size\)\) throw new Error\("Invalid image dimensions\."\);/);
});

test("SVG rasterization happens at the requested size, not intrinsic size", () => {
  const ui = readFileSync(resolve(appDir, "src/canvas/canvas-ui.ts"), "utf8");
  const fn = ui.slice(ui.indexOf("async function decodeSvgSource"), ui.indexOf("function resetDocument"));
  assert.match(fn, /image\.width = rasterWidth;/);
  assert.match(fn, /image\.height = rasterHeight;/);
  assert.match(fn, /source\?\.close\(\);/);
});

test("flatten snapshots layer payloads before awaiting bitmap creation", () => {
  const ui = readFileSync(resolve(appDir, "src/canvas/canvas-ui.ts"), "utf8");
  const fn = ui.slice(ui.indexOf("async function flatten"), ui.indexOf("async function decodeImage"));
  assert.match(fn, /const payloads = sourceLayers\.map\(/);
  assert.match(fn, /opacity: payloads\[index\]\.opacity/);
  assert.doesNotMatch(fn, /opacity: sourceLayers\[index\]\.opacity/);
});

test("successful transforms release replaced layer canvases", () => {
  const ui = readFileSync(resolve(appDir, "src/canvas/canvas-ui.ts"), "utf8");
  assert.match(ui, /layer\.canvas\.width = 0;\s*\n\s*layer\.canvas\.height = 0;\s*\n\s*\}\s*\n\s*layers = nextLayers;/);
});

test("dead isCanvasImagePath export is gone (main uses isImagePath from image-core)", () => {
  const ui = readFileSync(resolve(appDir, "src/canvas/canvas-ui.ts"), "utf8");
  assert.doesNotMatch(ui, /isCanvasImagePath/);
});

test("Canvas optimization controls and worker requests are wired", () => {
  const ui = readFileSync(resolve(appDir, "src/canvas/canvas-ui.ts"), "utf8");
  const worker = readFileSync(resolve(appDir, "src/canvas/image-worker.ts"), "utf8");
  const requests = readFileSync(resolve(appDir, "src/canvas/image-requests.ts"), "utf8");
  const html = readFileSync(resolve(appDir, "index.html"), "utf8");
  assert.match(requests, /type: "trim"/);
  assert.match(requests, /type: "cleanupLogo"/);
  assert.match(requests, /type: "photoCleanup"/);
  assert.match(requests, /type: "upscale"/);
  assert.match(requests, /type: "cropPad"/);
  for (const operation of ["trim", "cleanupLogo", "photoCleanup", "upscale", "cropPad"]) {
    assert.match(worker, new RegExp(`case "${operation}":`));
  }
  for (const id of [
    "canvas-trim", "canvas-cleanup-logo", "canvas-cleanup-photo", "canvas-apply-upscale",
    "canvas-upscale-width", "canvas-upscale-height", "canvas-export-multiscale",
  ]) {
    assert.match(html, new RegExp(`id="${id}"`));
    assert.match(ui, new RegExp(`\\$\\("${id}"\\)|input\\("${id}"\\)`));
  }
  assert.match(ui, /exportPathWithScale\(normalized, scale\)/);
  assert.match(ui, /const scales = multiDensity \? \[1, 2, 3\] : \[1\];/);
  assert.match(ui, /encodeExportBitmap\(bitmap, item\.size, mime, quality, background\)/);
});

test("blend modes normalize to source-over for unknown values", () => {
  assert.equal(normalizeBlendMode("multiply"), "multiply");
  assert.equal(normalizeBlendMode("overlay"), "overlay");
  assert.equal(normalizeBlendMode("normal"), "source-over");
  assert.equal(normalizeBlendMode(undefined), "source-over");
  assert.equal(normalizeBlendMode(""), "source-over");
});

test("flood fill replaces only the contiguous matching region", () => {
  const image = pixelImage(4, 3, (x) => (x < 2 ? [255, 0, 0, 255] : [0, 0, 255, 255]));
  const filled = floodFillPixels(image, 0, 1, { r: 0, g: 255, b: 0, a: 255 }, 0);
  assert.deepEqual([...filled.data.slice(0, 4)], [0, 255, 0, 255]);
  assert.deepEqual([...filled.data.slice(8, 12)], [0, 0, 255, 255]);
  assert.deepEqual([...filled.data.slice(12, 16)], [0, 0, 255, 255]);
  assert.deepEqual([...image.data.slice(0, 4)], [255, 0, 0, 255]);
  const soft = pixelImage(3, 1, (x) => [100 + x * 4, 100, 100, 255]);
  const tolerant = floodFillPixels(soft, 0, 0, { r: 0, g: 0, b: 0, a: 255 }, 16);
  assert.deepEqual([...tolerant.data.slice(8, 12)], [0, 0, 0, 255]);
});

test("histogram counts channel bins", () => {
  const image = pixelImage(2, 1, (x) => (x === 0 ? [255, 0, 0, 255] : [0, 0, 0, 0]));
  const hist = computeHistogram(image, 64);
  assert.equal(hist.bins, 64);
  assert.equal(hist.red[63], 1);
  assert.equal(hist.red[0], 1);
  assert.equal(hist.alpha[63], 1);
  assert.equal(hist.alpha[0], 1);
});

test("enhance clarity sharpens a soft step edge and is identity at zero", () => {
  const soft = pixelImage(24, 8, (x) => {
    const t = Math.max(0, Math.min(1, (x - 8) / 7));
    const v = Math.round(40 + t * 160);
    return [v, v, v, 255];
  });
  const untouched = enhanceClarityPixels(soft, { denoise: 0, sharpen: 0, clarity: 0 });
  assert.deepEqual([...untouched.data], [...soft.data]);
  const enhanced = enhanceClarityPixels(soft, { denoise: 0, sharpen: 60, clarity: 70 });
  const edgeEnergy = (img) => {
    let total = 0;
    for (let y = 0; y < img.height; y++) {
      for (let x = 1; x < img.width; x++) {
        total += Math.abs(img.data[(y * img.width + x) * 4] - img.data[(y * img.width + x - 1) * 4]);
      }
    }
    return total;
  };
  assert.ok(edgeEnergy(enhanced) > edgeEnergy(soft) * 1.1, "enhancement should steepen the edge");
  assert.equal(enhanced.data[3], 255);
});

test("poster presets cover print and slide sizes within document limits", () => {
  const byId = Object.fromEntries(POSTER_PRESETS.map((p) => [p.id, p]));
  assert.deepEqual([byId["a4-portrait"].width, byId["a4-portrait"].height], [2480, 3508]);
  assert.deepEqual([byId["slide-16x9"].width, byId["slide-16x9"].height], [1920, 1080]);
  for (const preset of POSTER_PRESETS) {
    assert.ok(isValidDocumentSize(preset), `${preset.id} must be a valid document size`);
  }
});

test("alignment moves rects to canvas edges and centers", () => {
  const rect = { x: 50, y: 40, width: 100, height: 60 };
  assert.deepEqual(alignRectInCanvas(rect, 400, 300, "left"), { x: 0, y: 40 });
  assert.deepEqual(alignRectInCanvas(rect, 400, 300, "right"), { x: 300, y: 40 });
  assert.deepEqual(alignRectInCanvas(rect, 400, 300, "center"), { x: 150, y: 40 });
  assert.deepEqual(alignRectInCanvas(rect, 400, 300, "top"), { x: 50, y: 0 });
  assert.deepEqual(alignRectInCanvas(rect, 400, 300, "middle"), { x: 50, y: 120 });
  assert.deepEqual(alignRectInCanvas(rect, 400, 300, "bottom"), { x: 50, y: 240 });
});

test("rotated bounds swap at 90 degrees and match at 0", () => {
  assert.deepEqual(rotatedBounds(100, 40, 0), { width: 100, height: 40 });
  const quarter = rotatedBounds(100, 40, 90);
  assert.ok(Math.abs(quarter.width - 40) < 1e-9 && Math.abs(quarter.height - 100) < 1e-9);
  const diagonal = rotatedBounds(100, 100, 45);
  assert.ok(Math.abs(diagonal.width - 141.42) < 0.01);
});

test("canvas keyboard shortcuts handle Ctrl combos before the surface gate", () => {
  const ui = readFileSync(resolve(appDir, "src/canvas/canvas-ui.ts"), "utf8");
  const ctrlIndex = ui.indexOf("event.ctrlKey || event.metaKey");
  const surfaceIndex = ui.indexOf("if (!onCanvasSurfaceArea) return;");
  assert.ok(ctrlIndex > 0 && surfaceIndex > ctrlIndex, "Ctrl handling must precede the surface gate");
  assert.match(ui, /vectorDrag/);
  assert.match(ui, /addVectorLayer/);
});

test("canvas snapshots preserve editable vector objects", () => {
  const ui = readFileSync(resolve(appDir, "src/canvas/canvas-ui.ts"), "utf8");
  assert.match(ui, /vector: cloneVector\(layer\.vector\)/);
  assert.match(ui, /function renderVectorLayer/);
});

test("text wrapping respects width, newlines and long words", () => {
  const measure = (s) => s.length * 10;
  assert.deepEqual(wrapTextLines("hello world again", 110, measure), ["hello world", "again"]);
  assert.deepEqual(wrapTextLines("one\ntwo three", 200, measure), ["one", "two three"]);
  assert.deepEqual(wrapTextLines("abcdefghij", 35, measure), ["abc", "def", "ghi", "j"]);
  assert.deepEqual(wrapTextLines("no wrap needed", 0, measure), ["no wrap needed"]);
});

test("snap aligns to canvas center and nearby object edges", () => {
  const nearCenter = snapObjectPosition({ x: 146, y: 20, width: 100, height: 50 }, 400, 300, [], 8);
  assert.equal(nearCenter.x, 150);
  assert.deepEqual(nearCenter.guides, [{ orientation: "vertical", at: 200 }]);
  const nearOther = snapObjectPosition(
    { x: 303, y: 20, width: 50, height: 50 }, 1000, 300,
    [{ x: 100, y: 0, width: 200, height: 50 }], 8,
  );
  assert.equal(nearOther.x, 300);
  const free = snapObjectPosition({ x: 513, y: 517, width: 50, height: 50 }, 1000, 1000, [], 4);
  assert.deepEqual(free, { x: 513, y: 517, guides: [] });
});

test("image PDF has valid header, xref offsets and one page per image", () => {
  const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xd9]);
  const pdf = buildImagePdf([
    { jpeg, widthPt: 595, heightPt: 842, pixelWidth: 2480, pixelHeight: 3508 },
    { jpeg, widthPt: 595, heightPt: 842, pixelWidth: 2480, pixelHeight: 3508 },
  ]);
  const text = new TextDecoder("latin1").decode(pdf);
  assert.ok(text.startsWith("%PDF-1.4"));
  assert.match(text, /\/Count 2/);
  assert.match(text, /\/MediaBox \[0 0 595 842\]/);
  const xrefAt = text.indexOf("xref\n");
  const lines = text.slice(xrefAt).split("\n");
  const count = Number(lines[1].split(" ")[1]);
  assert.equal(count, 9);
  for (let n = 1; n < count; n++) {
    const offset = Number(lines[2 + n].slice(0, 10));
    assert.equal(text.slice(offset, offset + `${n} 0 obj`.length), `${n} 0 obj`, `object ${n} offset`);
  }
});

test("canvas Escape handling is not gated on surface focus", () => {
  const ui = readFileSync(resolve(appDir, "src/canvas/canvas-ui.ts"), "utf8");
  assert.match(ui, /const escapeBlocked = dialog\.open/);
  assert.match(ui, /event\.key === "Escape" && !escapeBlocked/);
  assert.ok(!ui.includes('event.key === "Escape" && !dialog.open && onCanvasSurfaceArea'));
});

test("page switching is guarded during async transforms", () => {
  const ui = readFileSync(resolve(appDir, "src/canvas/canvas-ui.ts"), "utf8");
  assert.match(ui, /function loadPage[\s\S]{0,220}transformBusy/);
  assert.match(ui, /function addPage[\s\S]{0,300}transformBusy/);
  assert.match(ui, /function deleteCurrentPage[\s\S]{0,260}transformBusy/);
});

test("shape bounds include stroke width and duplicate skips full-bleed offset", () => {
  const ui = readFileSync(resolve(appDir, "src/canvas/canvas-ui.ts"), "utf8");
  assert.match(ui, /const pad = \(vector\.strokeWidth \|\| 0\) \/ 2;/);
  assert.match(ui, /const fullBleed = bounds\.width >= width \* 0\.98/);
});

test("presenter mode navigates pages by keyboard and click, Esc exits presenter first", () => {
  const ui = readFileSync(resolve(appDir, "src/canvas/canvas-ui.ts"), "utf8");
  assert.match(ui, /function setPresenting\(on: boolean\)/);
  assert.match(ui, /function presentStep\(delta: number\)/);
  assert.match(ui, /if \(presenting\) \{\s*setPresenting\(false\);/);
  assert.match(ui, /event\.key === "ArrowRight" \|\| event\.key === "PageDown"/);
  assert.match(ui, /if \(presenting && event\.button === 0\)/);
  assert.match(ui, /pages = \[\];\s*activePage = 0;/);
});

test("custom font names are supported and persisted", () => {
  const ui = readFileSync(resolve(appDir, "src/canvas/canvas-ui.ts"), "utf8");
  assert.match(ui, /id="canvas-font-custom"|canvas-font-custom/);
  assert.match(ui, /talos\.canvas\.font-custom/);
  assert.match(ui, /obj-font-custom/);
  assert.ok(!ui.includes("Object.hasOwn"));
});

test("expanded typeface presets resolve through FONT_FAMILIES", () => {
  const ui = readFileSync(resolve(appDir, "src/canvas/canvas-ui.ts"), "utf8");
  for (const key of ["noto", "dejavu", "liberation", "condensed", "dejavuSerif", "script"]) {
    assert.match(ui, new RegExp(`${key}:`));
  }
});
