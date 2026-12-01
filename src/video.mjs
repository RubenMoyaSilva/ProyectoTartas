// Guion → voz → fotos → montaje con Remotion.
import { copyFileSync } from "node:fs";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { extname, join } from "node:path";
import { carpetaVideo, esFichero, guardarVideo, listarVideos, memoria, rutaVideo } from "./almacen.mjs";
import { detectSilences, ffmpeg, musicaSuave, speechEnd, splitAtPauses, wavDuration } from "./audio.mjs";
import { escribirGuion, lineasDe, subtitulos, voces } from "./guion.mjs";
import { geminiImagen } from "./ia.mjs";
import { FOTOS, ROOT, TRABAJO } from "./rutas.mjs";
import { hablar } from "./voz.mjs";

export const FPS = 30;

/** Foto de cada escena: la del producto que se ve; si no tiene, va rotando entre las disponibles. */
export function elegirFotos(guion, encargo, tienda) {
  const conFotos = tienda.productos.filter((p) => p.fotos.some(esFichero));
  const protagonistas = conFotos.filter((p) => encargo.productos.includes(p.id));
  // Si se han elegido productos, no se enseñan fotos de otros.
  const bolsa = (encargo.productos.length ? protagonistas : conFotos).flatMap((p) => p.fotos.filter(esFichero));
  const usadas = new Map();
  const siguiente = (lista) => {
    const foto = [...lista].sort((a, b) => (usadas.get(a) ?? 0) - (usadas.get(b) ?? 0))[0];
    if (foto) usadas.set(foto, (usadas.get(foto) ?? 0) + 1);
    return foto ?? null;
  };
  const productos = [guion.gancho_producto, ...guion.escenas.map((e) => e.producto), ""];
  return productos.map((id) => {
    const propias = conFotos.find((p) => p.id === id)?.fotos.filter(esFichero) ?? [];
    return siguiente(propias.length ? propias : bolsa);
  });
}

/**
 * Crea un vídeo y lo guarda en data/videos/<id>. `deps` permite probar el montaje sin IA ni claves.
 */
export async function producir({ id, encargo, tienda, ajustes, anterior, cambios = [], intento = 1, paso = () => {} }, deps = {}) {
  const escribir = deps.escribir ?? escribirGuion;
  const voz = deps.hablar ?? hablar;
  const avisos = [];
  const work = join(TRABAJO, id);
  const pub = join(work, "public");
  await mkdir(pub, { recursive: true });
  try {
    paso("Escribiendo el guion…", 5);
    const recientes = listarVideos().slice(0, 12).map((v) => v.titulo);
    const guion = await escribir(ajustes, encargo, tienda, { anterior, cambios, recientes, memoria: memoria() }, (a) => avisos.push(a));
    const textos = lineasDe(guion);

    // Voz: todo el guion en una sola petición (ahorra cuota).
    paso("Generando las voces…", 20);
    const speakers = voces(encargo.formato, textos.length);
    const cruda = join(work, "voz-cruda.wav");
    await voz(ajustes, textos.map((text, i) => ({ speaker: speakers[i], text })), cruda);
    const largo = wavDuration(await readFile(cruda));
    const fin = speechEnd(await detectSilences(cruda, -40, 0.12), largo);
    await ffmpeg(["-i", cruda, "-t", fin.toFixed(3), "-af", "loudnorm=I=-16:TP=-1.5:LRA=11", "-ar", "48000", "-c:a", "pcm_s16le", join(pub, "voz.wav")]);
    const pausas = (await detectSilences(cruda, -35, 0.2)).filter((p) => p.start < fin);
    const limites = splitAtPauses(textos.map((s) => s.length + 8), fin, pausas);

    // Imágenes.
    paso("Preparando las imágenes…", 35);
    const copiar = (file, name) => {
      const destino = `${name}${extname(file)}`;
      copyFileSync(join(FOTOS, file), join(pub, destino));
      return destino;
    };
    const fotos = elegirFotos(guion, encargo, tienda).map((f, i) => (f ? copiar(f, `foto-${i}`) : null));
    if (encargo.imagenesIA) {
      const prompts = [guion.gancho_imagen, ...guion.escenas.map((e) => e.imagen)];
      for (const [i, p] of prompts.entries()) {
        if (fotos[i] || !p) continue; // las fotos reales del producto tienen prioridad
        paso(`Dibujando la imagen ${i + 1} con IA…`, 35 + i * 3);
        try {
          const png = await geminiImagen(ajustes, `Appetizing professional food photography, vertical, soft natural light, no text. ${p}`);
          await writeFile(join(pub, `ia-${i}.png`), png);
          fotos[i] = `ia-${i}.png`;
        } catch (err) {
          avisos.push(`No se han podido generar imágenes con IA (requiere facturación activada en Gemini): ${err.message}`);
          break;
        }
      }
    }

    const cuadro = (s) => Math.round(s * FPS);
    const escenas = textos.map((texto, i) => {
      const ultima = i === textos.length - 1;
      const dur = cuadro(limites[i + 1]) - cuadro(limites[i]);
      return {
        titulo: i === 0 ? guion.gancho_pantalla : ultima ? "" : guion.escenas[i - 1].texto_pantalla,
        foto: fotos[i],
        // La última escena dura 2 s más: tarjeta final con el contacto.
        frames: Math.max(15, dur + (ultima ? FPS * 2 : 0)),
        subtitulos: subtitulos(texto, Math.max(1, dur)),
        final: ultima,
      };
    });

    let musica = null;
    if (encargo.musica) {
      if (esFichero(tienda.musica)) musica = copiar(tienda.musica, "musica");
      else {
        musica = "musica.wav";
        await writeFile(join(pub, musica), musicaSuave());
      }
    }
    const props = {
      escenas,
      voz: "voz.wav",
      musica,
      logo: esFichero(tienda.logo) ? copiar(tienda.logo, "logo") : null,
      colores: tienda.colores,
      nombre: tienda.nombre,
      eslogan: tienda.eslogan,
      contacto: tienda.contacto,
      cta: guion.cta_pantalla || "¡Haz tu pedido!",
    };

    paso("Preparando el montaje…", 45);
    const { bundle } = await import("@remotion/bundler");
    const { renderMedia, selectComposition } = await import("@remotion/renderer");
    const serveUrl = await bundle({ entryPoint: join(ROOT, "src", "remotion", "index.js"), publicDir: pub, outDir: join(work, "bundle") });
    const composition = await selectComposition({ serveUrl, id: "Video", inputProps: props });
    const render = join(work, "render.mp4");
    await renderMedia({
      composition,
      serveUrl,
      codec: "h264",
      crf: 20,
      inputProps: props,
      outputLocation: render,
      onProgress: ({ progress }) => paso("Montando el vídeo…", 50 + progress * 42),
    });

    // Color estándar (yuv420p, BT.709): algunas redes se atascan con el que saca el render tal cual.
    paso("Ajustando el formato para redes…", 94);
    await mkdir(carpetaVideo(id), { recursive: true });
    const final = join(work, "final.mp4");
    await ffmpeg([
      "-i", render, "-map_metadata", "-1",
      "-vf", "scale=in_range=pc:out_range=tv,format=yuv420p",
      "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709", "-color_range", "tv",
      "-c:v", "libx264", "-preset", "veryfast", "-crf", "20", "-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart", final,
    ]);
    await rename(final, rutaVideo(id));
    const info = {
      id,
      titulo: guion.titulo,
      creado: new Date().toISOString(),
      duracion: Math.round(escenas.reduce((s, e) => s + e.frames, 0) / FPS),
      encargo,
      guion,
      cambios,
      avisos,
      intento,
      estado: "revision",
    };
    guardarVideo(info);
    return info;
  } catch (err) {
    await rm(carpetaVideo(id), { recursive: true, force: true });
    throw err;
  } finally {
    await rm(work, { recursive: true, force: true }).catch(() => {});
  }
}
