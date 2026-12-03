"use client";

import { ExternalTexture, type WebGLRenderer } from "three";

/**
 * Screen content as a WebGL texture, drawn by the browser itself (Chrome's
 * HTML-in-canvas API, on by default from Chrome 158).
 *
 * The screen's DOM lives inside the scene canvas (`content="drawable"`, each
 * screen root marked `drawable`). Blink lays it out and paints it as usual
 * but never puts it on screen; `texElementSubImage2D` copies that painting
 * into a texture on the GPU (about 0.2 ms for 1600 × 900), and the canvas
 * fires `paint` when a drawable child's painting changes. The texture goes on
 * the monitor as emitted light, so the screen is tone mapped, graded,
 * bloomed, depth-of-fielded and occluded with the rest of the room and can
 * never drift from its bezel.
 *
 * Browsers without the API (Firefox, older Chrome) keep the DOM overlay.
 */

/** The parts of the API this module uses; lib.dom does not type them yet. */
interface DrawableCanvas extends HTMLCanvasElement {
  getElementImageDefaultSize(element: Element): { width: number; height: number };
}
interface ElementGL extends WebGL2RenderingContext {
  texElementSubImage2D(target: GLenum, level: GLint, x: GLint, y: GLint, source: Element): void;
}
interface CanvasPaintEvent extends Event {
  changedElements?: readonly Element[];
}

export function supportsElementTextures(gl: WebGLRenderingContext | WebGL2RenderingContext): boolean {
  return (
    typeof WebGL2RenderingContext !== "undefined" &&
    gl instanceof WebGL2RenderingContext &&
    typeof (gl as Partial<ElementGL>).texElementSubImage2D === "function" &&
    typeof (gl.canvas as Partial<DrawableCanvas>).getElementImageDefaultSize === "function"
  );
}

/**
 * Mark the scene canvas as a host for drawable children and return the box
 * the screens go in (idempotent). The box is fully transparent: the screens'
 * paintings still come out opaque (an ancestor's opacity is not part of an
 * element image), but they stop counting as the page's largest contentful
 * paint, which a screen's full-size content otherwise would.
 */
export function drawableBox(canvas: HTMLCanvasElement): HTMLElement {
  if (canvas.getAttribute("content") !== "drawable") canvas.setAttribute("content", "drawable");
  const existing = canvas.querySelector<HTMLElement>(":scope > [data-screen-box]");
  if (existing) return existing;
  const box = document.createElement("div");
  box.dataset.screenBox = "";
  box.setAttribute("aria-hidden", "true");
  box.style.cssText = "position:absolute;left:0;top:0;width:0;height:0;overflow:visible;opacity:0;pointer-events:none";
  canvas.appendChild(box);
  return box;
}

/** Mip levels for a full chain down to 1 × 1. */
export function mipLevels(width: number, height: number): number {
  return Math.floor(Math.log2(Math.max(1, width, height))) + 1;
}

/**
 * CSS zoom for a screen root so its painting comes out at `scale` texels per
 * design pixel. The painting follows the canvas's own pixel ratio (its
 * backing size over its CSS size), not the display's.
 */
export function textureZoom(scale: number, canvasPixelRatio: number): number {
  const ratio = canvasPixelRatio > 0 ? canvasPixelRatio : 1;
  return Math.round((scale / ratio) * 1e4) / 1e4;
}

/**
 * One element's painting as a mipmapped sRGB texture. Three.js samples it
 * through an ExternalTexture; uploads go through the renderer's state cache
 * so three's idea of what is bound stays true.
 */
export class ElementTexture {
  readonly texture = new ExternalTexture(null);
  /** How many times the painting has been copied in. */
  uploads = 0;
  private glTexture: WebGLTexture | null = null;
  private width = 0;
  private height = 0;

  constructor(
    private readonly renderer: WebGLRenderer,
    public element: HTMLElement,
  ) {}

  /** Copy the element's latest painting in. False when it has none yet. */
  upload(): boolean {
    const gl = this.renderer.getContext() as ElementGL;
    const canvas = gl.canvas as DrawableCanvas;
    if (!this.element.isConnected || !canvas.contains(this.element)) return false;
    let size: { width: number; height: number };
    try {
      size = canvas.getElementImageDefaultSize(this.element);
    } catch {
      return false;
    }
    if (!(size.width >= 1 && size.height >= 1)) return false;
    // The painting can be a fraction of a pixel; the texture is the next whole
    // size up and the UVs cover only the painted part.
    const w = Math.ceil(size.width);
    const h = Math.ceil(size.height);
    const target = !this.glTexture || w !== this.width || h !== this.height ? this.allocate(gl, w, h) : this.glTexture;
    if (this.texture.repeat.x !== size.width / w || this.texture.repeat.y !== size.height / h) {
      this.texture.repeat.set(size.width / w, size.height / h);
    }
    const state = this.renderer.state;
    state.bindTexture(gl.TEXTURE_2D, target);
    // Row 0 at the bottom, as three.js samples (the screens' UVs follow three's convention).
    state.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    state.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    try {
      gl.texElementSubImage2D(gl.TEXTURE_2D, 0, 0, 0, this.element);
    } catch {
      return false;
    }
    gl.generateMipmap(gl.TEXTURE_2D);
    this.uploads++;
    return true;
  }

  dispose(): void {
    if (this.glTexture) this.renderer.getContext().deleteTexture(this.glTexture);
    this.glTexture = null;
    this.texture.sourceTexture = null;
    this.texture.dispose();
  }

  private allocate(gl: WebGL2RenderingContext, w: number, h: number): WebGLTexture {
    if (this.glTexture) gl.deleteTexture(this.glTexture);
    const tex = gl.createTexture();
    this.renderer.state.bindTexture(gl.TEXTURE_2D, tex);
    gl.texStorage2D(gl.TEXTURE_2D, mipLevels(w, h), gl.SRGB8_ALPHA8, w, h);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    const aniso = this.renderer.extensions.get("EXT_texture_filter_anisotropic") as {
      TEXTURE_MAX_ANISOTROPY_EXT: GLenum;
    } | null;
    if (aniso) {
      gl.texParameterf(gl.TEXTURE_2D, aniso.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(8, this.renderer.capabilities.getMaxAnisotropy()));
    }
    this.glTexture = tex;
    this.width = w;
    this.height = h;
    this.texture.sourceTexture = tex;
    return tex;
  }
}

/**
 * One `paint` listener per canvas, handing each changed drawable element to
 * whoever registered it.
 */
const paintRoutes = new WeakMap<HTMLCanvasElement, Map<Element, () => void>>();

export function onElementPaint(canvas: HTMLCanvasElement, element: Element, fn: () => void): () => void {
  let routes = paintRoutes.get(canvas);
  if (!routes) {
    const table = new Map<Element, () => void>();
    canvas.addEventListener("paint", (event) => {
      const changed = (event as CanvasPaintEvent).changedElements;
      if (changed) for (const el of changed) table.get(el)?.();
    });
    paintRoutes.set(canvas, table);
    routes = table;
  }
  routes.set(element, fn);
  const table = routes;
  return () => {
    if (table.get(element) === fn) table.delete(element);
  };
}
