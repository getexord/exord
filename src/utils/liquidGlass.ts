import { useEffect } from "react";

/**
 * Light and refraction for Liquid Glass surfaces.
 *
 * `--rim`: the light on the curved edge. One small image per corner radius,
 * stretched as a border-image, so it fits every size and costs nothing to
 * draw.
 * `--lens`: an SVG filter that bends the backdrop along the edge like a convex
 * lens, made for the exact size of the element. Only layers that float over
 * content get one: elsewhere there is nothing behind the glass to bend, and
 * backdrop filters are the expensive part.
 *
 * Only Chromium (WebView2) can run SVG filters on a backdrop. Elsewhere
 * `--lens` stays unset and glass.css falls back to blur.
 */

const SVG_NS = "http://www.w3.org/2000/svg";
const GLASS_SELECTOR = ".liquid-glass, .glass-popover, .sidebar";
const FLOATING_SELECTOR = '.glass-popover, .sidebar[data-open="true"]';
/** Width of the curved edge in px. The middle of the glass stays flat. */
const MAX_BEZEL = 26;
/** How far the edge bends the backdrop, relative to the bezel width. */
const REFRACTION = 1.5;
const RESIZE_SETTLE_MS = 120;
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

/** Bend strength across the bezel: 1 at the rim, 0 where the glass is flat. */
export function bendAt(distance: number, bezel: number): number {
  const t = Math.min(1, Math.max(0, distance / bezel));
  return 1 - Math.sqrt(1 - (1 - t) ** 2);
}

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

function displacementMap(shape: LensShape, bezel: number): string | null {
  const { width, height, radii } = shape;
  const border = Math.ceil(Math.max(bezel, ...radii));
  return paint(width, height, border, "rgb(128, 128, 128)", (x, y, out, i) => {
    const edge = edgeAt(x + 0.5, y + 0.5, width, height, radii);
    const bend = bendAt(edge.distance, bezel);
    // Sample further inside than the pixel itself: a convex edge pulls the
    // middle of the backdrop outwards.
    out[i] = 127.5 - edge.nx * bend * 127.5;
    out[i + 1] = 127.5 - edge.ny * bend * 127.5;
    out[i + 2] = 128;
    out[i + 3] = 255;
  });
}

/** Light from the top left, its reflection on the bottom right, soft shade. */
function rimImage(
  radii: Radii,
  bezel: number,
  corner: number,
  dark: boolean
): string | null {
  const scale = Math.max(1, window.devicePixelRatio || 1);
  // Four corners and a thin middle that border-image stretches.
  const size = corner * 2 + 4;
  const lightX = -0.55;
  const lightY = -0.835;
  const base = dark ? 0.18 : 0.85;
  const peak = dark ? 0.8 : 1;
  const glow = dark ? 0.1 : 0.45;
  const shade = dark ? 0.25 : 0.05;

  const image = paint(
    Math.round(size * scale),
    Math.round(size * scale),
    Math.ceil(corner * scale),
    "transparent",
    (x, y, out, i) => {
      const edge = edgeAt(
        (x + 0.5) / scale,
        (y + 0.5) / scale,
        size,
        size,
        radii
      );
      const d = edge.distance;
      if (d <= 0 || d > bezel) return;

      const facing = edge.nx * lightX + edge.ny * lightY;
      const lit = facing > 0 ? facing ** 2 : 0.7 * facing ** 2;
      // Crisp line on the rim, then a wide faint glow below it.
      const line = Math.max(0, 1 - Math.abs(d - 0.9) / 1.1);
      const falloff = 1 - d / bezel;
      const light =
        line * (base + (peak - base) * lit) + glow * lit * falloff ** 2.4;
      // Thin dark contour between the rim and the flat middle.
      const dim = shade * falloff ** 2 * (1 - lit) * (1 - line);

      const alpha = Math.min(1, light + dim);
      if (alpha <= 0.004) return;
      const tone = 255 * (light / (light + dim));
      out[i] = tone;
      out[i + 1] = tone;
      out[i + 2] = tone;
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

/** The filter only bends: every further step in it costs frames. */
function buildLens(id: string, shape: LensShape): SVGElement | null {
  const { width, height } = shape;
  const bezel = bezelOf(shape);
  const map = displacementMap(shape, bezel);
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
      scale: bezel * REFRACTION * 2,
      xChannelSelector: "R",
      yChannelSelector: "G",
    })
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
    /** Every observed surface with the key of its current lens, if any. */
    const surfaces = new Map<HTMLElement, string>();
    let dark = isDarkTheme();
    let frame = 0;
    let settle = 0;

    const applyRim = (element: HTMLElement, shape: LensShape) => {
      const bezel = bezelOf(shape);
      const corner = Math.ceil(Math.max(bezel, ...shape.radii));
      const key = `${shape.radii.join("-")}-${bezel}-${dark}`;
      let rim = rims.get(key);
      if (rim === undefined) {
        rim = rimImage(shape.radii, bezel, corner, dark);
        rims.set(key, rim);
      }
      if (rim) element.style.setProperty("--rim", rim);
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
        if (!used.has(key)) {
          filter.remove();
          lenses.delete(key);
        }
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
        if (surfaces.get(element)) {
          // The lens does not fit while the size changes: drop it and make a
          // new one when the size settles.
          element.style.removeProperty("--lens");
          surfaces.set(element, "");
          resizing = true;
        } else if (element.matches(".sidebar")) {
          resizing = true;
          if (!element.style.getPropertyValue("--rim")) update(element);
        } else {
          update(element);
        }
      }
      if (resizing) {
        window.clearTimeout(settle);
        settle = window.setTimeout(
          () =>
            surfaces.forEach((lens, element) => {
              if (!lens && element.matches(FLOATING_SELECTOR)) update(element);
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
    changes.observe(document.body, { childList: true, subtree: true });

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
      surfaces.forEach((_, element) => {
        element.style.removeProperty("--lens");
        element.style.removeProperty("--rim");
      });
      svg.remove();
    };
  }, [enabled]);
}
