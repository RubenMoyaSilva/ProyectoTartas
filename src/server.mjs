// Panel local. Solo escucha en este PC. En las redes solo se publica cuando se pulsa «Publicar» en un vídeo aprobado.
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { createReadStream, existsSync, statSync } from "node:fs";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { ajustes, borrarVideo, esFichero, esIdVideo, guardarAjustes, guardarTienda, guardarVideo, leerVideo, listarVideos, memoria, olvidar, recordar, rutaVideo, tienda } from "./almacen.mjs";
import { limpiarEncargo, OPCIONES, sugerir } from "./guion.mjs";
import { claudeEstado, conectarClaude, desconectarClaude, olvidarEstadoClaude, probarClaveGemini } from "./ia.mjs";
import { FOTOS, ROOT, TRABAJO } from "./rutas.mjs";
import { conectar, desconectar, elegirPagina, estadoRedes, guardarApp, publicar, revisarInterrumpidas } from "./redes.mjs";
import { producir } from "./video.mjs";

class HttpErr extends Error {
  constructor(code, msg) {
    super(msg);
    this.code = code;
  }
}

// ------------------------------------------------------------------ cola de trabajos (un render a la vez)
const trabajos = [];
let cola = Promise.resolve();

function encargar(titulo, datos) {
  const trabajo = { id: randomUUID(), titulo, estado: "en cola", detalle: "", progreso: 0 };
  trabajos.unshift(trabajo);
  trabajos.length = Math.min(trabajos.length, 20);
  cola = cola.then(async () => {
    trabajo.estado = "generando";
    try {
      const info = await producir({
        id: randomUUID(),
        tienda: tienda(),
        ajustes: ajustes(),
        ...datos,
        paso: (detalle, pct) => {
          trabajo.detalle = detalle;
          trabajo.progreso = Math.max(trabajo.progreso, Math.round(pct));
        },
      });
      Object.assign(trabajo, { estado: "listo", progreso: 100, detalle: "Listo en «Mis vídeos»", videoId: info.id });
    } catch (err) {
      console.error(err);
      Object.assign(trabajo, { estado: "error", detalle: err.message.slice(0, 600) });
    }
  });
  return trabajo;
}

// ------------------------------------------------------------------ revisar (aprobar / rechazar, todo en el navegador)
export const MAX_INTENTOS = 5;

async function decidir({ id, decision, motivo, rehacer }) {
  const v = leerVideo(id);
  if (!v) throw new HttpErr(404, "Ese vídeo ya no existe");
  if ((v.estado ?? "revision") !== "revision") throw new HttpErr(409, "Ese vídeo ya está decidido");
  if (!["aprobar", "rechazar"].includes(decision)) throw new HttpErr(400, "Decisión no válida");
  const texto = String(motivo ?? "").trim().slice(0, 1000);
  const aprobado = decision === "aprobar";
  if (!aprobado && !texto) throw new HttpErr(400, "Escribe el motivo del rechazo: la IA aprende de él");
  const intento = (v.intento ?? 1) + 1;
  const otraVez = !aprobado && rehacer === true && intento <= MAX_INTENTOS;
  // Antes de dar nada por rechazado: si no se puede rehacer, el vídeo sigue en revisión.
  if (otraVez) await exigirListo();
  guardarVideo({ ...v, estado: aprobado ? "aprobado" : "rechazado", motivo: texto });
  recordar({ decision: aprobado ? "aprobado" : "rechazado", titulo: v.titulo, tipo: v.encargo.tipo, motivo: texto, videoId: v.id });
  if (otraVez) {
    const encargo = limpiarEncargo(v.encargo, tienda());
    return { trabajo: encargar(`${v.titulo} (intento ${intento})`, { encargo, anterior: v.guion, cambios: [...v.cambios, texto], intento }) };
  }
  return { aviso: !aprobado && rehacer === true ? `Rechazo guardado. No se rehace: ya van ${MAX_INTENTOS} intentos.` : "" };
}

// ------------------------------------------------------------------ comprobaciones y subidas
async function requisitos() {
  const a = ajustes();
  const claude = await claudeEstado();
  const gemini = !!a.geminiKey;
  const guion = a.proveedorGuion === "gemini" ? gemini : a.proveedorGuion === "claude" ? claude.conectado : claude.conectado || gemini;
  return { claude, gemini, geminiFinal: a.geminiKey.slice(-4), proveedorGuion: a.proveedorGuion, guion, voz: gemini };
}

async function exigirListo(necesitaVoz = true) {
  const r = await requisitos();
  if (necesitaVoz && !r.voz) throw new HttpErr(400, "Falta la clave de Google Gemini para las voces: ponla en Ajustes.");
  if (!r.guion) throw new HttpErr(400, "No hay IA para el guion: conecta Claude o pon la clave de Gemini en Ajustes.");
}

const FIRMAS = {
  jpg: (b) => b[0] === 0xff && b[1] === 0xd8,
  png: (b) => b.subarray(0, 4).toString("hex") === "89504e47",
  mp3: (b) => b.subarray(0, 3).toString("ascii") === "ID3" || (b[0] === 0xff && (b[1] & 0xe0) === 0xe0),
};

async function subir({ tipo, datos }) {
  const buf = Buffer.from(String(datos ?? ""), "base64");
  if (!FIRMAS[tipo]?.(buf)) throw new HttpErr(400, "Ese archivo no es válido (fotos JPG/PNG, música MP3)");
  const file = `${randomUUID()}.${tipo}`;
  await mkdir(FOTOS, { recursive: true });
  await writeFile(join(FOTOS, file), buf);
  return { file };
}

const malaPeticion = (err) => {
  throw new HttpErr(400, err.message);
};
function deRedes(accion) {
  try {
    accion();
  } catch (err) {
    malaPeticion(err);
  }
  return estadoRedes();
}

// ------------------------------------------------------------------ rutas
const GET = {
  "/api/inicio": async () => ({ opciones: OPCIONES, tienda: tienda(), estado: await requisitos(), ajustes: ajustesPublicos() }),
  "/api/estado": requisitos,
  "/api/trabajos": async () => ({ trabajos }),
  "/api/videos": async () => ({ videos: listarVideos().map((v) => ({ ...v, estado: v.estado ?? "revision", intento: v.intento ?? 1 })), maxIntentos: MAX_INTENTOS }),
  "/api/memoria": async () => ({ items: memoria() }),
  "/api/redes": async () => estadoRedes(),
};

function ajustesPublicos() {
  const { geminiKey: _clave, ...resto } = ajustes();
  return resto;
}

const POST = {
  "/api/crear": async (b) => {
    await exigirListo();
    const encargo = limpiarEncargo(b.encargo ?? {}, tienda());
    return encargar(encargo.tema || encargo.tipo, { encargo });
  },
  "/api/sugerir": async (b) => {
    await exigirListo(false);
    return sugerir(ajustes(), limpiarEncargo(b.encargo ?? {}, tienda()), tienda(), memoria());
  },
  "/api/decidir": decidir,
  "/api/redes/app": async (b) => deRedes(() => guardarApp(b.proveedor, b)),
  "/api/redes/conectar": async (b) => {
    const { url } = await conectar(b.proveedor).catch(malaPeticion);
    return { url, ...estadoRedes() };
  },
  "/api/redes/desconectar": async (b) => deRedes(() => desconectar(b.proveedor)),
  "/api/redes/pagina": async (b) => deRedes(() => elegirPagina(b.id)),
  "/api/publicar": async (b) =>
    deRedes(() => {
      publicar(b.id, b.redes).catch((err) => console.error(err));
    }),
  "/api/deshacer": async (b) => {
    const v = leerVideo(b.id);
    if (v?.estado !== "aprobado") throw new HttpErr(409, "Ese vídeo no está aprobado");
    if (Object.values(v.publicaciones ?? {}).some((p) => p.estado !== "error")) throw new HttpErr(409, "Ya se ha enviado a alguna red: no se puede deshacer");
    guardarVideo({ ...v, estado: "revision" });
    olvidar((m) => m.videoId === v.id && m.decision === "aprobado");
    return { ok: true };
  },
  "/api/memoria/borrar": async (b) => {
    olvidar((m) => m.ts === b.ts);
    return { ok: true };
  },
  "/api/borrar": async (b) => {
    if (Object.values(leerVideo(b.id)?.publicaciones ?? {}).some((p) => p.estado === "publicando")) throw new HttpErr(409, "Se está publicando: espera a que termine");
    borrarVideo(b.id);
    return { ok: true };
  },
  "/api/tienda": async (b) => guardarTienda(b),
  "/api/subir": subir,
  "/api/ajustes": async (b) => {
    const nuevo = {};
    if (typeof b.geminiKey === "string" && b.geminiKey.trim()) {
      const key = b.geminiKey.trim();
      await probarClaveGemini(key).catch((err) => {
        throw new HttpErr(400, err.message);
      });
      nuevo.geminiKey = key;
    }
    if (b.borrarClave === true) nuevo.geminiKey = "";
    if (["auto", "claude", "gemini"].includes(b.proveedorGuion)) nuevo.proveedorGuion = b.proveedorGuion;
    for (const k of ["modeloTexto", "modeloVoz", "modeloImagen", "vozChico", "vozChica"]) {
      if (typeof b[k] === "string" && /^[\w.,\- ]{2,200}$/.test(b[k].trim())) nuevo[k] = b[k].trim();
    }
    guardarAjustes(nuevo);
    return { estado: await requisitos(), ajustes: ajustesPublicos() };
  },
  "/api/claude/conectar": async () => {
    conectarClaude();
    return { ok: true };
  },
  "/api/claude/comprobar": async () => {
    olvidarEstadoClaude();
    return requisitos();
  },
  "/api/claude/desconectar": async () => {
    await desconectarClaude();
    return requisitos();
  },
};

async function leerCuerpo(req) {
  const trozos = [];
  let largo = 0;
  for await (const c of req) {
    largo += c.length;
    if (largo > 20_000_000) throw new HttpErr(413, "El archivo es demasiado grande (máximo 14 MB)");
    trozos.push(c);
  }
  try {
    return JSON.parse(Buffer.concat(trozos).toString("utf8") || "{}") ?? {};
  } catch {
    throw new HttpErr(400, "Petición no válida");
  }
}

/** Con soporte de Range para poder moverse por el vídeo. */
function servirFichero(req, res, path, type, extra = {}) {
  const size = statSync(path).size;
  const m = /bytes=(\d*)-(\d*)/.exec(req.headers.range ?? "");
  const start = m?.[1] ? Number(m[1]) : 0;
  const end = m?.[2] ? Math.min(Number(m[2]), size - 1) : size - 1;
  if (m && (start > end || start >= size)) {
    res.writeHead(416, { "Content-Range": `bytes */${size}` });
    return res.end();
  }
  res.writeHead(m ? 206 : 200, {
    "Content-Type": type,
    "Accept-Ranges": "bytes",
    "Content-Length": end - start + 1,
    ...(m ? { "Content-Range": `bytes ${start}-${end}/${size}` } : {}),
    ...extra,
  });
  createReadStream(path, { start, end }).pipe(res);
}

export function crearServidor() {
  return createServer(async (req, res) => {
    const enviar = (code, o) => {
      res.writeHead(code, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
      res.end(JSON.stringify(o));
    };
    try {
      // Solo el navegador de este PC: ni webs externas ni DNS rebinding pueden usar el panel (ni la clave).
      const local = /^(localhost|127\.0\.0\.1)(:\d+)?$/;
      if (!local.test(req.headers.host ?? "")) throw new HttpErr(403, "host no permitido");
      const origin = req.headers.origin;
      if (origin && !local.test(origin.replace(/^http:\/\//, ""))) throw new HttpErr(403, "origen no permitido");
      const url = new URL(req.url, "http://x");

      if (req.method === "GET") {
        if (url.pathname === "/") {
          res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" });
          return res.end(await readFile(join(ROOT, "public", "panel.html")));
        }
        const media = /^\/media\/([\w.-]+)$/.exec(url.pathname)?.[1];
        if (media && esFichero(media)) {
          const type = { jpg: "image/jpeg", png: "image/png", mp3: "audio/mpeg" }[media.split(".").pop()];
          return servirFichero(req, res, join(FOTOS, media), type);
        }
        const id = /^\/video\/([\w-]+)$/.exec(url.pathname)?.[1];
        if (id && esIdVideo(id) && existsSync(rutaVideo(id))) {
          const extra = url.searchParams.has("descargar") ? { "Content-Disposition": `attachment; filename="video-${id.slice(0, 8)}.mp4"` } : {};
          return servirFichero(req, res, rutaVideo(id), "video/mp4", extra);
        }
        if (GET[url.pathname]) return enviar(200, await GET[url.pathname]());
      }
      if (req.method === "POST" && POST[url.pathname]) {
        if (!String(req.headers["content-type"]).startsWith("application/json")) throw new HttpErr(415, "tipo no admitido");
        return enviar(200, await POST[url.pathname](await leerCuerpo(req)));
      }
      throw new HttpErr(404, "No existe");
    } catch (err) {
      if (!(err instanceof HttpErr)) console.error(err);
      if (res.headersSent) res.end();
      else enviar(err.code && Number.isInteger(err.code) && err.code >= 400 ? err.code : 500, { error: err.message });
    }
  });
}

function abrirNavegador(url) {
  if (process.env.DULCE_SIN_NAVEGADOR) return;
  const [bin, args] = process.platform === "win32" ? ["cmd.exe", ["/c", "start", "", url]] : [process.platform === "darwin" ? "open" : "xdg-open", [url]];
  spawn(bin, args, { detached: true, stdio: "ignore" }).on("error", () => {}).unref();
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const port = Number(process.env.PORT) || 8790;
  const url = `http://localhost:${port}`;
  await rm(TRABAJO, { recursive: true, force: true }).catch(() => {}); // restos de un render interrumpido
  const server = crearServidor();
  server.once("listening", revisarInterrumpidas);
  server.on("error", (err) => {
    if (err.code === "EADDRINUSE") {
      console.log(`Dulce Studio ya está abierto (o el puerto ${port} está ocupado): ${url}`);
      abrirNavegador(url);
      process.exit(0);
    }
    throw err;
  });
  server.listen(port, "127.0.0.1", () => {
    console.log(`Dulce Studio en ${url}  (cierra esta ventana para apagarlo)`);
    abrirNavegador(url);
  });
}
