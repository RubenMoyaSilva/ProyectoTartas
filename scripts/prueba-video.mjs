// Comprueba el montaje completo sin claves ni IA: guion fijo y un pitido suave en lugar de voz.
// Uso: npm run prueba-video   (deja el vídeo en data/videos)
import { writeFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { ajustes, rutaVideo, tienda } from "../src/almacen.mjs";
import { pcmToWav } from "../src/audio.mjs";
import { limpiarEncargo, validarGuion } from "../src/guion.mjs";
import { producir } from "../src/video.mjs";

const guion = validarGuion({
  titulo: "Prueba de montaje",
  gancho: "¿Tienes antojo de algo muy cremoso?",
  gancho_pantalla: "¿Antojo de tarta?",
  escenas: [
    { texto_voz: "Nuestras tartas de queso se hacen con mucho cariño.", texto_pantalla: "Hechas con cariño" },
    { texto_voz: "Cremosas por dentro y tostadas por arriba.", texto_pantalla: "Muy cremosas" },
  ],
  cta: "Pide la tuya y date el capricho.",
  cta_pantalla: "¡Haz tu pedido!",
  publicacion: "Vídeo de prueba.",
  hashtags: ["tartadequeso"],
});

async function vozDePrueba(_a, lineas, salida) {
  const rate = 24000;
  const trozos = lineas.flatMap((l) => {
    const habla = Buffer.alloc(Math.round((l.text.split(/\s+/).length / 2.6) * rate) * 2);
    for (let i = 0; i < habla.length / 2; i++) habla.writeInt16LE(Math.round(1500 * Math.sin((2 * Math.PI * (l.speaker ? 330 : 220) * i) / rate)), i * 2);
    return [habla, Buffer.alloc(rate)]; // medio segundo de pausa
  });
  await writeFile(salida, pcmToWav(Buffer.concat(trozos), rate));
}

const t = tienda();
const info = await producir(
  { id: randomUUID(), encargo: limpiarEncargo({}, t), tienda: t, ajustes: ajustes(), paso: (d, p) => process.stdout.write(`\r${Math.round(p)}% ${d}            `) },
  { escribir: async () => guion, hablar: vozDePrueba },
);
console.log(`\nVídeo de ${info.duracion} s: ${rutaVideo(info.id)}`);
