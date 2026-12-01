// Deja listos los binarios que descargan las dependencias. Se puede repetir sin problema.
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { ensureBrowser } from "@remotion/renderer";
import { ROOT } from "../src/rutas.mjs";
import { claudeBin } from "../src/ia.mjs";
import { ffmpegBin } from "../src/audio.mjs";

function postinstall(pkg, script, binary) {
  if (existsSync(binary)) {
    // El paquete de Claude deja un marcador de pocos bytes si no se ejecutó su instalación.
    const probe = spawnSync(binary, [binary === claudeBin() ? "--version" : "-version"], { stdio: "ignore" });
    if (probe.status === 0) return;
  }
  console.log(`Descargando componentes de ${pkg}…`);
  const dir = join(ROOT, "node_modules", pkg);
  const r = spawnSync(process.execPath, [join(dir, script)], { cwd: dir, stdio: "inherit" });
  if (r.status !== 0) throw new Error(`No se pudo preparar ${pkg}`);
}

postinstall("ffmpeg-static", "install.js", ffmpegBin());
try {
  postinstall("@anthropic-ai/claude-code", "install.cjs", claudeBin());
} catch (err) {
  // Sin Claude se pueden hacer los guiones con Gemini.
  console.warn(`Aviso: ${err.message}. Podrás usar Gemini para los guiones.`);
}
console.log("Comprobando el navegador de render (la primera vez descarga ~130 MB)…");
await ensureBrowser();
console.log("Todo listo.");
