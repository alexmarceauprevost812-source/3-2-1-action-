import { describe, expect, it } from "vitest";
import { ecrirePng, fondTransparent, lirePng, redimensionner, tailleDeCalcul, type ImageBrute } from "../src/image-post.js";

/** Carré rouge au centre d'un fond noir, avec un trou noir au milieu du carré. */
function carreRouge(taille = 40): ImageBrute {
  const pixels = Buffer.alloc(taille * taille * 4);
  for (let y = 0; y < taille; y += 1) {
    for (let x = 0; x < taille; x += 1) {
      const i = (y * taille + x) * 4;
      const dansCarre = x >= 10 && x < 30 && y >= 10 && y < 30;
      const dansTrou = x >= 18 && x < 22 && y >= 18 && y < 22;
      pixels[i] = dansCarre && !dansTrou ? 255 : 0;
      pixels[i + 3] = 255;
    }
  }
  return { largeur: taille, hauteur: taille, pixels };
}
const alpha = (im: ImageBrute, x: number, y: number) => im.pixels[(y * im.largeur + x) * 4 + 3];

describe("retouches d’image sans IA", () => {
  it("enlève le fond autour du sujet, mais garde le noir enfermé dans le sujet", () => {
    const r = fondTransparent(carreRouge());
    expect(alpha(r, 0, 0)).toBe(0); // coin : fond enlevé
    expect(alpha(r, 5, 20)).toBe(0); // bord : fond enlevé
    expect(alpha(r, 15, 15)).toBe(255); // sujet rouge gardé
    expect(alpha(r, 20, 20)).toBe(255); // trou noir DANS le sujet : gardé
  });

  it("survit à un aller-retour PNG", () => {
    const r = lirePng(ecrirePng(fondTransparent(carreRouge())));
    expect([r.largeur, r.hauteur]).toEqual([40, 40]);
    expect(alpha(r, 0, 0)).toBe(0);
    expect(alpha(r, 15, 15)).toBe(255);
  });

  it("réduit à la taille exacte sans salir les bords transparents", () => {
    const r = redimensionner(fondTransparent(carreRouge()), 20, 20);
    expect([r.largeur, r.hauteur]).toEqual([20, 20]);
    expect(alpha(r, 0, 0)).toBe(0);
    const centre = (7 * 20 + 7) * 4;
    expect([r.pixels[centre], r.pixels[centre + 1], r.pixels[centre + 3]]).toEqual([255, 0, 255]);
  });

  it("remplit le cadre et coupe ce qui dépasse quand les proportions changent", () => {
    const r = redimensionner(carreRouge(), 40, 20); // garde la bande du milieu
    expect([r.largeur, r.hauteur]).toEqual([40, 20]);
    expect(r.pixels[(10 * 40 + 15) * 4]).toBe(255); // le carré rouge est toujours là
    const grand = redimensionner(carreRouge(), 80, 80);
    expect(grand.pixels[(30 * 80 + 30) * 4]).toBe(255);
  });

  it("choisit une taille de calcul d’environ 1 mégapixel, multiple de 16", () => {
    expect(tailleDeCalcul(256, 256)).toEqual({ largeur: 1024, hauteur: 1024 });
    const large = tailleDeCalcul(1920, 1080);
    expect(large.largeur % 16).toBe(0);
    expect(large.hauteur % 16).toBe(0);
    expect(large.largeur / large.hauteur).toBeCloseTo(16 / 9, 1);
  });
});
