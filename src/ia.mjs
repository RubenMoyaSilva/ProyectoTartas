// IA: Claude (Claude Code con la sesión de la cuenta) y Google Gemini (con clave).
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DATA, ROOT } from "./rutas.mjs";

export const claudeBin = () => join(ROOT, "node_modules", "@anthropic-ai", "claude-code", "bin", "claude.exe");

/** Sin ANTHROPIC_API_KEY: Claude Code usa la suscripción de la cuenta, no factura como API. */
function claudeEnv() {
  const env = { ...process.env };
  delete env.ANTHROPIC_API_KEY;
  return env;
}

function ejecutar(bin, args, { input = "", cwd, timeoutMs = 60_000 } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(bin, args, { cwd, env: claudeEnv(), windowsHide: true });
    let stdout = "";
    let stderr = "";
    child.stdout.setEncoding("utf8").on("data", (d) => (stdout += d));
    child.stderr.setEncoding("utf8").on("data", (d) => (stderr += d));
    const timer = setTimeout(() => {
      child.kill();
      reject(new Error("Claude ha tardado demasiado"));
    }, timeoutMs);
    child.on("error", (err) => {
      clearTimeout(timer);
      reject(err);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      resolve({ code, stdout, stderr });
    });
    child.stdin.end(input, "utf8");
  });
}

let cacheEstado = null;
export function olvidarEstadoClaude() {
  cacheEstado = null;
}
export async function claudeEstado() {
  if (cacheEstado && Date.now() - cacheEstado.t < 15_000) return cacheEstado.v;
  let v = { instalado: existsSync(claudeBin()), conectado: false };
  if (v.instalado) {
    try {
      const r = await ejecutar(claudeBin(), ["auth", "status", "--json"], { timeoutMs: 30_000 });
      v.conectado = !!JSON.parse(r.stdout).loggedIn;
    } catch {
      v.instalado = false;
    }
  }
  cacheEstado = { t: Date.now(), v };
  return v;
}

/** Abre una ventana para iniciar sesión con la cuenta de Claude (se abre el navegador). */
export function conectarClaude() {
  mkdirSync(DATA, { recursive: true });
  const bat = join(DATA, "conectar-claude.bat");
  writeFileSync(bat, `@echo off\r\nchcp 65001 >nul\r\ntitle Conectar Claude\r\nset ANTHROPIC_API_KEY=\r\n"${claudeBin()}" auth login\r\npause\r\n`, "utf8");
  spawn("cmd.exe", ["/d", "/s", "/c", `start "" "${bat}"`], { windowsVerbatimArguments: true, detached: true, stdio: "ignore" }).unref();
  olvidarEstadoClaude();
}

export async function desconectarClaude() {
  await ejecutar(claudeBin(), ["auth", "logout"], { timeoutMs: 30_000 });
  olvidarEstadoClaude();
}

async function claudeTexto(system, prompt) {
  const cwd = join(tmpdir(), "dulce-studio-claude");
  mkdirSync(cwd, { recursive: true });
  // Carpeta vacía y sin herramientas: solo escribe texto, no lee ni toca nada del PC.
  const r = await ejecutar(claudeBin(), ["-p", "--output-format", "json", "--tools", "", "--strict-mcp-config", "--no-session-persistence", "--system-prompt", system], {
    input: prompt,
    cwd,
    timeoutMs: 5 * 60_000,
  });
  let j;
  try {
    j = JSON.parse(r.stdout);
  } catch {
    throw new Error(`Claude no respondió bien: ${(r.stderr || r.stdout).slice(0, 300)}`);
  }
  if (j.is_error || !j.result) throw new Error(`Claude devolvió un error: ${String(j.result ?? j.subtype ?? "").slice(0, 300)}`);
  return j.result;
}

// ------------------------------------------------------------------ Gemini
export class GeminiError extends Error {
  constructor(status, body) {
    let msg = body;
    try {
      msg = JSON.parse(body).error.message;
    } catch {
      /* texto plano */
    }
    const pista =
      status === 429 ? "Se ha agotado la cuota de Gemini (el plan gratis tiene límite diario). " : status === 400 && /api key/i.test(body) ? "La clave de Gemini no es válida. " : "";
    super(`${pista}Gemini ${status}: ${String(msg).slice(0, 300)}`);
    this.status = status;
    this.body = body;
  }
}

/** generateContent con reintentos ante errores temporales. */
export async function gemini(key, model, body, timeoutMs = 180_000) {
  if (!key) throw new Error("Falta la clave de Google Gemini (pestaña Ajustes)");
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
  for (let intento = 0; ; intento++) {
    const res = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json", "x-goog-api-key": key },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (res.ok) return res.json();
    const text = await res.text().catch(() => "");
    const temporal = res.status >= 500 || (res.status === 429 && !/PerDay|limit: 0/i.test(text));
    if (!temporal || intento >= 2) throw new GeminiError(res.status, text);
    await new Promise((r) => setTimeout(r, 4000 * (intento + 1)));
  }
}

/** Comprueba la clave sin gastar cuota de generación. */
export async function probarClaveGemini(key) {
  const res = await fetch("https://generativelanguage.googleapis.com/v1beta/models?pageSize=200", { headers: { "x-goog-api-key": key }, signal: AbortSignal.timeout(30_000) });
  if (!res.ok) throw new GeminiError(res.status, await res.text());
  const { models = [] } = await res.json();
  return models.map((m) => m.name.replace(/^models\//, ""));
}

const lista = (s) => s.split(",").map((x) => x.trim()).filter(Boolean);

async function geminiTexto(a, system, prompt) {
  let ultimo;
  for (const model of lista(a.modeloTexto)) {
    try {
      const r = await gemini(a.geminiKey, model, {
        systemInstruction: { parts: [{ text: system }] },
        contents: [{ role: "user", parts: [{ text: prompt }] }],
        generationConfig: { temperature: 0.9, responseMimeType: "application/json" },
      });
      const text = r.candidates?.[0]?.content?.parts?.map((p) => p.text ?? "").join("") ?? "";
      if (!text) throw new Error("Gemini devolvió una respuesta vacía");
      return text;
    } catch (err) {
      ultimo = err;
      if (!(err instanceof GeminiError && (err.status === 404 || err.status === 429))) throw err;
    }
  }
  throw ultimo;
}

export async function geminiImagen(a, prompt) {
  const r = await gemini(a.geminiKey, lista(a.modeloImagen)[0], {
    contents: [{ parts: [{ text: prompt }] }],
    generationConfig: { responseModalities: ["IMAGE"], imageConfig: { aspectRatio: "9:16" } },
  });
  const part = r.candidates?.[0]?.content?.parts?.find((p) => p.inlineData);
  if (!part) throw new Error("Gemini no devolvió imagen");
  return Buffer.from(part.inlineData.data, "base64");
}

/** Quién escribe el guion: Claude si está conectado; si no, Gemini. Si Claude falla en "auto", cae a Gemini. */
export async function completar(a, system, prompt, avisar = () => {}) {
  if (a.proveedorGuion === "gemini") return geminiTexto(a, system, prompt);
  const { conectado } = await claudeEstado();
  if (a.proveedorGuion === "claude") {
    if (!conectado) throw new Error("Claude no está conectado (pestaña Ajustes)");
    return claudeTexto(system, prompt);
  }
  if (!conectado) {
    if (!a.geminiKey) throw new Error("Conecta Claude o pon la clave de Gemini en la pestaña Ajustes");
    return geminiTexto(a, system, prompt);
  }
  try {
    return await claudeTexto(system, prompt);
  } catch (err) {
    if (!a.geminiKey) throw err;
    avisar(`Claude ha fallado (${err.message}); el guion lo ha escrito Gemini`);
    return geminiTexto(a, system, prompt);
  }
}

export function extraerJson(text) {
  const body = (text.match(/```(?:json)?\s*([\s\S]*?)```/i)?.[1] ?? text).trim();
  try {
    return JSON.parse(body);
  } catch {
    const a = body.indexOf("{");
    const b = body.lastIndexOf("}");
    if (a >= 0 && b > a) return JSON.parse(body.slice(a, b + 1));
    throw new Error("la respuesta no contiene JSON");
  }
}

/** Pide JSON, lo valida y reintenta una vez diciendo qué estaba mal. */
export async function completarJson(a, system, prompt, validar, avisar) {
  let error = "";
  for (let i = 0; i < 2; i++) {
    const p = i === 0 ? prompt : `${prompt}\n\nTu respuesta anterior no era válida (${error}). Responde SOLO con el JSON pedido.`;
    const text = await completar(a, system, p, avisar);
    try {
      return validar(extraerJson(text));
    } catch (err) {
      error = err.message;
    }
  }
  throw new Error(`La IA no ha devuelto una respuesta válida: ${error}`);
}
