// Plantilla vertical de pastelería: foto con zoom (o ilustración), rótulo, subtítulos y tarjeta final.
import React from "react";
import { AbsoluteFill, Audio, Img, interpolate, Sequence, spring, staticFile, useCurrentFrame, useVideoConfig } from "remotion";

const TITULAR = "Georgia, 'Times New Roman', serif";
const TEXTO = "'Segoe UI', Arial, sans-serif";

const Porcion = ({ colores }) => (
  <svg viewBox="0 0 400 320" width="720">
    <ellipse cx="200" cy="278" rx="180" ry="30" fill="#00000018" />
    <ellipse cx="200" cy="268" rx="188" ry="34" fill="#fff" />
    <path d="M50 150 L50 240 Q50 262 76 262 L330 232 Q348 228 348 210 L348 130 Z" fill="#F6DC8F" />
    <path d="M50 226 L50 240 Q50 262 76 262 L330 232 Q348 228 348 210 L348 198 Z" fill="#B9773C" />
    <path d="M50 150 L250 66 Q268 60 286 70 L348 130 L88 172 Q60 176 50 150 Z" fill="#C9792F" />
    <path d="M72 150 L252 78 Q266 73 280 82 L326 128 L98 160 Q78 162 72 150 Z" fill="#A95F20" />
    <path d="M110 146 Q150 118 190 128 Q230 90 268 108 Q300 112 306 128 L300 134 Q290 168 280 134 Q250 138 244 144 Q236 190 224 148 L150 156 Q140 182 130 158 Z" fill={colores.principal} />
    <circle cx="214" cy="104" r="20" fill={colores.principal} />
    <circle cx="207" cy="98" r="6" fill="#ffffffaa" />
  </svg>
);

const Ilustracion = ({ colores, indice }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const entra = spring({ frame, fps, config: { damping: 12 } });
  return (
    <AbsoluteFill style={{ background: `radial-gradient(circle at 50% 45%, #fff 0%, ${colores.fondo} 45%, ${colores.principal}55 100%)` }}>
      {Array.from({ length: 28 }, (_, i) => {
        const x = (i * 193 + indice * 71) % 1080;
        const y = ((i * 317 + frame * (2 + (i % 3))) % 2100) - 90;
        return <div key={i} style={{ position: "absolute", left: x, top: y, width: 16, height: 46, borderRadius: 8, background: i % 2 ? colores.principal : "#E9B44C", opacity: 0.35, transform: `rotate(${i * 47 + frame}deg)` }} />;
      })}
      <AbsoluteFill style={{ justifyContent: "center", alignItems: "center" }}>
        <div style={{ transform: `scale(${0.6 + 0.4 * entra}) translateY(${Math.sin(frame / 18) * 14}px) rotate(${indice % 2 ? 3 : -3}deg)` }}>
          <Porcion colores={colores} />
        </div>
      </AbsoluteFill>
    </AbsoluteFill>
  );
};

const Fondo = ({ escena, colores, indice }) => {
  const frame = useCurrentFrame();
  if (!escena.foto) return <Ilustracion colores={colores} indice={indice} />;
  // Zoom suave que alterna acercar y alejar entre escenas.
  const zoom = interpolate(frame, [0, escena.frames], indice % 2 ? [1.18, 1.04] : [1.04, 1.18]);
  return (
    <AbsoluteFill style={{ overflow: "hidden", backgroundColor: colores.texto }}>
      <Img src={staticFile(escena.foto)} style={{ width: "100%", height: "100%", objectFit: "cover", transform: `scale(${zoom})` }} />
      <AbsoluteFill style={{ background: "linear-gradient(180deg, rgba(0,0,0,.35) 0%, rgba(0,0,0,0) 30%, rgba(0,0,0,0) 60%, rgba(0,0,0,.45) 100%)" }} />
    </AbsoluteFill>
  );
};

const Rotulo = ({ texto, colores }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const s = spring({ frame, fps, config: { damping: 13, stiffness: 120 } });
  return (
    <AbsoluteFill style={{ alignItems: "center", paddingTop: 330, paddingLeft: 70, paddingRight: 70 }}>
      <div style={{ fontFamily: TITULAR, fontSize: texto.length > 28 ? 74 : 94, fontWeight: 700, lineHeight: 1.12, textAlign: "center", color: colores.texto, background: `${colores.fondo}F2`, padding: "28px 48px", borderRadius: 40, boxShadow: "0 18px 50px rgba(0,0,0,.25)", transform: `translateY(${(1 - s) * 80}px) scale(${0.8 + 0.2 * s})`, opacity: s }}>
        {texto}
        <div style={{ margin: "18px auto 0", width: 180 * s, height: 9, borderRadius: 5, background: colores.principal }} />
      </div>
    </AbsoluteFill>
  );
};

const Subtitulos = ({ subtitulos, colores }) => {
  const frame = useCurrentFrame();
  const actual = subtitulos.find((c) => frame >= c.from && frame < c.to);
  if (!actual) return null;
  const pop = interpolate(frame - actual.from, [0, 4], [0.85, 1], { extrapolateRight: "clamp" });
  return (
    <AbsoluteFill style={{ justifyContent: "flex-end", alignItems: "center", paddingBottom: 430, paddingLeft: 70, paddingRight: 70 }}>
      <div style={{ fontFamily: TEXTO, fontSize: 60, fontWeight: 800, textAlign: "center", color: "#fff", background: colores.principal, padding: "16px 34px", borderRadius: 26, boxShadow: "0 10px 30px rgba(0,0,0,.3)", transform: `scale(${pop})` }}>
        {actual.text}
      </div>
    </AbsoluteFill>
  );
};

const TarjetaFinal = ({ p }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const s = spring({ frame, fps, config: { damping: 14 } });
  return (
    <AbsoluteFill style={{ justifyContent: "flex-start", alignItems: "center", paddingTop: 300 }}>
      <div style={{ width: 880, textAlign: "center", background: `${p.colores.fondo}F5`, borderRadius: 50, padding: "56px 44px", boxShadow: "0 24px 70px rgba(0,0,0,.3)", transform: `scale(${0.75 + 0.25 * s})`, opacity: s, color: p.colores.texto }}>
        {p.logo ? <Img src={staticFile(p.logo)} style={{ maxWidth: 360, maxHeight: 260, marginBottom: 24 }} /> : null}
        <div style={{ fontFamily: TITULAR, fontSize: 86, fontWeight: 700, lineHeight: 1.1 }}>{p.nombre}</div>
        <div style={{ fontFamily: TEXTO, fontSize: 40, marginTop: 14 }}>{p.eslogan}</div>
        <div style={{ display: "inline-block", marginTop: 36, fontFamily: TEXTO, fontSize: 50, fontWeight: 800, color: "#fff", background: p.colores.principal, borderRadius: 60, padding: "18px 46px", transform: `scale(${1 + Math.sin(frame / 6) * 0.03})` }}>{p.cta}</div>
        {p.contacto ? <div style={{ fontFamily: TEXTO, fontSize: 46, fontWeight: 700, marginTop: 30 }}>{p.contacto}</div> : null}
      </div>
    </AbsoluteFill>
  );
};

const Escena = ({ escena, indice, p }) => {
  const frame = useCurrentFrame();
  const opacity = indice === 0 ? 1 : interpolate(frame, [0, 6], [0, 1], { extrapolateRight: "clamp" });
  return (
    <AbsoluteFill style={{ opacity }}>
      <Fondo escena={escena} colores={p.colores} indice={indice} />
      {escena.final ? <TarjetaFinal p={p} /> : escena.titulo ? <Rotulo texto={escena.titulo} colores={p.colores} /> : null}
      <Subtitulos subtitulos={escena.subtitulos} colores={p.colores} />
    </AbsoluteFill>
  );
};

export const Video = (p) => {
  const frame = useCurrentFrame();
  const { durationInFrames } = useVideoConfig();
  let from = 0;
  const finalDesde = durationInFrames - (p.escenas.at(-1)?.frames ?? 0);
  return (
    <AbsoluteFill style={{ backgroundColor: p.colores.fondo }}>
      {p.escenas.map((escena, i) => {
        const inicio = from;
        from += escena.frames;
        return (
          // 6 fotogramas de solape para que la siguiente aparezca encima sin destello.
          <Sequence key={i} from={inicio} durationInFrames={escena.frames + (escena.final ? 0 : 6)}>
            <Escena escena={escena} indice={i} p={p} />
          </Sequence>
        );
      })}
      {frame < finalDesde ? (
        <div style={{ position: "absolute", top: 90, left: 0, right: 0, display: "flex", justifyContent: "center" }}>
          {p.logo ? (
            <Img src={staticFile(p.logo)} style={{ maxWidth: 240, maxHeight: 150 }} />
          ) : (
            <div style={{ fontFamily: TITULAR, fontSize: 40, fontWeight: 700, color: p.colores.texto, background: `${p.colores.fondo}E6`, borderRadius: 40, padding: "10px 30px" }}>{p.nombre}</div>
          )}
        </div>
      ) : null}
      {p.voz ? <Audio src={staticFile(p.voz)} /> : null}
      {p.musica ? (
        <Audio src={staticFile(p.musica)} loop volume={(f) => 0.12 * interpolate(f, [0, 20, durationInFrames - 40, durationInFrames - 1], [0, 1, 1, 0], { extrapolateLeft: "clamp", extrapolateRight: "clamp" })} />
      ) : null}
      <div style={{ position: "absolute", left: 0, bottom: 0, height: 12, width: `${(frame / durationInFrames) * 100}%`, background: p.colores.principal }} />
    </AbsoluteFill>
  );
};
