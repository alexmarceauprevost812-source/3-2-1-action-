import { readFile, stat, mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { config } from "./config.js";
import { ToolError } from "./errors.js";

const MIME_BY_EXTENSION: Record<string, string> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".avif": "image/avif",
  ".mp4": "video/mp4",
  ".mov": "video/quicktime",
  ".webm": "video/webm",
  ".m4v": "video/x-m4v",
  ".mpeg": "video/mpeg",
  ".mpg": "video/mpeg",
};

export type MediaKind = "image" | "video";
export type MediaInput = { chemin?: string; url?: string };
export type LoadedMedia = { data: Buffer; mimeType: string; name: string };

export function selectMediaSource(input: MediaInput): MediaInput {
  if (Boolean(input.chemin) === Boolean(input.url)) {
    throw new ToolError("Fournis exactement une source : un chemin local ou une URL HTTPS.");
  }
  return input;
}

export function assertPublicHttps(value: string): URL {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new ToolError("L’URL du média est invalide.");
  }
  const hostname = url.hostname.toLowerCase();
  const privateHost =
    hostname === "localhost" ||
    hostname.endsWith(".local") ||
    hostname === "::1" ||
    hostname.startsWith("127.") ||
    hostname.startsWith("10.") ||
    hostname.startsWith("192.168.") ||
    hostname.startsWith("169.254.") ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(hostname);
  if (url.protocol !== "https:" || privateHost || url.username || url.password) {
    throw new ToolError(
      "L’URL doit être publique, en HTTPS, sans identifiants ni adresse réseau privée.",
    );
  }
  return url;
}

function mimeFromName(name: string, kind: MediaKind): string {
  const mimeType = MIME_BY_EXTENSION[path.extname(name).toLowerCase()];
  if (!mimeType || !mimeType.startsWith(`${kind}/`)) {
    throw new ToolError(
      kind === "image"
        ? "Format d’image non pris en charge. Utilise PNG, JPEG, WebP, GIF ou AVIF."
        : "Format vidéo non pris en charge. Utilise MP4, MOV, WebM, M4V ou MPEG.",
    );
  }
  return mimeType;
}

async function readLocalMedia(filePath: string, kind: MediaKind): Promise<LoadedMedia> {
  if (!path.isAbsolute(filePath)) {
    throw new ToolError("Le chemin du média doit être absolu pour éviter toute ambiguïté.");
  }
  let details;
  try {
    details = await stat(filePath);
  } catch {
    throw new ToolError(`Le fichier est introuvable : ${filePath}`);
  }
  if (!details.isFile()) throw new ToolError("Le chemin indiqué n’est pas un fichier.");
  if (details.size === 0) throw new ToolError("Le fichier multimédia est vide.");
  if (details.size > config.maxMediaBytes) {
    throw new ToolError(
      `Le fichier dépasse la limite de ${Math.floor(config.maxMediaBytes / 1024 / 1024)} Mio.`,
    );
  }
  const mimeType = mimeFromName(filePath, kind);
  return { data: await readFile(filePath), mimeType, name: path.basename(filePath) };
}

async function bufferFromResponse(response: Response): Promise<Buffer> {
  const announced = Number(response.headers.get("content-length") || 0);
  if (announced > config.maxMediaBytes) {
    throw new ToolError("Le média distant dépasse la limite de téléchargement configurée.");
  }
  if (!response.body) return Buffer.from(await response.arrayBuffer());
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > config.maxMediaBytes) {
      await reader.cancel();
      throw new ToolError("Le média distant dépasse la limite de téléchargement configurée.");
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks.map((chunk) => Buffer.from(chunk)));
}

async function downloadMedia(value: string, kind: MediaKind): Promise<LoadedMedia> {
  assertPublicHttps(value);
  let response: Response;
  try {
    response = await fetch(value, {
      signal: AbortSignal.timeout(90_000),
      headers: { "User-Agent": "3-2-1-action/0.1" },
    });
  } catch (error) {
    throw new ToolError("Impossible de télécharger le média distant.", { cause: error });
  }
  if (!response.ok) {
    throw new ToolError(`Le téléchargement a échoué avec le statut HTTP ${response.status}.`);
  }
  assertPublicHttps(response.url || value);
  const data = await bufferFromResponse(response);
  if (data.length === 0) throw new ToolError("Le média téléchargé est vide.");
  const nameFromUrl = path.basename(new URL(response.url || value).pathname) || `media.${kind}`;
  const headerMime = response.headers.get("content-type")?.split(";")[0]?.toLowerCase();
  const mimeType = headerMime?.startsWith(`${kind}/`)
    ? headerMime
    : mimeFromName(nameFromUrl, kind);
  return { data, mimeType, name: nameFromUrl };
}

export async function loadMedia(input: MediaInput, kind: MediaKind): Promise<LoadedMedia> {
  const source = selectMediaSource(input);
  return source.chemin
    ? readLocalMedia(source.chemin, kind)
    : downloadMedia(source.url!, kind);
}

export async function imageSourceUrl(input: MediaInput): Promise<string> {
  const source = selectMediaSource(input);
  if (source.url) {
    assertPublicHttps(source.url);
    return source.url;
  }
  const media = await readLocalMedia(source.chemin!, "image");
  return `data:${media.mimeType};base64,${media.data.toString("base64")}`;
}

export async function saveRemoteMedia(url: string, outputPath: string): Promise<void> {
  assertPublicHttps(url);
  if (!path.isAbsolute(outputPath) || path.extname(outputPath).toLowerCase() !== ".mp4") {
    throw new ToolError("Le chemin de sortie doit être absolu et se terminer par .mp4.");
  }
  const media = await downloadMedia(url, "video");
  await mkdir(path.dirname(outputPath), { recursive: true });
  try {
    await writeFile(outputPath, media.data, { flag: "wx" });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "EEXIST") {
      throw new ToolError("Le fichier de sortie existe déjà ; choisis un nouveau chemin.");
    }
    throw error;
  }
}
