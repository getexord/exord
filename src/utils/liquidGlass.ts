import { useEffect } from "react";

/**
 * Light and refraction for Liquid Glass surfaces.
 *
 * `--rim`: the light on the curved edge and, for floating layers, the frost
 * that starts where the glass gets flat. One small image per corner radius,
 * stretched as a border-image, so it fits every size and costs nothing to
 * draw.
 * `--lens`: an SVG filter that bends the backdrop along the edge the way a
 * thick piece of glass does, made for the exact size of the element. The edge
 * stays sharp and clear, the flat middle is frosted so text on it can be read.
 * Only layers that float over content get one: elsewhere there is nothing
 * behind the glass to bend, and backdrop filters are the expensive part.
 *
 * Only Chromium (WebView2) can run SVG filters on a backdrop. Elsewhere
 * `--lens` stays unset and glass.css falls back to blur.
 */

const SVG_NS = "http://www.w3.org/2000/svg";
const GLASS_SELECTOR = ".liquid-glass, .glass-popover, .sidebar";
const FLOATING_SELECTOR = ".glass-popover, .sidebar";
/** Width of the curved edge in px. The middle of the glass stays flat. */
const MAX_BEZEL = 26;
/** Never wider than the corner radius: only then the edge follows the corner
    in even arcs. A wider one makes the sides cross there and tears the image. */
const MAX_LENS_BEZEL = 32;
/**
 * Bend at the very rim relative to the bezel width, and how fast it fades
 * towards the middle. Their product must stay below 1: above it the image
 * folds over itself near the rim and text smears into blocks. The closer to 1,
 * the more the image is stretched at the rim (here about twice).
 */
const RIM_BEND = 0.3;
const BEND_FADE = 1.6;
/** The filter stretches without smoothing; this blur in px hides the steps. */
const EDGE_SMOOTH = 0.8;
/** Blur of the flat middle in px. */
const FROST_BLUR = 9;
/** The frost fades in between these depths, relative to the bezel width. */
const FROST_START = 0.2;
const FROST_END = 0.95;
/** Size of the lens map relative to the surface, see lensMap. */
const MAP_SCALE = 0.5;
const RESIZE_SETTLE_MS = 60;
/** Lens width of a docked panel; wide enough for the open sidebar. */
const DOCKED_LENS_WIDTH = 260;
/** Longer than the pause before the sidebar starts to close. */
const DOCKED_SETTLE_MS = 160;
const WARM_UP_MS = 500;
const MAX_CACHED_LENSES = 12;

type Radii = [number, number, number, number]; // tl, tr, br, bl

interface LensShape {
  width: number;
  height: number;
  radii: Radii;
}

/** Distance to the edge (positive inside) and the normal pointing outwards. */
export function edgeAt(
  x: number,
  y: number,
  width: number,
  height: number,
  radii: Radii
): { distance: number; nx: number; ny: number } {
  const px = x - width / 2;
  const py = y - height / 2;
  const radius =
    px < 0 ? (py < 0 ? radii[0] : radii[3]) : py < 0 ? radii[1] : radii[2];
  const qx = Math.abs(px) - width / 2 + radius;
  const qy = Math.abs(py) - height / 2 + radius;
  const sx = px < 0 ? -1 : 1;
  const sy = py < 0 ? -1 : 1;

  if (qx > 0 && qy > 0) {
    const length = Math.hypot(qx, qy);
    return {
      distance: radius - length,
      nx: (sx * qx) / length,
      ny: (sy * qy) / length,
    };
  }
  return qx > qy
    ? { distance: radius - qx, nx: sx, ny: 0 }
    : { distance: radius - qy, nx: 0, ny: sy };
}

/** How much further inside the backdrop shows at `depth` px, in px. */
const bendAt = (depth: number, bezel: number): number =>
  RIM_BEND * bezel * Math.max(0, 1 - Math.max(0, depth) / bezel) ** BEND_FADE;

/** 0 on the clear edge, 1 on the frosted middle. */
function frostAt(depth: number, bezel: number): number {
  const span = (FROST_END - FROST_START) * bezel;
  const t = Math.min(1, Math.max(0, (depth - FROST_START * bezel) / span));
  return t * t * (3 - 2 * t);
}

/**
 * A panel that sticks to the left side of the window (the sidebar): it has no
 * left edge. Everything left of its centre looks like the centre, so one lens
 * fits every width when it is lined up with the right side.
 */
const isDocked = (radii: Radii): boolean =>
  radii[0] === 0 && radii[3] === 0 && radii[1] > 0;

/**
 * How much of the glass edge shows where it faces `nx`. A docked panel is only
 * clear on its right side; the edge fades out along the corners.
 */
const edgeShare = (docked: boolean, nx: number): number => {
  if (!docked) return 1;
  const t = Math.min(1, Math.max(0, (nx - 0.1) / 0.8));
  return t * t * (3 - 2 * t);
};

const withoutLeftEdge = (x: number, width: number): number =>
  Math.max(x, width / 2 + 0.01);

/** Paints the edge pixel by pixel; the flat middle gets one colour. */
function paint(
  width: number,
  height: number,
  border: number,
  flat: string,
  pixel: (x: number, y: number, out: Uint8ClampedArray, i: number) => void
): string | null {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context) return null;
  context.fillStyle = flat;
  context.fillRect(0, 0, width, height);
  const image = context.getImageData(0, 0, width, height);
  const right = width - border;
  for (let y = 0; y < height; y++) {
    const edgeRow = y < border || y >= height - border;
    for (let x = 0; x < width; x++) {
      if (!edgeRow && x === border && right > border) x = right;
      pixel(x, y, image.data, (y * width + x) * 4);
    }
  }
  context.putImageData(image, 0, 0);
  return canvas.toDataURL("image/png");
}

/**
 * Red and green: the bend. Alpha: how clear the glass is, so the map is also
 * the mask between the clear edge and the frosted middle. It is only exact
 * where it is opaque, which is where the bend is strong.
 *
 * Drawn at a fraction of the size and stretched by the filter: the browser
 * goes through the whole map on every frame, which costs more than the bending
 * itself.
 */
function lensMap(shape: LensShape, bezel: number): string | null {
  const { width, height, radii } = shape;
  const docked = isDocked(radii);
  const mapWidth = Math.max(1, Math.round(width * MAP_SCALE));
  const mapHeight = Math.max(1, Math.round(height * MAP_SCALE));
  const stepX = width / mapWidth;
  const stepY = height / mapHeight;
  const border = Math.ceil(Math.max(bezel * FROST_END, ...radii));
  return paint(
    mapWidth,
    mapHeight,
    Math.ceil(border * MAP_SCALE) + 1,
    "transparent",
    (mapX, mapY, out, i) => {
      const x = (mapX + 0.5) * stepX;
      const y = (mapY + 0.5) * stepY;
      const { distance, nx, ny } = edgeAt(
        docked ? withoutLeftEdge(x, width) : x,
        y,
        width,
        height,
        radii
      );
      // Sample further inside than the pixel itself.
      const share = edgeShare(docked, nx);
      const amount = (share * bendAt(distance, bezel)) / bendAt(0, bezel);
      out[i] = 127.5 - nx * amount * 127.5;
      out[i + 1] = 127.5 - (docked ? 0 : ny) * amount * 127.5;
      out[i + 2] = 0;
      out[i + 3] = 255 * share * (1 - frostAt(distance, bezel));
    }
  );
}

type Rgba = [number, number, number, number];

function parseColor(value: string): Rgba | null {
  const parts = value.match(/[\d.]+/g)?.map(Number);
  if (!value.trim().startsWith("rgb") || !parts || parts.length < 3) return null;
  return [parts[0], parts[1], parts[2], parts[3] ?? 1];
}

/**
 * Light from the top left and its way out on the bottom right. The other
 * edges stay almost dark: an even outline looks like metal, not like glass.
 */
function rimImage(
  radii: Radii,
  bezel: number,
  corner: number,
  dark: boolean,
  frost: Rgba | null
): string | null {
  const scale = Math.max(1, window.devicePixelRatio || 1);
  // Four corners and a thin middle that border-image stretches.
  const size = corner * 2 + 4;
  const docked = isDocked(radii);
  const lightX = -0.55;
  const lightY = -0.835;
  const base = dark ? 0.1 : 0.55;
  const peak = dark ? 0.95 : 1;
  const glow = dark ? 0.2 : 0.8;
  const shade = dark ? 0.35 : 0.13;
  const line = (distance: number) =>
    Math.max(0, 1 - Math.abs(distance - 0.8) / 0.95);
  /** Strength of the colours, only on layers that bend what is behind them. */
  const iris = frost ? (dark ? 0.15 : 0.17) : 0;
  const flat = frost ? `rgba(${frost.join(", ")})` : "transparent";

  const image = paint(
    Math.round(size * scale),
    Math.round(size * scale),
    Math.ceil(corner * scale),
    flat,
    (x, y, out, i) => {
      const px = (x + 0.5) / scale;
      const edge = edgeAt(
        docked ? withoutLeftEdge(px, size) : px,
        (y + 0.5) / scale,
        size,
        size,
        radii
      );
      if (edge.distance <= 0) {
        out[i + 3] = 0;
        return;
      }
      const d = edge.distance;

      const facing = edge.nx * lightX + edge.ny * lightY;
      const lit = facing > 0 ? facing ** 3 : 0.75 * Math.abs(facing) ** 3;
      const strength = base + (peak - base) * lit;
      const falloff = Math.max(0, 1 - d / bezel);
      const soft = glow * lit * falloff ** 3;
      const white = Math.min(1, line(d) * strength + soft);
      // Where the edge runs along the light it splits it: a cold band outside,
      // a violet one inside.
      const along = iris * (1 - Math.abs(facing)) * Math.min(1, falloff * 2);
      const cold = along * Math.exp(-(((d - 2.5) / 2) ** 2));
      const violet = along * Math.exp(-(((d - 6.5) / 2.5) ** 2));
      const red = Math.min(1, white + violet * 0.75);
      const green = Math.min(1, white + cold * 0.85 + violet * 0.3);
      const blue = Math.min(1, white + cold + violet);
      const light = Math.max(red, green, blue);
      // Glass is darker where its edge turns away from the light.
      const dim = shade * falloff ** 2 * (1 - lit) * (1 - light);

      const clear = edgeShare(docked, edge.nx) * (1 - frostAt(d, bezel));
      const milk = frost ? frost[3] * (1 - 0.85 * clear) : 0;
      const under = milk + dim * (1 - milk);
      const alpha = light + under * (1 - light);
      if (alpha <= 0.004) {
        out[i + 3] = 0;
        return;
      }
      const channels = [red, green, blue];
      for (let c = 0; c < 3; c++) {
        const body = frost ? frost[c] * milk * (1 - dim) : 0;
        out[i + c] = (channels[c] * 255 + body * (1 - light)) / alpha;
      }
      out[i + 3] = alpha * 255;
    }
  );
  return image && `url("${image}") ${corner * scale} fill / ${corner}px`;
}

function svgNode(name: string, attributes: Record<string, string | number>) {
  const node = document.createElementNS(SVG_NS, name);
  for (const [key, value] of Object.entries(attributes)) {
    node.setAttribute(key, String(value));
  }
  return node;
}

const bezelOf = ({ width, height, radii }: LensShape) =>
  Math.max(
    6,
    Math.min(MAX_BEZEL, Math.max(...radii), Math.min(width, height) / 2)
  );

/** Small corners mean small padding, so the clear edge must not reach the text. */
const lensBezelOf = ({ width, height, radii }: LensShape): number => {
  const side = isDocked(radii) ? height : Math.min(width, height);
  return Math.max(6, Math.min(MAX_LENS_BEZEL, Math.max(...radii), side / 2));
};

/** Every step in here costs frames, see docs/decisions.md before adding one. */
function buildLens(id: string, shape: LensShape): SVGElement | null {
  const { width, height } = shape;
  const bezel = lensBezelOf(shape);
  const map = lensMap(shape, bezel);
  if (!map) return null;

  const box = { x: 0, y: 0, width, height };
  const filter = svgNode("filter", {
    id,
    ...box,
    filterUnits: "userSpaceOnUse",
    primitiveUnits: "userSpaceOnUse",
    "color-interpolation-filters": "sRGB",
  });
  filter.append(
    svgNode("feImage", {
      ...box,
      href: map,
      result: "map",
      preserveAspectRatio: "none",
    }),
    svgNode("feDisplacementMap", {
      in: "SourceGraphic",
      in2: "map",
      scale: bendAt(0, bezel) * 2,
      xChannelSelector: "R",
      yChannelSelector: "G",
      result: "bent",
    }),
    svgNode("feGaussianBlur", {
      in: "bent",
      stdDeviation: EDGE_SMOOTH,
      result: "smooth",
    }),
    svgNode("feComposite", {
      in: "smooth",
      in2: "map",
      operator: "in",
      result: "edge",
    }),
    svgNode("feGaussianBlur", {
      in: "SourceGraphic",
      stdDeviation: FROST_BLUR,
      result: "frost",
    }),
    svgNode("feComposite", { in: "edge", in2: "frost", operator: "over" })
  );
  return filter;
}

function readShape(element: HTMLElement): LensShape | null {
  const width = element.offsetWidth;
  const height = element.offsetHeight;
  if (width < 12 || height < 12) return null;
  const style = getComputedStyle(element);
  const limit = Math.min(width, height) / 2;
  const radius = (value: string) => Math.min(limit, parseFloat(value) || 0);
  return {
    width,
    height,
    radii: [
      radius(style.borderTopLeftRadius),
      radius(style.borderTopRightRadius),
      radius(style.borderBottomRightRadius),
      radius(style.borderBottomLeftRadius),
    ],
  };
}

const isDarkTheme = () =>
  getComputedStyle(document.documentElement).colorScheme.includes("dark");

/** True where the engine can run SVG filters inside backdrop-filter. */
export const supportsLens = (userAgent: string): boolean =>
  /\bChrome\/\d+/.test(userAgent);

/** Keeps `--rim` and `--lens` of the glass surfaces up to date while enabled. */
export function useLiquidGlass(enabled: boolean): void {
  useEffect(() => {
    if (!enabled) return;
    const canBend = supportsLens(navigator.userAgent);

    const svg = svgNode("svg", { width: 0, height: 0, "aria-hidden": "true" });
    svg.setAttribute("style", "position:absolute;pointer-events:none");
    document.body.append(svg);

    const rims = new Map<string, string | null>();
    const lenses = new Map<string, SVGElement>();
    /** Key of the rim each surface shows now. */
    const shown = new WeakMap<HTMLElement, string>();
    /** Every observed surface with the key of its current lens, if any. */
    const surfaces = new Map<HTMLElement, string>();
    let dark = isDarkTheme();
    let frame = 0;
    let settle = 0;
    let closing = 0;
    let warming = 0;
    let warmedUp = false;
    let dockedKey = "";

    /**
     * The first use of a lens makes the GPU prepare it, which held up the
     * first opening of the sidebar. Let the closed sidebar use it for a moment
     * at startup: only plain background is behind it, so nothing shows.
     */
    const warmUp = (element: HTMLElement, id: string) => {
      element.style.setProperty("backdrop-filter", `url(#${id})`);
      warming = window.setTimeout(
        () => element.style.removeProperty("backdrop-filter"),
        WARM_UP_MS
      );
    };

    const applyRim = (element: HTMLElement, shape: LensShape) => {
      const floating = element.matches(FLOATING_SELECTOR);
      const frost = floating
        ? parseColor(getComputedStyle(element).getPropertyValue("--glass-frost"))
        : null;
      const bezel = floating ? lensBezelOf(shape) : bezelOf(shape);
      const corner = Math.ceil(
        Math.max(floating ? bezel * FROST_END : bezel, ...shape.radii)
      );
      const key = `${shape.radii.join("-")}-${bezel}-${dark}-${frost}`;
      if (shown.get(element) === key) return;
      let rim = rims.get(key);
      if (rim === undefined) {
        rim = rimImage(shape.radii, bezel, corner, dark, frost);
        rims.set(key, rim);
      }
      if (!rim) return;
      element.style.setProperty("--rim", rim);
      shown.set(element, key);
    };

    const applyLens = (element: HTMLElement, shape: LensShape) => {
      const { width, height, radii } = shape;
      const key = `lens-${width}-${height}-${radii.map(Math.round).join("-")}`;
      if (!lenses.has(key)) {
        const filter = buildLens(key, shape);
        if (!filter) return;
        if (lenses.size >= MAX_CACHED_LENSES) dropUnusedLenses();
        svg.append(filter);
        lenses.set(key, filter);
      }
      element.style.setProperty("--lens", `url(#${key})`);
      surfaces.set(element, key);
    };

    const dropUnusedLenses = () => {
      const used = new Set(surfaces.values());
      for (const [key, filter] of lenses) {
        if (!used.has(key) && key !== dockedKey) {
          filter.remove();
          lenses.delete(key);
        }
      }
    };

    /** The lens of the sidebar, ready before it opens for the first time. */
    const dockedLens = (shape: LensShape): SVGElement | null => {
      const width = Math.max(DOCKED_LENS_WIDTH, shape.width);
      const key = `lens-docked-${width}-${shape.height}`;
      let filter = lenses.get(key) ?? null;
      if (!filter) {
        filter = buildLens(key, { ...shape, width });
        if (!filter) return null;
        svg.append(filter);
        lenses.set(key, filter);
      }
      if (dockedKey !== key) {
        dockedKey = key;
        dropUnusedLenses();
      }
      return filter;
    };

    /**
     * The sidebar changes its width while it moves. Its lens only shifts with
     * the right side, so the glass looks the same in every frame, and it stays
     * until the sidebar is closed again.
     */
    const updateDocked = (element: HTMLElement) => {
      const shape = readShape(element);
      if (!shape) return;
      const open = element.dataset.open === "true";
      const floating = open || Boolean(surfaces.get(element));
      window.clearTimeout(closing);
      if (canBend) {
        const filter = dockedLens(shape);
        if (filter && !warmedUp) {
          warmedUp = true;
          warmUp(element, filter.id);
        }
        if (filter && floating) {
          const lensWidth = Number(filter.getAttribute("width"));
          filter.firstElementChild?.setAttribute(
            "x",
            String(shape.width - lensWidth)
          );
          element.style.setProperty("--lens", `url(#${filter.id})`);
          surfaces.set(element, filter.id);
        }
      }
      // The same glass at rest: only the filter is left out, since there is
      // nothing but plain background to bend.
      applyRim(element, shape);
      if (floating && !open) {
        closing = window.setTimeout(() => {
          element.style.removeProperty("--lens");
          surfaces.set(element, "");
          updateDocked(element);
        }, DOCKED_SETTLE_MS);
      }
    };

    const update = (element: HTMLElement) => {
      const shape = readShape(element);
      if (!shape) return;
      applyRim(element, shape);
      if (canBend && element.matches(FLOATING_SELECTOR)) {
        applyLens(element, shape);
      }
    };

    // Runs right after layout, so reading sizes here is free. It also fires
    // once for every newly observed surface, before its first paint.
    const resizes = new ResizeObserver((entries) => {
      let resizing = false;
      for (const { target } of entries) {
        const element = target as HTMLElement;
        if (element.matches(".sidebar")) {
          updateDocked(element);
          continue;
        }
        if (surfaces.get(element)) {
          // The lens does not fit while the size changes: drop it and make a
          // new one when the size settles.
          element.style.removeProperty("--lens");
          surfaces.set(element, "");
          resizing = true;
        } else {
          update(element);
        }
      }
      if (resizing) {
        window.clearTimeout(settle);
        settle = window.setTimeout(
          () =>
            surfaces.forEach((lens, element) => {
              if (!lens && element.matches(".glass-popover")) update(element);
            }),
          RESIZE_SETTLE_MS
        );
      }
    });

    const collect = () => {
      const live = new Set<HTMLElement>();
      document.querySelectorAll<HTMLElement>(GLASS_SELECTOR).forEach((el) => {
        // Glass inside glass is too small for a wide rim: painted edges only.
        if (el.parentElement?.closest(GLASS_SELECTOR)) return;
        live.add(el);
        if (!surfaces.has(el)) {
          surfaces.set(el, "");
          resizes.observe(el);
        }
      });
      for (const el of surfaces.keys()) {
        if (!live.has(el)) {
          resizes.unobserve(el);
          surfaces.delete(el);
        }
      }
    };

    const isElement = (node: Node) => node.nodeType === Node.ELEMENT_NODE;
    const changes = new MutationObserver((records) => {
      // Before the next paint, so the sidebar never shows a frame without it.
      for (const { type, target } of records) {
        if (type === "attributes" && surfaces.has(target as HTMLElement)) {
          updateDocked(target as HTMLElement);
        }
      }
      const relevant = records.some(
        ({ target, addedNodes, removedNodes }) =>
          target !== svg &&
          ([...addedNodes].some(isElement) || [...removedNodes].some(isElement))
      );
      if (!relevant || frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        collect();
      });
    });
    changes.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["data-open"],
    });

    const onTheme = () => {
      const next = isDarkTheme();
      if (next === dark) return;
      dark = next;
      surfaces.forEach((_, element) => {
        const shape = readShape(element);
        if (shape) applyRim(element, shape);
      });
    };
    const theme = new MutationObserver(onTheme);
    theme.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["class", "data-theme"],
    });
    const system = window.matchMedia("(prefers-color-scheme: dark)");
    system.addEventListener("change", onTheme);
    collect();

    return () => {
      changes.disconnect();
      theme.disconnect();
      resizes.disconnect();
      system.removeEventListener("change", onTheme);
      cancelAnimationFrame(frame);
      window.clearTimeout(settle);
      window.clearTimeout(closing);
      window.clearTimeout(warming);
      surfaces.forEach((_, element) => {
        element.style.removeProperty("backdrop-filter");
        element.style.removeProperty("--lens");
        element.style.removeProperty("--rim");
      });
      svg.remove();
    };
  }, [enabled]);
}
