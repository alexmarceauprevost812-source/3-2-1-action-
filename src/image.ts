// Créer une image à partir d'une phrase, sur la carte graphique de l'utilisateur.
// Modèle par défaut : Z-Image-Turbo (Tongyi-MAI / Alibaba, licence Apache 2.0), via ComfyUI.
import { randomInt, randomUUID } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { config } from "./config.js";
import { ToolError } from "./errors.js";
import { ecrirePng, fondTransparent, lirePng, redimensionner, tailleDeCalcul } from "./image-post.js";
import { comfy, fillWorkflow, removeUpload, uploadImage } from "./local.js";

export type FormatImage = "carre" | "vertical" | "horizontal";

/** Tailles pour Z-Image-Turbo (multiples de 16, environ 1 mégapixel). */
export const TAILLES_IMAGE: Record<FormatImage, { largeur: number; hauteur: number }> = {
  carre: { largeur: 1024, hauteur: 1024 },
  vertical: { largeur: 768, hauteur: 1344 },
  horizontal: { largeur: 1344, hauteur: 768 },
};

export interface OptionsImage {
  /** Taille finale exacte (les deux ensemble). */
  largeur?: number;
  hauteur?: number;
  /** Enlève le fond uni autour du sujet. */
  fond_transparent?: boolean;
  /** Combien d'essais (1 à 4), chacun avec une graine différente. */
  nombre?: number;
}

export interface CreerImageInput extends OptionsImage {
  prompt: string;
  format?: FormatImage;
  graine?: number;
  output_path?: string;
}

export interface RetoucherImageInput extends OptionsImage {
  image_path: string;
  prompt: string;
  /** 0.5 = presque pareil, 0.75 = changement visible (défaut), 0.9 = grand changement. */
  force?: number;
  graine?: number;
  output_path?: string;
}

type Fichier = { filename: string; subfolder?: string; type?: string };

const EXT_IMAGES = [".png", ".jpg", ".jpeg", ".webp"];

export function trouverImage(outputs: Record<string, Record<string, unknown>>): Fichier | null {
  for (const sortie of Object.values(outputs ?? {})) {
    for (const liste of Object.values(sortie ?? {})) {
      if (!Array.isArray(liste)) continue;
      for (const f of liste as Fichier[]) {
        if (
          f && typeof f.filename === "string" && f.type !== "temp" &&
          EXT_IMAGES.includes(path.extname(f.filename).toLowerCase())
        ) {
          return f;
        }
      }
    }
  }
  return null;
}

async function chargerWorkflow(fichier: string, marqueurs: string[]): Promise<Record<string, unknown>> {
  let texte: string;
  try {
    texte = await readFile(fichier, "utf8");
  } catch {
    throw new ToolError(`Workflow d’image introuvable : ${fichier}. Voir workflows/README.md, section « Créer une image ».`);
  }
  for (const marqueur of marqueurs) {
    if (!texte.includes(marqueur)) {
      throw new ToolError(`Le workflow ${path.basename(fichier)} doit contenir le marqueur ${marqueur}.`);
    }
  }
  return JSON.parse(texte) as Record<string, unknown>;
}

/** Envoie un workflow à ComfyUI, attend l'image et la rapporte. */
async function calculer(workflow: unknown): Promise<{ data: Buffer; ext: string }> {
  const envoi = await comfy("/prompt", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ prompt: workflow, client_id: "3-2-1-action" }),
  });
  if (!envoi.ok) {
    const detail = (await envoi.text()).slice(0, 400);
    throw new ToolError(
      `ComfyUI a refusé le workflow d’image (HTTP ${envoi.status}). Les modèles de Z-Image-Turbo sont-ils téléchargés ? ${detail}`,
    );
  }
  const { prompt_id: id } = (await envoi.json()) as { prompt_id?: string };
  if (!id) throw new ToolError("ComfyUI n’a pas renvoyé de numéro de tâche.");

  const limite = Date.now() + config.comfyTimeoutMs;
  let fichier: Fichier | null = null;
  while (Date.now() < limite) {
    const r = await comfy(`/history/${encodeURIComponent(id)}`);
    if (r.ok) {
      const historique = (await r.json()) as Record<
        string,
        { status?: { status_str?: string }; outputs?: Record<string, Record<string, unknown>> }
      >;
      const entree = historique[id];
      if (entree?.status?.status_str === "error") {
        throw new ToolError("ComfyUI a échoué pendant la création de l’image. Regarde la fenêtre de ComfyUI pour le détail.");
      }
      if (entree?.outputs && Object.keys(entree.outputs).length > 0) {
        fichier = trouverImage(entree.outputs);
        if (!fichier) throw new ToolError("Le workflow est terminé mais n’a produit aucune image (ajoute un nœud SaveImage).");
        break;
      }
    }
    await new Promise((ok) => setTimeout(ok, config.comfyPollMs));
  }
  if (!fichier) throw new ToolError("L’image n’était pas prête à temps. Augmente COMFYUI_TIMEOUT_MIN.");

  const params = new URLSearchParams({
    filename: fichier.filename,
    subfolder: fichier.subfolder ?? "",
    type: fichier.type ?? "output",
  });
  const telechargement = await comfy(`/view?${params}`);
  if (!telechargement.ok) throw new ToolError(`Impossible de récupérer l’image (HTTP ${telechargement.status}).`);
  return {
    data: Buffer.from(await telechargement.arrayBuffer()),
    ext: path.extname(fichier.filename).toLowerCase() || ".png",
  };
}

const mime = (ext: string) => (ext === ".jpg" || ext === ".jpeg" ? "image/jpeg" : ext === ".webp" ? "image/webp" : "image/png");

function verifierOptions(o: OptionsImage & { output_path?: string }) {
  if (o.output_path && !path.isAbsolute(o.output_path)) throw new ToolError("output_path doit être un chemin absolu.");
  if ((o.largeur === undefined) !== (o.hauteur === undefined)) {
    throw new ToolError("Donne largeur ET hauteur ensemble (ou aucune des deux).");
  }
  const nombre = o.nombre ?? 1;
  if (!Number.isInteger(nombre) || nombre < 1 || nombre > 4) throw new ToolError("nombre doit être entre 1 et 4.");
  return nombre;
}

/** Fond transparent puis taille exacte, si demandés. */
function finir(brut: { data: Buffer; ext: string }, o: OptionsImage): { data: Buffer; ext: string; largeur?: number; hauteur?: number } {
  if (!o.fond_transparent && o.largeur === undefined) return brut;
  if (brut.ext !== ".png") {
    throw new ToolError("Le fond transparent et la taille exacte demandent un workflow qui enregistre en PNG.");
  }
  let image = lirePng(brut.data);
  if (o.fond_transparent) image = fondTransparent(image);
  if (o.largeur !== undefined && o.hauteur !== undefined) image = redimensionner(image, o.largeur, o.hauteur);
  return { data: ecrirePng(image), ext: ".png", largeur: image.largeur, hauteur: image.hauteur };
}

async function enregistrer(data: Buffer, ext: string, prefixe: string, cible: string | undefined, rang: number, total: number) {
  let savedPath: string;
  if (cible) {
    // Plusieurs essais vers un seul chemin : image.png, image-2.png, image-3.png…
    const fin = path.extname(cible);
    savedPath = rang === 0 ? cible : `${cible.slice(0, cible.length - fin.length)}-${rang + 1}${fin}`;
  } else {
    savedPath = path.join(
      config.outputDir,
      `${prefixe}-${new Date().toISOString().replace(/[:.]/g, "-").slice(0, 23)}-${randomUUID().slice(0, 8)}${total > 1 ? `-${rang + 1}` : ""}${ext}`,
    );
  }
  await mkdir(path.dirname(savedPath), { recursive: true });
  try {
    await writeFile(savedPath, data, { flag: "wx" });
  } catch (erreur) {
    if ((erreur as NodeJS.ErrnoException).code === "EEXIST") {
      throw new ToolError("Le fichier de sortie existe déjà ; choisis un nouveau chemin.");
    }
    throw erreur;
  }
  return savedPath;
}

interface Plan {
  prefixe: string;
  moteur: string;
  graine: number;
  nombre: number;
  /** Taille à laquelle le modèle dessine. */
  calcul: { largeur: number; hauteur: number };
  fabriquer: (graine: number) => unknown;
  conseil: string;
}

/** Calcule 1 à 4 essais l'un après l'autre et prépare la réponse. */
async function produire(plan: Plan, o: OptionsImage & { output_path?: string }) {
  const debut = Date.now();
  const images: Array<{ data: Buffer; mimeType: string; savedPath: string; graine: number }> = [];
  let largeur = plan.calcul.largeur;
  let hauteur = plan.calcul.hauteur;
  for (let rang = 0; rang < plan.nombre; rang += 1) {
    const graine = (plan.graine + rang) % 2 ** 31;
    const fini = finir(await calculer(plan.fabriquer(graine)), o);
    largeur = fini.largeur ?? largeur;
    hauteur = fini.hauteur ?? hauteur;
    const savedPath = await enregistrer(fini.data, fini.ext, plan.prefixe, o.output_path, rang, plan.nombre);
    images.push({ data: fini.data, mimeType: mime(fini.ext), savedPath, graine });
  }
  const secondes = Math.round((Date.now() - debut) / 1000);
  const premiere = images[0]!;
  return {
    // La première image, comme avant, pour ne rien briser chez ceux qui utilisent déjà l'outil.
    data: premiere.data,
    mimeType: premiere.mimeType,
    savedPath: premiere.savedPath,
    images,
    info: {
      statut: "termine",
      moteur: plan.moteur,
      fichier_local: premiere.savedPath,
      ...(images.length > 1
        ? { essais: images.map((i) => ({ fichier_local: i.savedPath, graine: i.graine })) }
        : {}),
      largeur,
      hauteur,
      graine: plan.graine,
      ...(o.fond_transparent ? { fond: "transparent" } : {}),
      temps_generation_secondes: secondes,
      ...(secondes / images.length > 45
        ? { note: "Le premier appel charge le modèle en mémoire, c’est plus long. Les suivants prennent environ 15 à 20 secondes." }
        : {}),
      cout: "0 $ — calculé par ta propre carte graphique",
      conseil: plan.conseil,
    },
  };
}

export async function creerImage(input: CreerImageInput) {
  const prompt = input.prompt?.trim();
  if (!prompt) throw new ToolError("Décris l’image à créer (prompt).");
  const nombre = verifierOptions(input);
  const calcul =
    input.largeur !== undefined && input.hauteur !== undefined
      ? tailleDeCalcul(input.largeur, input.hauteur)
      : TAILLES_IMAGE[input.format ?? "carre"];
  const modele = await chargerWorkflow(config.comfyWorkflowImage, ["__PROMPT__"]);
  return produire(
    {
      prefixe: "image",
      moteur: "local (ComfyUI, Z-Image-Turbo)",
      graine: input.graine ?? randomInt(0, 2 ** 31),
      nombre,
      calcul,
      fabriquer: (graine) =>
        fillWorkflow(modele, { __PROMPT__: prompt, __LARGEUR__: calcul.largeur, __HAUTEUR__: calcul.hauteur, __SEED__: graine }),
      conseil:
        "Pour l’animer : animer_image ou lancer_animation avec image_path = fichier_local. Pour la changer un peu : retoucher_image.",
    },
    input,
  );
}

/** Repart d'une image existante et la redessine en partie (même modèle, même carte graphique). */
export async function retoucherImage(input: RetoucherImageInput) {
  const prompt = input.prompt?.trim();
  if (!prompt) throw new ToolError("Décris l’image voulue (prompt) : le sujet au complet, avec ce qui doit changer.");
  if (!input.image_path || !path.isAbsolute(input.image_path)) throw new ToolError("image_path doit être un chemin absolu.");
  const nombre = verifierOptions(input);
  const force = input.force ?? 0.75;
  if (!(force >= 0.1 && force <= 1)) throw new ToolError("force doit être entre 0.1 et 1.");

  // Mêmes proportions que l'image de départ (ou que la taille finale demandée).
  let calcul = TAILLES_IMAGE.carre;
  if (input.largeur !== undefined && input.hauteur !== undefined) {
    calcul = tailleDeCalcul(input.largeur, input.hauteur);
  } else if (input.image_path.toLowerCase().endsWith(".png")) {
    const source = lirePng(await readFile(input.image_path).catch(() => {
      throw new ToolError(`Image introuvable : ${input.image_path}`);
    }));
    calcul = tailleDeCalcul(source.largeur, source.hauteur);
  }

  const modele = await chargerWorkflow(config.comfyWorkflowRetouche, ["__PROMPT__", "__IMAGE__"]);
  const televersee = await uploadImage({ chemin: input.image_path });
  try {
    return await produire(
      {
        prefixe: "retouche",
        moteur: "local (ComfyUI, Z-Image-Turbo, à partir d’une image)",
        graine: input.graine ?? randomInt(0, 2 ** 31),
        nombre,
        calcul,
        fabriquer: (graine) =>
          fillWorkflow(modele, {
            __PROMPT__: prompt,
            __IMAGE__: televersee,
            __LARGEUR__: calcul.largeur,
            __HAUTEUR__: calcul.hauteur,
            __FORCE__: force,
            __SEED__: graine,
          }),
        conseil:
          "Pas assez changé ? Monte force (0.9). Trop changé ? Baisse-la (0.6). Demande 2 à 4 essais avec nombre pour choisir. La retouche redessine toute l’image : de petits détails peuvent bouger.",
      },
      input,
    );
  } finally {
    await removeUpload(televersee);
  }
}
