// Retouches simples sur une image PNG, sans IA : fond transparent et taille exacte.
// Tout se fait dans Node (bibliothèque pngjs), rien à installer de plus.
import { PNG } from "pngjs";
import { ToolError } from "./errors.js";

export interface ImageBrute {
  largeur: number;
  hauteur: number;
  /** Pixels RGBA, 4 octets par pixel. */
  pixels: Buffer;
}

export function lirePng(data: Buffer): ImageBrute {
  try {
    const png = PNG.sync.read(data);
    return { largeur: png.width, hauteur: png.height, pixels: png.data };
  } catch {
    throw new ToolError("Cette retouche demande une image PNG valide.");
  }
}

export function ecrirePng(image: ImageBrute): Buffer {
  const png = new PNG({ width: image.largeur, height: image.hauteur });
  image.pixels.copy(png.data);
  return PNG.sync.write(png);
}

/**
 * Rend le fond transparent. Le fond est la couleur des 4 coins ; on part des
 * bords et on avance tant que la couleur lui ressemble. Une zone de la même
 * couleur enfermée DANS le sujet (une pupille noire sur fond noir) reste donc
 * intacte. Les pixels de bordure reçoivent une transparence partielle pour un
 * contour doux.
 */
export function fondTransparent(image: ImageBrute, tolerance = 42): ImageBrute {
  const { largeur: L, hauteur: H } = image;
  const px = Buffer.from(image.pixels);
  const coins = [0, L - 1, (H - 1) * L, H * L - 1];
  const fond = [0, 1, 2].map((c) => Math.round(coins.reduce((s, i) => s + px[i * 4 + c]!, 0) / 4));
  const ecart = (i: number) =>
    Math.hypot(px[i * 4]! - fond[0]!, px[i * 4 + 1]! - fond[1]!, px[i * 4 + 2]! - fond[2]!);

  const enleve = new Uint8Array(L * H);
  const pile: number[] = [];
  const essayer = (i: number) => {
    if (!enleve[i] && ecart(i) <= tolerance) {
      enleve[i] = 1;
      pile.push(i);
    }
  };
  for (let x = 0; x < L; x += 1) {
    essayer(x);
    essayer((H - 1) * L + x);
  }
  for (let y = 0; y < H; y += 1) {
    essayer(y * L);
    essayer(y * L + L - 1);
  }
  while (pile.length > 0) {
    const i = pile.pop()!;
    const x = i % L;
    if (x > 0) essayer(i - 1);
    if (x < L - 1) essayer(i + 1);
    if (i >= L) essayer(i - L);
    if (i < L * (H - 1)) essayer(i + L);
  }

  // Contour doux : un pixel gardé qui touche le fond devient en partie transparent
  // s'il ressemble encore un peu au fond.
  const douceur = tolerance * 2.5;
  for (let i = 0; i < L * H; i += 1) {
    if (enleve[i]) {
      px[i * 4 + 3] = 0;
      continue;
    }
    const x = i % L;
    const touche =
      (x > 0 && enleve[i - 1]) || (x < L - 1 && enleve[i + 1]) || (i >= L && enleve[i - L]) || (i < L * (H - 1) && enleve[i + L]);
    if (!touche) continue;
    const e = ecart(i);
    if (e < douceur) {
      const part = Math.max(0, Math.min(1, (e - tolerance) / (douceur - tolerance)));
      px[i * 4 + 3] = Math.round(px[i * 4 + 3]! * (0.35 + 0.65 * part));
    }
  }
  return { largeur: L, hauteur: H, pixels: px };
}

/**
 * Met l'image à la taille exacte demandée. Elle remplit tout le cadre et ce qui
 * dépasse est coupé également des deux côtés (jamais d'image écrasée).
 */
export function redimensionner(image: ImageBrute, largeur: number, hauteur: number): ImageBrute {
  const { largeur: L, hauteur: H, pixels: src } = image;
  if (L === largeur && H === hauteur) return image;
  const echelle = Math.max(largeur / L, hauteur / H);
  // Partie de l'image d'origine qui sera visible.
  const vueL = largeur / echelle;
  const vueH = hauteur / echelle;
  const x0 = (L - vueL) / 2;
  const y0 = (H - vueH) / 2;
  const pas = 1 / echelle; // taille d'un pixel d'arrivée, en pixels d'origine
  const dst = Buffer.alloc(largeur * hauteur * 4);

  for (let y = 0; y < hauteur; y += 1) {
    const sy0 = y0 + y * pas;
    const sy1 = sy0 + pas;
    for (let x = 0; x < largeur; x += 1) {
      const sx0 = x0 + x * pas;
      const sx1 = sx0 + pas;
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;
      let poids = 0;
      if (pas >= 1) {
        // Réduction : moyenne de tous les pixels d'origine couverts (net, sans escalier).
        for (let yy = Math.floor(sy0); yy < Math.ceil(sy1); yy += 1) {
          if (yy < 0 || yy >= H) continue;
          const py = Math.min(sy1, yy + 1) - Math.max(sy0, yy);
          for (let xx = Math.floor(sx0); xx < Math.ceil(sx1); xx += 1) {
            if (xx < 0 || xx >= L) continue;
            const p = py * (Math.min(sx1, xx + 1) - Math.max(sx0, xx));
            const i = (yy * L + xx) * 4;
            const alpha = src[i + 3]! / 255;
            r += src[i]! * alpha * p;
            g += src[i + 1]! * alpha * p;
            b += src[i + 2]! * alpha * p;
            a += alpha * p;
            poids += p;
          }
        }
      } else {
        // Agrandissement : mélange des 4 pixels voisins.
        const cx = Math.max(0, Math.min(L - 1, (sx0 + sx1) / 2 - 0.5));
        const cy = Math.max(0, Math.min(H - 1, (sy0 + sy1) / 2 - 0.5));
        const xa = Math.floor(cx);
        const ya = Math.floor(cy);
        const xb = Math.min(L - 1, xa + 1);
        const yb = Math.min(H - 1, ya + 1);
        const fx = cx - xa;
        const fy = cy - ya;
        for (const [xx, yy, p] of [
          [xa, ya, (1 - fx) * (1 - fy)],
          [xb, ya, fx * (1 - fy)],
          [xa, yb, (1 - fx) * fy],
          [xb, yb, fx * fy],
        ] as Array<[number, number, number]>) {
          const i = (yy * L + xx) * 4;
          const alpha = src[i + 3]! / 255;
          r += src[i]! * alpha * p;
          g += src[i + 1]! * alpha * p;
          b += src[i + 2]! * alpha * p;
          a += alpha * p;
          poids += p;
        }
      }
      const o = (y * largeur + x) * 4;
      if (a > 0 && poids > 0) {
        dst[o] = Math.round(r / a);
        dst[o + 1] = Math.round(g / a);
        dst[o + 2] = Math.round(b / a);
        dst[o + 3] = Math.round((a / poids) * 255);
      }
    }
  }
  return { largeur, hauteur, pixels: dst };
}

/**
 * Taille à laquelle le modèle doit dessiner pour une taille finale donnée :
 * mêmes proportions, environ 1 mégapixel, côtés multiples de 16.
 */
export function tailleDeCalcul(largeur: number, hauteur: number): { largeur: number; hauteur: number } {
  const ratio = Math.max(0.4, Math.min(2.5, largeur / hauteur));
  const h = Math.sqrt((1024 * 1024) / ratio);
  const arrondi = (v: number) => Math.max(512, Math.min(1600, Math.round(v / 16) * 16));
  return { largeur: arrondi(h * ratio), hauteur: arrondi(h) };
}
