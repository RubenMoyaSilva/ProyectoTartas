// Persistencia en ficheros JSON dentro de data/: sin base de datos.
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { DATA, FOTOS, VIDEOS } from "./rutas.mjs";

function leer(file, def) {
  try {
    return JSON.parse(readFileSync(file, "utf8"));
  } catch {
    return def;
  }
}

function guardar(file, value) {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(`${file}.tmp`, JSON.stringify(value, null, 2), "utf8");
  renameSync(`${file}.tmp`, file);
}

// ------------------------------------------------------------------ ajustes
export const AJUSTES_DEF = {
  geminiKey: "",
  proveedorGuion: "auto", // auto | claude | gemini
  modeloTexto: "gemini-3.5-flash,gemini-flash-latest",
  modeloVoz: "gemini-3.8-flash-tts,gemini-3.8-flash-lite-tts",
  modeloImagen: "gemini-3.1-flash-image",
  vozChico: "es-es-assistant-3",
  vozChica: "es-es-commercial-7",
};
const AJUSTES = () => join(DATA, "ajustes.json");
export const ajustes = () => ({ ...AJUSTES_DEF, ...leer(AJUSTES(), {}) });
export const guardarAjustes = (a) => guardar(AJUSTES(), { ...ajustes(), ...a });

// ------------------------------------------------------------------ tienda
export const TIENDA_DEF = {
  nombre: "Dulce Studio",
  eslogan: "Tartas de queso hechas con cariño",
  descripcion: "Pastelería artesana especializada en tartas de queso.",
  contacto: "@tupasteleria",
  tono: "Cercano, goloso y con buen rollo. Tutea.",
  info: "",
  colores: { principal: "#C8466B", fondo: "#FFF4E8", texto: "#3B2418" },
  logo: "",
  musica: "",
  productos: [
    { id: "clasica", nombre: "Tarta de queso clásica", categoria: "Tartas de queso", descripcion: "Cremosa por dentro y tostada por arriba.", precio: "", fotos: [] },
    { id: "pistacho", nombre: "Tarta de queso con pistacho", categoria: "Tartas de queso", descripcion: "Con crema de pistacho por encima.", precio: "", fotos: [] },
    { id: "lotus", nombre: "Tarta de queso Lotus", categoria: "Tartas de queso", descripcion: "Con galleta y crema Lotus.", precio: "", fotos: [] },
  ],
};
const TIENDA = () => join(DATA, "tienda.json");
export function tienda() {
  const t = leer(TIENDA(), {});
  return { ...TIENDA_DEF, ...t, colores: { ...TIENDA_DEF.colores, ...t.colores } };
}

const texto = (v, max) => String(v ?? "").trim().slice(0, max);
const color = (v, def) => (/^#[0-9a-f]{6}$/i.test(v ?? "") ? v : def);
/** Nombre de fichero generado por nosotros (nunca una ruta). */
export const esFichero = (v) => typeof v === "string" && /^[a-z0-9-]{8,60}\.(jpg|png|mp3)$/.test(v) && existsSync(join(FOTOS, v));

export function guardarTienda(t) {
  const ids = new Set();
  const productos = (Array.isArray(t.productos) ? t.productos : []).slice(0, 100).flatMap((p) => {
    const nombre = texto(p.nombre, 80);
    if (!nombre) return [];
    let id = /^[\w-]{1,40}$/.test(p.id ?? "") ? p.id : "p";
    while (ids.has(id)) id = `${id}-${Math.random().toString(36).slice(2, 6)}`;
    ids.add(id);
    return [{ id, nombre, categoria: texto(p.categoria, 60), descripcion: texto(p.descripcion, 400), precio: texto(p.precio, 30), fotos: (p.fotos ?? []).filter(esFichero).slice(0, 8) }];
  });
  const limpia = {
    nombre: texto(t.nombre, 60) || TIENDA_DEF.nombre,
    eslogan: texto(t.eslogan, 100),
    descripcion: texto(t.descripcion, 600),
    contacto: texto(t.contacto, 60),
    tono: texto(t.tono, 200),
    info: texto(t.info, 2000),
    colores: {
      principal: color(t.colores?.principal, TIENDA_DEF.colores.principal),
      fondo: color(t.colores?.fondo, TIENDA_DEF.colores.fondo),
      texto: color(t.colores?.texto, TIENDA_DEF.colores.texto),
    },
    logo: esFichero(t.logo) ? t.logo : "",
    musica: esFichero(t.musica) ? t.musica : "",
    productos,
  };
  guardar(TIENDA(), limpia);
  return limpia;
}

// ------------------------------------------------------------------ memoria (lo que enseñan las decisiones)
const MEMORIA = () => join(DATA, "memoria.json");
export const memoria = () => leer(MEMORIA(), []);
export const recordar = (m) => guardar(MEMORIA(), [{ ts: new Date().toISOString(), ...m }, ...memoria()].slice(0, 80));
export const olvidar = (filtro) => guardar(MEMORIA(), memoria().filter((m) => !filtro(m)));

// ------------------------------------------------------------------ vídeos
export const esIdVideo = (id) => /^[a-z0-9-]{8,40}$/.test(id ?? "");
export const carpetaVideo = (id) => join(VIDEOS, id);
export const rutaVideo = (id) => join(VIDEOS, id, "video.mp4");

export function listarVideos() {
  if (!existsSync(VIDEOS)) return [];
  return readdirSync(VIDEOS)
    .map((id) => leer(join(VIDEOS, id, "info.json"), null))
    .filter(Boolean)
    .sort((a, b) => b.creado.localeCompare(a.creado));
}
export const leerVideo = (id) => (esIdVideo(id) ? leer(join(VIDEOS, id, "info.json"), null) : null);
export const guardarVideo = (v) => guardar(join(VIDEOS, v.id, "info.json"), v);
export function borrarVideo(id) {
  if (esIdVideo(id)) rmSync(carpetaVideo(id), { recursive: true, force: true });
}
