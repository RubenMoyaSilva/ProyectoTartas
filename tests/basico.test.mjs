import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";

process.env.DULCE_DATA = mkdtempSync(join(tmpdir(), "dulce-test-"));
const { crearServidor } = await import("../src/server.mjs");
const { guardarTienda, tienda, ajustes, guardarAjustes } = await import("../src/almacen.mjs");
const { limpiarEncargo, validarGuion, voces, subtitulos, sinEtiqueta } = await import("../src/guion.mjs");
const { splitAtPauses, speechEnd, musicaSuave, wavDuration } = await import("../src/audio.mjs");
const { cuerpoTTS } = await import("../src/voz.mjs");

let server;
let base;
before(async () => {
  server = crearServidor();
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => server.close());

const post = (path, body, headers = {}) => fetch(base + path, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) });

test("la clave de Gemini nunca sale hacia el navegador", async () => {
  guardarAjustes({ geminiKey: "clave-secreta-1234" });
  const text = await (await fetch(`${base}/api/inicio`)).text();
  assert.ok(!text.includes("clave-secreta"));
  assert.equal(JSON.parse(text).estado.geminiFinal, "1234");
  assert.equal(ajustes().geminiKey, "clave-secreta-1234");
});

test("rechaza orígenes ajenos, otros tipos de contenido y rutas fuera de data", async () => {
  assert.equal((await post("/api/tienda", {}, { origin: "https://mala.example" })).status, 403);
  assert.equal((await fetch(`${base}/api/tienda`, { method: "POST", body: "x" })).status, 415);
  assert.equal((await fetch(`${base}/media/..%2Fajustes.json`)).status, 404);
  assert.equal((await fetch(`${base}/video/..%2F..`)).status, 404);
  assert.equal((await post("/api/subir", { tipo: "jpg", datos: Buffer.from("no soy una foto").toString("base64") })).status, 400);
});

test("la tienda se limpia al guardar y admite productos nuevos", () => {
  guardarTienda({ ...tienda(), logo: "../../etc.png", productos: [{ id: "a", nombre: "Brownie", categoria: "Bollería" }, { id: "a", nombre: "Galleta" }, { nombre: "" }] });
  const t = tienda();
  assert.equal(t.logo, "");
  assert.equal(t.productos.length, 2);
  assert.notEqual(t.productos[0].id, t.productos[1].id);
});

test("guion: validación, voces y subtítulos", () => {
  assert.throws(() => validarGuion({ titulo: "x", escenas: [] }));
  assert.equal(sinEtiqueta("Ella: hola"), "hola");
  assert.deepEqual(voces("Diálogo chico y chica", 3), [1, 0, 1]);
  assert.deepEqual(voces("Voz de chico", 2), [0, 0]);
  const s = subtitulos("una dos tres cuatro cinco seis", 90);
  assert.equal(s[0].from, 0);
  assert.equal(s.at(-1).to, 90);
  assert.deepEqual(limpiarEncargo({ formato: "inventado", productos: ["no-existe"] }, tienda()).productos, []);
});

test("audio y cuerpo de la petición de voz", () => {
  assert.deepEqual(splitAtPauses([1, 1], 10, [{ start: 4.4, end: 4.8 }]), [0, 4.6, 10]);
  assert.equal(speechEnd([{ start: 8, end: 9.8 }], 10), 8.12); // chasquido final recortado
  assert.equal(speechEnd([{ start: 5, end: 6 }], 10), 10);
  assert.ok(wavDuration(musicaSuave()) > 9);
  const dos = cuerpoTTS("gemini-3.8-flash-tts", [{ speaker: 1, text: "Hola" }, { speaker: 0, text: "Qué tal" }], ["v0", "v1"]);
  assert.equal(dos.generationConfig.speechConfig.multiSpeakerVoiceConfig.speakerVoiceConfigs.length, 2);
  const una = cuerpoTTS("gemini-3.8-flash-tts", [{ speaker: 1, text: "Hola" }], ["v0", "v1"]);
  assert.equal(una.generationConfig.speechConfig.voiceConfig.prebuiltVoiceConfig.voiceName, "v1");
});

test("aprobar y rechazar en el panel alimenta la memoria", async () => {
  const { guardarVideo, leerVideo, memoria } = await import("../src/almacen.mjs");
  const { prompt } = await import("../src/guion.mjs");
  const base = { creado: new Date().toISOString(), encargo: { tipo: "Novedad" }, cambios: [] };
  guardarVideo({ ...base, id: "video-uno-1", titulo: "Uno" });
  guardarVideo({ ...base, id: "video-dos-2", titulo: "Dos" });
  assert.equal((await post("/api/decidir", { id: "video-dos-2", decision: "rechazar", motivo: "" })).status, 400);
  assert.equal((await post("/api/decidir", { id: "video-uno-1", decision: "aprobar" })).status, 200);
  assert.equal((await post("/api/decidir", { id: "video-uno-1", decision: "aprobar" })).status, 409);
  assert.equal((await post("/api/decidir", { id: "video-dos-2", decision: "rechazar", motivo: "demasiado largo" })).status, 200);
  assert.equal(leerVideo("video-dos-2").estado, "rechazado");
  const texto = prompt(limpiarEncargo({}, tienda()), tienda(), { memoria: memoria() });
  assert.match(texto, /APROBADOS[^]*Uno/);
  assert.match(texto, /RECHAZADOS[^]*demasiado largo/);
  await post("/api/deshacer", { id: "video-uno-1" });
  assert.equal(leerVideo("video-uno-1").estado, "revision");
  assert.ok(!memoria().some((m) => m.videoId === "video-uno-1"));
});

test("redes: conexión OAuth, secretos ocultos y publicación sin duplicados", async () => {
  process.env.DULCE_SIN_NAVEGADOR = "1";
  process.env.DULCE_OAUTH_PORT = "8941";
  const { publicar } = await import("../src/redes.mjs");
  const { guardarVideo, leerVideo, rutaVideo, carpetaVideo } = await import("../src/almacen.mjs");
  const { mkdirSync, writeFileSync } = await import("node:fs");

  // Plataformas de mentira: lo local pasa, lo de fuera se responde aquí (nunca sale a internet).
  const real = globalThis.fetch;
  const llamadas = [];
  globalThis.fetch = async (url, opts) => {
    const u = String(url);
    if (/^http:\/\/(127\.0\.0\.1|localhost)/.test(u)) return real(url, opts);
    llamadas.push(u);
    const json = (o, headers) => new Response(JSON.stringify(o), { headers });
    if (u.includes("oauth2.googleapis.com/token")) return json({ access_token: "acc-secreto", refresh_token: "ref-secreto", expires_in: 3600 });
    if (u.includes("youtube/v3/channels")) return json({ items: [{ snippet: { title: "Canal Tartas" } }] });
    if (u.includes("uploadType=resumable")) return json({}, { location: "https://subida.example/1" });
    if (u === "https://subida.example/1") return json({ id: "abc123", status: { privacyStatus: "private" } });
    if (u.includes("graph.facebook.com") && u.includes("fb_exchange_token")) return json({ access_token: "usuario-largo" });
    if (u.includes("/oauth/access_token")) return json({ access_token: "corto" });
    if (u.includes("/me/accounts")) return json({ data: [{ id: "p1", name: "Pagina Uno", access_token: "tp1", instagram_business_account: { id: "ig1", username: "tartas" } }, { id: "p2", name: "Pagina Dos", access_token: "tp2" }] });
    if (u.includes("/ig1/media_publish")) return json({ id: "m1" });
    if (u.includes("/ig1/media")) return json({ id: "c1", uri: "https://rupload.example/c1" });
    if (u.startsWith("https://rupload.example")) return json({ success: true });
    if (u.includes("/c1?fields=status_code")) return json({ status_code: "FINISHED" });
    if (u.includes("/m1?fields=permalink")) return json({ permalink: "https://instagram.com/reel/x" });
    if (u.includes("graph-video.facebook.com")) return new Response(JSON.stringify({ error: { message: "sin permiso" } }), { status: 403 });
    throw new Error("llamada inesperada " + u);
  };
  try {
    const autorizar = async (proveedor) => {
      const r = await (await post("/api/redes/conectar", { proveedor })).json();
      const state = new URL(r.url).searchParams.get("state");
      assert.equal((await real("http://127.0.0.1:8941/callback?code=x&state=otro")).status, 400);
      assert.equal((await real("http://127.0.0.1:8941/callback?code=x&state=" + state)).status, 200);
    };
    assert.equal((await post("/api/redes/conectar", { proveedor: "google" })).status, 400); // sin claves de app
    for (const proveedor of ["google", "meta"]) {
      assert.equal((await post("/api/redes/app", { proveedor, id: "identificador-1", secreto: "secreto-de-la-app" })).status, 200);
      await autorizar(proveedor);
    }
    await post("/api/redes/pagina", { id: "p1" });
    const texto = await (await real(base + "/api/redes")).text();
    for (const secreto of ["secreto-de-la-app", "acc-secreto", "ref-secreto", "usuario-largo", "tp1"]) assert.ok(!texto.includes(secreto), secreto);
    const estado = Object.fromEntries(JSON.parse(texto).redes.map((r) => [r.id, r.cuenta]));
    assert.deepEqual(estado, { youtube: "Canal Tartas", instagram: "@tartas", facebook: "Pagina Uno", tiktok: "" });

    const id = "video-publicar-1";
    mkdirSync(carpetaVideo(id), { recursive: true });
    writeFileSync(rutaVideo(id), "mp4");
    guardarVideo({ id, titulo: "Prueba", creado: new Date().toISOString(), estado: "revision", encargo: {}, cambios: [], guion: { publicacion: "Hola", hashtags: ["tarta"] } });
    assert.throws(() => publicar(id, ["youtube"]), /aprobados/);
    guardarVideo({ ...leerVideo(id), estado: "aprobado" });
    assert.throws(() => publicar(id, ["tiktok"]), /no está conectada/);
    const subida = publicar(id, ["youtube", "instagram", "facebook"]);
    assert.throws(() => publicar(id, ["youtube"]), /ya se ha enviado/); // doble clic
    await subida;
    const p = leerVideo(id).publicaciones;
    assert.equal(p.youtube.estado, "publicado");
    assert.match(p.youtube.nota, /privado/);
    assert.equal(p.instagram.url, "https://instagram.com/reel/x");
    assert.equal(p.facebook.estado, "error");
    assert.match(p.facebook.error, /sin permiso/);
    assert.equal((await post("/api/deshacer", { id })).status, 409);
    assert.ok(llamadas.length > 5);
  } finally {
    globalThis.fetch = real;
  }
});
