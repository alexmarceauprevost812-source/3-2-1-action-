import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  assertPublicHttps,
  imageSourceUrl,
  loadMedia,
  selectMediaSource,
} from "../src/media.js";

describe("sources multimédias", () => {
  it("exige exactement une source", () => {
    expect(() => selectMediaSource({})).toThrow("exactement une source");
    expect(() =>
      selectMediaSource({ chemin: "C:/image.png", url: "https://example.com/image.png" }),
    ).toThrow("exactement une source");
    expect(selectMediaSource({ url: "https://example.com/image.png" })).toEqual({
      url: "https://example.com/image.png",
    });
  });

  it("refuse les URL non publiques ou non HTTPS", () => {
    expect(() => assertPublicHttps("http://example.com/image.png")).toThrow("HTTPS");
    expect(() => assertPublicHttps("https://localhost/image.png")).toThrow("publique");
    expect(() => assertPublicHttps("https://127.0.0.1/image.png")).toThrow("publique");
    expect(assertPublicHttps("https://example.com/image.png").hostname).toBe("example.com");
  });

  it("convertit une image locale en source de données", async () => {
    const directory = await mkdtemp(path.join(tmpdir(), "action-"));
    const file = path.join(directory, "image.png");
    const bytes = Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
      "base64",
    );
    await writeFile(file, bytes);
    const media = await loadMedia({ chemin: file }, "image");
    expect(media.mimeType).toBe("image/png");
    expect(media.data.equals(bytes)).toBe(true);
    const source = await imageSourceUrl({ chemin: file });
    expect(source.startsWith("data:image/png;base64,")).toBe(true);
  });

  it("refuse un chemin local relatif", async () => {
    await expect(loadMedia({ chemin: "image.png" }, "image")).rejects.toThrow("absolu");
  });
});
