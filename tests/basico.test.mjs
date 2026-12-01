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
