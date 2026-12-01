// Voces con Gemini TTS: una voz, o diálogo chico/chica en una sola petición.
import { writeFile } from "node:fs/promises";
import { pcmToWav } from "./audio.mjs";
import { gemini, GeminiError } from "./ia.mjs";

/** Nombres internos de los hablantes (no se leen en voz alta). 0 = chico, 1 = chica. */
const NOMBRES = ["Marco", "Lucia"];

/** Modelos TTS anteriores a 3.8: el diálogo va como texto "Nombre: frase". */
const esAntiguo = (model) => /gemini-(1|2)\.|gemini-3\.[0-7](\D|$)/.test(model);

export function cuerpoTTS(model, lineas, voces) {
  const voice = (i) => ({ prebuiltVoiceConfig: { voiceName: voces[i] } });
  const dosVoces = new Set(lineas.map((l) => l.speaker)).size >= 2;
  if (!dosVoces) {
    // Solo el texto: los modelos TTS leen en voz alta cualquier indicación que vaya en el prompt.
    return {
      contents: [{ parts: [{ text: lineas.map((l) => l.text.trim()).join(" ") }] }],
      generationConfig: { responseModalities: ["AUDIO"], speechConfig: { voiceConfig: voice(lineas[0].speaker) } },
    };
  }
  const parts = esAntiguo(model)
    ? [{ text: lineas.map((l) => `${NOMBRES[l.speaker]}: ${l.text.trim()}`).join("\n") }]
    : lineas.map((l) => ({ text: l.text.trim(), speechMetadata: { speaker: NOMBRES[l.speaker] } }));
  return {
    contents: [{ parts }],
    generationConfig: {
      responseModalities: ["AUDIO"],
      speechConfig: { multiSpeakerVoiceConfig: { speakerVoiceConfigs: [0, 1].map((i) => ({ speaker: NOMBRES[i], voiceConfig: voice(i) })) } },
    },
  };
}

/** Escribe un WAV. Si un modelo no está disponible o agota la cuota, prueba el siguiente. */
export async function hablar(a, lineas, salida) {
  const modelos = a.modeloVoz.split(",").map((m) => m.trim()).filter(Boolean);
  let ultimo;
  for (const model of modelos) {
    try {
      const r = await gemini(a.geminiKey, model, cuerpoTTS(model, lineas, [a.vozChico, a.vozChica]));
      const part = r.candidates?.[0]?.content?.parts?.find((p) => p.inlineData);
      if (!part) throw new Error("Gemini no devolvió audio");
      const rate = Number(part.inlineData.mimeType.match(/rate=(\d+)/)?.[1] ?? 24000);
      await writeFile(salida, pcmToWav(Buffer.from(part.inlineData.data, "base64"), rate));
      return;
    } catch (err) {
      ultimo = err;
      const probarOtro = err instanceof GeminiError && ([404, 429].includes(err.status) || (err.status === 400 && /voice/i.test(err.body)));
      if (!probarOtro) throw err;
    }
  }
  throw ultimo ?? new Error("No hay ningún modelo de voz configurado");
}
