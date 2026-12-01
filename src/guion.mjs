// Encargo → guion (con la ficha de la tienda como única fuente de datos).
import { completarJson } from "./ia.mjs";

export const OPCIONES = {
  formato: ["Diálogo chico y chica", "Voz de chica", "Voz de chico"],
  tipo: ["Presentación de un producto", "Novedad", "Oferta o promoción", "Cómo se hace (obrador)", "Fecha especial", "Divertido / meme"],
  tono: ["Goloso y cercano", "Divertido", "Elegante", "Enérgico"],
};

const t = (v, max) => String(v ?? "").trim().slice(0, max);

export function limpiarEncargo(e, tienda) {
  const una = (v, ops) => (ops.includes(v) ? v : ops[0]);
  return {
    formato: una(e.formato, OPCIONES.formato),
    tipo: una(e.tipo, OPCIONES.tipo),
    tono: una(e.tono, OPCIONES.tono),
    tema: t(e.tema, 1500),
    mensaje: t(e.mensaje, 300),
    cta: t(e.cta, 200),
    evitar: t(e.evitar, 500),
    productos: (Array.isArray(e.productos) ? e.productos : []).filter((id) => tienda.productos.some((p) => p.id === id)),
    musica: e.musica !== false,
    imagenesIA: e.imagenesIA === true,
  };
}

export function fichaTienda(tienda) {
  const productos = tienda.productos
    .map((p) => `- [${p.id}] ${p.nombre}${p.categoria ? ` (${p.categoria})` : ""}: ${p.descripcion || "sin descripción"}${p.precio ? ` · Precio: ${p.precio}` : ""}`)
    .join("\n");
  return `TIENDA: ${tienda.nombre}
Eslogan: ${tienda.eslogan}
Descripción: ${tienda.descripcion}
Contacto / redes: ${tienda.contacto}
Tono de la marca: ${tienda.tono}
${tienda.info ? `Información adicional:\n${tienda.info}\n` : ""}PRODUCTOS:
${productos || "(sin productos)"}`;
}

export function sistema(tienda) {
  return `Eres guionista de vídeos verticales cortos (Reels, TikTok, Shorts) para ${tienda.nombre}, una pastelería.
Objetivo: que quien lo vea tenga antojo y quiera pedir.

Reglas:
- Español de España, frases cortas y naturales para decirlas en voz alta.
- Duración hablada total: 20 a 35 segundos (55-90 palabras entre gancho, escenas y cta).
- "gancho": primera frase que engancha en 2 segundos.
- De 2 a 4 "escenas": "texto_voz" es lo que dice la voz; "texto_pantalla" es un rótulo de 2-5 palabras.
- Usa SOLO datos de la ficha y del encargo. No inventes precios, ofertas, fechas, ingredientes, alérgenos, direcciones ni premios.
- No digas URLs ni arrobas en la voz.
- "producto": el id entre corchetes del producto que se ve en esa escena, o "" si ninguno.
- "imagen": descripción en inglés de una foto apetitosa para la escena (sin texto ni logos en la imagen).
- "publicacion": texto para acompañar el vídeo al publicarlo (2-4 líneas, con algún emoji). Sin hashtags dentro.
- "hashtags": 4-8, sin "#".
- Responde SOLO con el JSON pedido.`;
}

const DIALOGO = `FORMATO A DOS VOCES: un chico y una chica que se turnan.
El "gancho" lo dice ella; la escena 1, él; la escena 2, ella; y así alternando. La "cta" la dice a quien le toque.
Conversación natural y con buen rollo (pueden contestarse), sin decir sus nombres ni poner etiquetas de quién habla.
Concuerda el género de cada uno cuando hable de sí mismo.`;

/** Los últimos aprobados («imita») y rechazados con motivo («no repitas») entran en todos los guiones. */
export function bloqueMemoria(memoria = []) {
  const lineas = (decision, n) =>
    memoria
      .filter((m) => m.decision === decision)
      .slice(0, n)
      .map((m) => `- «${m.titulo}»${m.tipo ? ` (${m.tipo})` : ""}${m.motivo ? `: ${m.motivo.replace(/\s*\n\s*/g, " / ")}` : ""}`)
      .join("\n");
  const si = lineas("aprobado", 8);
  const no = lineas("rechazado", 12);
  return [si && `APROBADOS POR EL DUEÑO (imita lo que funciona, sin copiarlos):\n${si}`, no && `RECHAZADOS POR EL DUEÑO (no repitas estos fallos):\n${no}`].filter(Boolean).join("\n\n");
}

export function prompt(encargo, tienda, { anterior, cambios, recientes = [], memoria = [] } = {}) {
  const elegidos = tienda.productos.filter((p) => encargo.productos.includes(p.id)).map((p) => p.nombre);
  const partes = [
    fichaTienda(tienda),
    `ENCARGO:
- Tipo de contenido: ${encargo.tipo}
- Tono: ${encargo.tono}
- Tema: ${encargo.tema || "libre, elige algo apetecible a partir de la ficha"}
${elegidos.length ? `- Productos protagonistas: ${elegidos.join(", ")}\n` : ""}${encargo.mensaje ? `- Mensaje clave: ${encargo.mensaje}\n` : ""}${encargo.cta ? `- Llamada a la acción: ${encargo.cta}\n` : ""}${encargo.evitar ? `- Evitar: ${encargo.evitar}\n` : ""}`,
    encargo.formato === OPCIONES.formato[0]
      ? DIALOGO
      : `Lo dice una sola persona (${encargo.formato === "Voz de chica" ? "una chica" : "un chico"}).`,
    bloqueMemoria(memoria),
    cambios?.length
      ? `REESCRITURA: aplica TODOS estos cambios sobre la versión anterior y conserva lo demás.
VERSIÓN ANTERIOR: ${JSON.stringify(anterior)}
CAMBIOS PEDIDOS:
${cambios.map((c) => `- ${c}`).join("\n")}`
      : recientes.length
        ? `Títulos recientes (no repitas el enfoque):\n${recientes.map((x) => `- ${x}`).join("\n")}`
        : "",
    `Formato de respuesta:
{"titulo":"","gancho":"","gancho_pantalla":"","gancho_producto":"","gancho_imagen":"","escenas":[{"texto_voz":"","texto_pantalla":"","producto":"","imagen":""}],"cta":"","cta_pantalla":"","publicacion":"","hashtags":[]}`,
  ];
  return partes.filter(Boolean).join("\n\n");
}

/** Quita etiquetas de hablante ("Ella: …", "[CHICO] …"): la voz las leería. */
export function sinEtiqueta(s) {
  return s
    .replace(/^\s*[\[(][^\])]{1,30}[\])]\s*/, "")
    .replace(/^\s*(él|ella|chico|chica|narrador|narradora|voz \d|marco|lucia|lucía)\b[^:]{0,20}:\s*/i, "")
    .trim();
}

export function validarGuion(j) {
  const req = (v, campo, max) => {
    const s = t(v, max);
    if (!s) throw new Error(`falta "${campo}"`);
    return s;
  };
  if (!Array.isArray(j?.escenas) || j.escenas.length < 1) throw new Error("faltan las escenas");
  const guion = {
    titulo: req(j.titulo, "titulo", 100),
    gancho: sinEtiqueta(req(j.gancho, "gancho", 200)),
    gancho_pantalla: t(j.gancho_pantalla, 60),
    gancho_producto: t(j.gancho_producto, 60),
    gancho_imagen: t(j.gancho_imagen, 400),
    escenas: j.escenas.slice(0, 5).map((e) => ({
      texto_voz: sinEtiqueta(req(e.texto_voz, "texto_voz", 400)),
      texto_pantalla: t(e.texto_pantalla, 60),
      producto: t(e.producto, 60),
      imagen: t(e.imagen, 400),
    })),
    cta: sinEtiqueta(req(j.cta, "cta", 200)),
    cta_pantalla: t(j.cta_pantalla, 40),
    publicacion: t(j.publicacion, 1200),
    hashtags: (Array.isArray(j.hashtags) ? j.hashtags : []).map((h) => t(h, 40).replace(/[#\s]/g, "")).filter(Boolean).slice(0, 8),
  };
  const palabras = lineasDe(guion).join(" ").split(/\s+/).length;
  if (palabras > 150) throw new Error(`el guion es demasiado largo (${palabras} palabras; máximo 110)`);
  return guion;
}

export const lineasDe = (g) => [g.gancho, ...g.escenas.map((e) => e.texto_voz), g.cta];

/** Quién dice cada línea: 0 = chico, 1 = chica. En diálogo empieza ella. */
export function voces(formato, n) {
  return Array.from({ length: n }, (_, i) => (formato === "Voz de chica" ? 1 : formato === "Voz de chico" ? 0 : (i + 1) % 2));
}

/** Subtítulos de ~4 palabras repartidos según su longitud. */
export function subtitulos(texto, frames, porTrozo = 4) {
  const words = texto.split(/\s+/).filter(Boolean);
  const chunks = [];
  for (let i = 0; i < words.length; i += porTrozo) chunks.push(words.slice(i, i + porTrozo).join(" "));
  const pesos = chunks.map((c) => c.length + 2);
  const suma = pesos.reduce((a, b) => a + b, 0);
  let acc = 0;
  return chunks.map((text, i) => {
    const from = Math.round((acc / suma) * frames);
    acc += pesos[i];
    return { text, from, to: i === chunks.length - 1 ? frames : Math.round((acc / suma) * frames) };
  });
}

export async function escribirGuion(a, encargo, tienda, opciones, avisar) {
  return completarJson(a, sistema(tienda), prompt(encargo, tienda, opciones), validarGuion, avisar);
}

/** «Sugerir idea»: rellena tema, mensaje y llamada a la acción. */
export async function sugerir(a, encargo, tienda, memoria = []) {
  const system = `Eres estratega de contenido para las redes de ${tienda.nombre}, una pastelería. Escribes en español de España. Usa solo datos de la ficha: no inventes ofertas, precios ni fechas.`;
  const p = `${fichaTienda(tienda)}

Propón UNA idea de vídeo vertical de tipo "${encargo.tipo}" con tono "${encargo.tono}".
${encargo.tema ? `Desarrolla esta idea del dueño: ${encargo.tema}` : `Que sea original (semilla ${Math.floor(Math.random() * 10000)}).`}
${bloqueMemoria(memoria)}
Responde SOLO con JSON: {"tema":"2-3 frases","mensaje":"1 frase","cta":"1 frase corta"}`;
  return completarJson(a, system, p, (j) => {
    const r = { tema: t(j.tema, 600), mensaje: t(j.mensaje, 300), cta: t(j.cta, 200) };
    if (!r.tema) throw new Error('falta "tema"');
    return r;
  });
}
