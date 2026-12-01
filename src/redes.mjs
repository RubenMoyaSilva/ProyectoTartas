// Redes sociales: conexión (OAuth directo con cada plataforma) y publicación MANUAL de vídeos aprobados.
// Las claves de las apps y los accesos se guardan en data/redes.json (nunca salen hacia el navegador ni van a Git).
import { spawn } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { join } from "node:path";
import { guardarVideo, leerVideo, listarVideos, rutaVideo } from "./almacen.mjs";
import { DATA } from "./rutas.mjs";

export const REDES = {
  youtube: { nombre: "YouTube", proveedor: "google" },
  instagram: { nombre: "Instagram", proveedor: "meta" },
  facebook: { nombre: "Facebook", proveedor: "meta" },
  tiktok: { nombre: "TikTok", proveedor: "tiktok" },
};
const PUERTO = () => Number(process.env.DULCE_OAUTH_PORT) || 8765;
const GRAPH = "v26.0";
export const redirecciones = () => ({
  google: `http://127.0.0.1:${PUERTO()}/callback`,
  meta: `http://localhost:${PUERTO()}/callback`,
  tiktok: `http://127.0.0.1:${PUERTO()}/callback`,
});

// ------------------------------------------------------------------ almacén
const fichero = () => join(DATA, "redes.json");
function leer() {
  try {
    const d = JSON.parse(readFileSync(fichero(), "utf8"));
    return { apps: d.apps ?? {}, tokens: d.tokens ?? {} };
  } catch {
    return { apps: {}, tokens: {} };
  }
}
function guardar(d) {
  mkdirSync(DATA, { recursive: true });
  writeFileSync(`${fichero()}.tmp`, JSON.stringify(d, null, 2), "utf8");
  renameSync(`${fichero()}.tmp`, fichero());
}
function guardarToken(proveedor, token) {
  const d = leer();
  if (token) d.tokens[proveedor] = token;
  else delete d.tokens[proveedor];
  guardar(d);
}

/** Cambiar las claves de una app invalida el acceso que se obtuvo con las anteriores. */
export function guardarApp(proveedor, { id, secreto, borrar }) {
  if (!["google", "meta", "tiktok"].includes(proveedor)) throw new Error("Proveedor desconocido");
  const d = leer();
  if (borrar) delete d.apps[proveedor];
  else {
    const limpio = (v) => String(v ?? "").trim();
    const nuevo = { id: limpio(id) || d.apps[proveedor]?.id, secreto: limpio(secreto) || d.apps[proveedor]?.secreto };
    if (!nuevo.id || !nuevo.secreto) throw new Error("Rellena el identificador y la clave secreta");
    if (!/^[\w.\-]{5,200}$/.test(nuevo.id) || !/^[\w.\-~]{5,200}$/.test(nuevo.secreto)) throw new Error("Esos datos no parecen correctos: revisa que no sobren espacios");
    d.apps[proveedor] = nuevo;
  }
  delete d.tokens[proveedor];
  guardar(d);
}

// ------------------------------------------------------------------ HTTP
async function pedir(url, { timeoutMs = 60_000, ...opts } = {}) {
  const res = await fetch(url, { ...opts, signal: AbortSignal.timeout(timeoutMs) });
  const text = await res.text();
  let json = {};
  try {
    json = text ? JSON.parse(text) : {};
  } catch {
    /* respuestas sin JSON (subidas) */
  }
  // TikTok devuelve {error:{code:"ok"}} cuando todo va bien.
  const error = json.error && json.error.code !== "ok" ? json.error : null;
  if (!res.ok || error) {
    const motivo = json.error_description ?? error?.message ?? (typeof error === "string" ? error : error?.code) ?? json.debug_info?.message ?? text.slice(0, 300);
    throw new Error(`${new URL(url).hostname} respondió ${res.status}: ${motivo}`);
  }
  return { json, headers: res.headers };
}
const form = (o) => ({ method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams(o).toString() });
const bearer = (token) => ({ authorization: `Bearer ${token}` });
const caduca = (segundos) => (segundos ? Date.now() + segundos * 1000 : 0);

// ------------------------------------------------------------------ conexión (OAuth en el navegador)
let pendiente = null; // { proveedor, cerrar }
const errores = {};

function abrirNavegador(url) {
  if (process.env.DULCE_SIN_NAVEGADOR) return;
  const [bin, args] = process.platform === "win32" ? ["rundll32", ["url.dll,FileProtocolHandler", url]] : [process.platform === "darwin" ? "open" : "xdg-open", [url]];
  spawn(bin, args, { detached: true, stdio: "ignore" }).on("error", () => {}).unref();
}

const escapar = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** Espera en localhost la redirección de la plataforma con ?code=…&state=… */
function escuchar(proveedor, state, alRecibir) {
  pendiente?.cerrar();
  return new Promise((listo, fallo) => {
    const manejar = async (req, res) => {
      const url = new URL(req.url, "http://localhost");
      if (url.pathname !== "/callback") return res.writeHead(404).end();
      // Una petición con otro state no es nuestra: se rechaza sin cortar la espera.
      if (url.searchParams.get("state") !== state) return res.writeHead(400).end("state no válido");
      let problema = url.searchParams.get("error_description") ?? url.searchParams.get("error");
      const code = url.searchParams.get("code");
      try {
        if (!problema && !code) problema = "la plataforma no devolvió el código";
        if (!problema) await alRecibir(code);
      } catch (err) {
        problema = err.message;
      }
      if (problema) errores[proveedor] = problema;
      res.writeHead(problema ? 400 : 200, { "content-type": "text/html; charset=utf-8", connection: "close" });
      res.end(problema ? `<h2>No se ha podido conectar</h2><p>${escapar(problema)}</p>` : "<h2>✔ Cuenta conectada</h2><p>Ya puedes cerrar esta pestaña y volver a Dulce Studio.</p>");
      cerrar();
    };
    const v4 = createServer(manejar);
    const v6 = createServer(manejar); // en Windows "localhost" puede ser ::1
    const reloj = setTimeout(() => {
      errores[proveedor] = "Se agotó el tiempo esperando la autorización";
      cerrar();
    }, 5 * 60_000);
    reloj.unref();
    function cerrar() {
      clearTimeout(reloj);
      v4.close();
      v6.close();
      if (pendiente?.cerrar === cerrar) pendiente = null;
    }
    v4.on("error", (err) => {
      cerrar();
      fallo(new Error(`No se pudo abrir el puerto ${PUERTO()}: ${err.message}`));
    });
    v6.on("error", () => {});
    v6.listen(PUERTO(), "::1");
    v4.listen(PUERTO(), "127.0.0.1", () => {
      pendiente = { proveedor, cerrar };
      listo();
    });
  });
}

const FLUJOS = {
  google: {
    pkce: "base64url",
    url: (app, p) => `https://accounts.google.com/o/oauth2/v2/auth?${new URLSearchParams({ client_id: app.id, redirect_uri: p.redirect, response_type: "code", scope: "https://www.googleapis.com/auth/youtube.upload https://www.googleapis.com/auth/youtube.readonly", access_type: "offline", prompt: "consent", state: p.state, code_challenge: p.reto, code_challenge_method: "S256" })}`,
    async canjear(app, p, code) {
      const { json: t } = await pedir("https://oauth2.googleapis.com/token", form({ code, client_id: app.id, client_secret: app.secreto, redirect_uri: p.redirect, grant_type: "authorization_code", code_verifier: p.verificador }));
      if (!t.refresh_token) throw new Error("Google no devolvió acceso permanente. Quita el acceso de la app en tu cuenta de Google y repite.");
      const { json: c } = await pedir("https://www.googleapis.com/youtube/v3/channels?part=snippet&mine=true", { headers: bearer(t.access_token) });
      if (!c.items?.length) throw new Error("Esa cuenta de Google no tiene canal de YouTube");
      return { access: t.access_token, refresh: t.refresh_token, expira: caduca(t.expires_in), cuenta: c.items[0].snippet.title };
    },
    async refrescar(app, tok) {
      const { json: t } = await pedir("https://oauth2.googleapis.com/token", form({ client_id: app.id, client_secret: app.secreto, refresh_token: tok.refresh, grant_type: "refresh_token" }));
      return { ...tok, access: t.access_token, refresh: t.refresh_token ?? tok.refresh, expira: caduca(t.expires_in) };
    },
  },
  meta: {
    url: (app, p) => `https://www.facebook.com/${GRAPH}/dialog/oauth?${new URLSearchParams({ client_id: app.id, redirect_uri: p.redirect, state: p.state, response_type: "code", scope: "pages_show_list,pages_read_engagement,pages_manage_posts,instagram_basic,instagram_content_publish,business_management" })}`,
    async canjear(app, p, code) {
      const g = `https://graph.facebook.com/${GRAPH}`;
      const { json: corto } = await pedir(`${g}/oauth/access_token?${new URLSearchParams({ client_id: app.id, client_secret: app.secreto, redirect_uri: p.redirect, code })}`);
      const { json: largo } = await pedir(`${g}/oauth/access_token?${new URLSearchParams({ grant_type: "fb_exchange_token", client_id: app.id, client_secret: app.secreto, fb_exchange_token: corto.access_token })}`);
      const { json } = await pedir(`${g}/me/accounts?fields=id,name,access_token,instagram_business_account{id,username}&access_token=${encodeURIComponent(largo.access_token)}`);
      const paginas = (json.data ?? []).map((x) => ({ id: x.id, nombre: x.name, token: x.access_token, igId: x.instagram_business_account?.id ?? "", igUsuario: x.instagram_business_account?.username ?? "" }));
      if (!paginas.length) throw new Error("Esa cuenta no administra ninguna página de Facebook (o no se le ha dado permiso a ninguna)");
      return { usuario: largo.access_token, paginas, pagina: paginas.length === 1 ? paginas[0].id : "" };
    },
  },
  tiktok: {
    pkce: "hex", // TikTok para escritorio exige el reto en hexadecimal
    url: (app, p) => `https://www.tiktok.com/v2/auth/authorize/?${new URLSearchParams({ client_key: app.id, scope: "user.info.basic,video.upload", response_type: "code", redirect_uri: p.redirect, state: p.state, code_challenge: p.reto, code_challenge_method: "S256" })}`,
    async canjear(app, p, code) {
      const t = await tokenTiktok({ client_key: app.id, client_secret: app.secreto, code, grant_type: "authorization_code", redirect_uri: p.redirect, code_verifier: p.verificador });
      const info = await pedir("https://open.tiktokapis.com/v2/user/info/?fields=display_name", { headers: bearer(t.access) }).catch(() => null);
      return { ...t, cuenta: info?.json.data?.user?.display_name ?? "cuenta de TikTok" };
    },
    async refrescar(app, tok) {
      return { ...tok, ...(await tokenTiktok({ client_key: app.id, client_secret: app.secreto, grant_type: "refresh_token", refresh_token: tok.refresh })) };
    },
  },
};

async function tokenTiktok(datos) {
  const { json: t } = await pedir("https://open.tiktokapis.com/v2/oauth/token/", form(datos));
  if (!t.access_token) throw new Error("TikTok no devolvió el acceso");
  return { access: t.access_token, refresh: t.refresh_token, expira: caduca(t.expires_in) };
}

/** Abre el navegador para que el dueño de la cuenta autorice. No espera: el panel consulta el estado. */
export async function conectar(proveedor) {
  const flujo = FLUJOS[proveedor];
  const app = leer().apps[proveedor];
  if (!flujo) throw new Error("Proveedor desconocido");
  if (!app) throw new Error("Antes hay que poner las claves de la app (apartado «Configuración de las apps»)");
  delete errores[proveedor];
  const verificador = randomBytes(48).toString("base64url");
  const p = {
    state: randomBytes(16).toString("hex"),
    redirect: redirecciones()[proveedor],
    verificador,
    reto: createHash("sha256").update(verificador).digest(flujo.pkce ?? "base64url"),
  };
  await escuchar(proveedor, p.state, async (code) => guardarToken(proveedor, await flujo.canjear(app, p, code)));
  const url = flujo.url(app, p);
  abrirNavegador(url);
  return { url };
}

export function desconectar(proveedor) {
  if (pendiente?.proveedor === proveedor) pendiente.cerrar();
  delete errores[proveedor];
  guardarToken(proveedor, null);
}

export function elegirPagina(id) {
  const tok = leer().tokens.meta;
  if (!tok?.paginas.some((p) => p.id === id)) throw new Error("Esa página no está disponible");
  guardarToken("meta", { ...tok, pagina: id });
}

const paginaElegida = (tok) => tok?.paginas?.find((p) => p.id === tok.pagina);

/** Lo que puede ver el navegador: ni claves ni accesos. */
export function estadoRedes() {
  const d = leer();
  const redes = Object.entries(REDES).map(([id, r]) => {
    const tok = d.tokens[r.proveedor];
    const pagina = r.proveedor === "meta" ? paginaElegida(tok) : null;
    let cuenta = tok?.cuenta ?? "";
    let aviso = "";
    if (id === "facebook") cuenta = pagina?.nombre ?? "";
    if (id === "instagram") {
      cuenta = pagina?.igUsuario ? `@${pagina.igUsuario}` : "";
      if (pagina && !pagina.igId) aviso = "La página no tiene una cuenta profesional de Instagram vinculada";
    }
    if (r.proveedor === "meta" && tok && !pagina) aviso = "Falta elegir la página de Facebook";
    return { id, nombre: r.nombre, proveedor: r.proveedor, configurada: !!d.apps[r.proveedor], autorizada: !!tok, conectada: !!cuenta, cuenta, aviso, error: errores[r.proveedor] ?? "" };
  });
  return {
    redes,
    esperando: pendiente?.proveedor ?? "",
    paginas: (d.tokens.meta?.paginas ?? []).map(({ id, nombre }) => ({ id, nombre })),
    pagina: d.tokens.meta?.pagina ?? "",
    apps: Object.fromEntries(["google", "meta", "tiktok"].map((p) => [p, { id: d.apps[p]?.id ?? "", lista: !!d.apps[p] }])),
    redirecciones: redirecciones(),
  };
}

// ------------------------------------------------------------------ publicación
async function acceso(proveedor) {
  const d = leer();
  let tok = d.tokens[proveedor];
  if (!tok) throw new Error("La cuenta no está conectada");
  if (FLUJOS[proveedor].refrescar && tok.expira - Date.now() < 5 * 60_000) {
    tok = await FLUJOS[proveedor].refrescar(d.apps[proveedor], tok);
    guardarToken(proveedor, tok);
  }
  return tok;
}

export const textoPublicacion = (v) => `${v.guion.publicacion}\n\n${v.guion.hashtags.map((h) => `#${h}`).join(" ")}`.trim();
const SUBIDA = 15 * 60_000;

const PUBLICAR = {
  async youtube(v, video) {
    const tok = await acceso("google");
    const meta = {
      snippet: { title: v.titulo.replace(/[<>]/g, "").slice(0, 100), description: `${textoPublicacion(v)} #Shorts`.replace(/[<>]/g, "").slice(0, 4900), tags: v.guion.hashtags.slice(0, 15), categoryId: "26" },
      status: { privacyStatus: "public", selfDeclaredMadeForKids: false },
    };
    const inicio = await pedir("https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status", {
      method: "POST",
      headers: { ...bearer(tok.access), "content-type": "application/json; charset=UTF-8", "x-upload-content-type": "video/mp4", "x-upload-content-length": String(video.length) },
      body: JSON.stringify(meta),
    });
    const destino = inicio.headers.get("location");
    if (!destino) throw new Error("YouTube no devolvió la dirección de subida");
    const { json } = await pedir(destino, { method: "PUT", headers: { "content-type": "video/mp4" }, body: video, timeoutMs: SUBIDA });
    const privado = json.status?.privacyStatus === "private";
    return { estado: "publicado", url: `https://youtube.com/shorts/${json.id}`, nota: privado ? "YouTube lo ha dejado en privado: cámbialo a público desde YouTube Studio." : "Si la app no está auditada, YouTube puede dejarlo en privado: compruébalo en YouTube Studio." };
  },

  async facebook(v, video) {
    const pagina = paginaElegida(await acceso("meta"));
    if (!pagina) throw new Error("Elige la página de Facebook en Ajustes");
    const datos = new FormData();
    datos.set("access_token", pagina.token);
    datos.set("title", v.titulo.slice(0, 255));
    datos.set("description", textoPublicacion(v));
    datos.set("source", new Blob([video], { type: "video/mp4" }), "video.mp4");
    const { json } = await pedir(`https://graph-video.facebook.com/${GRAPH}/${pagina.id}/videos`, { method: "POST", body: datos, timeoutMs: SUBIDA });
    return { estado: "publicado", url: `https://www.facebook.com/${pagina.id}/videos/${json.id}`, nota: "" };
  },

  /** Reel con subida directa a Meta (sin URL pública): contenedor → bytes → esperar → publicar. */
  async instagram(v, video, { esperaMs = 10_000 } = {}) {
    const tok = await acceso("meta");
    const pagina = paginaElegida(tok);
    if (!pagina?.igId) throw new Error("La página no tiene una cuenta profesional de Instagram vinculada");
    const g = `https://graph.facebook.com/${GRAPH}`;
    const token = tok.usuario; // la subida reanudable exige el acceso de usuario
    const { json: cont } = await pedir(`${g}/${pagina.igId}/media`, form({ media_type: "REELS", upload_type: "resumable", caption: textoPublicacion(v).slice(0, 2200), share_to_feed: "true", access_token: token }));
    await pedir(cont.uri ?? `https://rupload.facebook.com/ig-api-upload/${GRAPH}/${cont.id}`, {
      method: "POST",
      headers: { authorization: `OAuth ${token}`, offset: "0", file_size: String(video.length), "content-type": "application/octet-stream" },
      body: video,
      timeoutMs: SUBIDA,
    });
    for (let i = 0; ; i++) {
      const { json: s } = await pedir(`${g}/${cont.id}?fields=status_code,status&access_token=${encodeURIComponent(token)}`);
      if (s.status_code === "FINISHED") break;
      if (s.status_code === "ERROR" || s.status_code === "EXPIRED") throw new Error(`Instagram rechazó el vídeo: ${s.status ?? s.status_code}`);
      if (i >= 60) throw new Error("Instagram tarda demasiado en procesar el vídeo");
      await new Promise((r) => setTimeout(r, esperaMs));
    }
    const { json: pub } = await pedir(`${g}/${pagina.igId}/media_publish`, form({ creation_id: cont.id, access_token: token }));
    const enlace = await pedir(`${g}/${pub.id}?fields=permalink&access_token=${encodeURIComponent(token)}`).catch(() => null);
    return { estado: "publicado", url: enlace?.json.permalink ?? "", nota: "" };
  },

  /** TikTok sin auditoría no deja publicar en público: llega como borrador a la app del móvil. */
  async tiktok(v, video) {
    const tok = await acceso("tiktok");
    if (video.length > 64 * 1024 * 1024) throw new Error("El vídeo supera 64 MB");
    const { json } = await pedir("https://open.tiktokapis.com/v2/post/publish/inbox/video/init/", {
      method: "POST",
      headers: { ...bearer(tok.access), "content-type": "application/json; charset=UTF-8" },
      body: JSON.stringify({ source_info: { source: "FILE_UPLOAD", video_size: video.length, chunk_size: video.length, total_chunk_count: 1 } }),
    });
    await pedir(json.data.upload_url, { method: "PUT", headers: { "content-type": "video/mp4", "content-range": `bytes 0-${video.length - 1}/${video.length}` }, body: video, timeoutMs: SUBIDA });
    return { estado: "borrador", url: "", nota: "Está en la bandeja de TikTok: abre la notificación en el móvil, pega el texto y publícalo." };
  },
};

function anotar(id, red, datos) {
  const v = leerVideo(id);
  if (v) guardarVideo({ ...v, publicaciones: { ...v.publicaciones, [red]: { ...datos, ts: new Date().toISOString() } } });
}

let colaSubidas = Promise.resolve();

/**
 * Publica un vídeo aprobado en las redes elegidas. Marca "publicando" antes de responder para que un doble clic
 * no lo suba dos veces, y sube en segundo plano. Devuelve la promesa de la subida (para las pruebas).
 */
export function publicar(id, redes, opciones) {
  const v = leerVideo(id);
  if (!v) throw new Error("Ese vídeo ya no existe");
  if (v.estado !== "aprobado") throw new Error("Solo se publican vídeos aprobados");
  const estados = new Map(estadoRedes().redes.map((r) => [r.id, r]));
  const elegidas = [...new Set(Array.isArray(redes) ? redes : [])].filter((r) => Object.hasOwn(REDES, r));
  if (!elegidas.length) throw new Error("Elige al menos una red");
  for (const red of elegidas) {
    if (!estados.get(red).conectada) throw new Error(`${REDES[red].nombre} no está conectada (Ajustes)`);
    if (["publicando", "publicado", "borrador"].includes(v.publicaciones?.[red]?.estado)) throw new Error(`Ese vídeo ya se ha enviado a ${REDES[red].nombre}`);
  }
  for (const red of elegidas) anotar(id, red, { estado: "publicando" });
  const tarea = colaSubidas.then(async () => {
    const video = await readFile(rutaVideo(id));
    for (const red of elegidas) {
      try {
        anotar(id, red, await PUBLICAR[red](v, video, opciones));
      } catch (err) {
        console.error(`${red}: ${err.message}`);
        anotar(id, red, { estado: "error", error: err.message.slice(0, 400) });
      }
    }
  });
  colaSubidas = tarea.catch((err) => console.error(err));
  return tarea;
}

/** Si el programa se cerró a mitad de una subida, no se sabe si llegó: se avisa en vez de reintentar sola. */
export function revisarInterrumpidas() {
  for (const v of listarVideos()) {
    for (const [red, p] of Object.entries(v.publicaciones ?? {})) {
      if (p.estado === "publicando") anotar(v.id, red, { estado: "error", error: "Se interrumpió la subida. Comprueba en la red si llegó antes de reintentar." });
    }
  }
}
