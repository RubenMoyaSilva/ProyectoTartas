import React from "react";
import { Composition } from "remotion";
import { Video } from "./Video.jsx";

const demo = {
  escenas: [{ titulo: "¿Antojo?", foto: null, frames: 90, subtitulos: [{ text: "¿Un trocito de tarta?", from: 0, to: 90 }], final: false }],
  voz: null,
  musica: null,
  logo: null,
  colores: { principal: "#C8466B", fondo: "#FFF4E8", texto: "#3B2418" },
  nombre: "Dulce Studio",
  eslogan: "Tartas de queso",
  contacto: "@tupasteleria",
  cta: "¡Haz tu pedido!",
};

const total = (p) => Math.max(30, p.escenas.reduce((s, e) => s + e.frames, 0));

export const Root = () => (
  <Composition
    id="Video"
    component={Video}
    width={1080}
    height={1920}
    fps={30}
    durationInFrames={total(demo)}
    defaultProps={demo}
    calculateMetadata={({ props }) => ({ durationInFrames: total(props) })}
  />
);
