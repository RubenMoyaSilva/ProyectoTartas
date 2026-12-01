import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
/** Todo lo propio de este PC (claves, tienda, fotos, vídeos). No va a Git. */
export const DATA = process.env.DULCE_DATA ? resolve(process.env.DULCE_DATA) : join(ROOT, "data");
export const FOTOS = join(DATA, "fotos");
export const VIDEOS = join(DATA, "videos");
export const TRABAJO = join(DATA, "tmp");
