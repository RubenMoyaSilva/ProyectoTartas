# 🍰 Dulce Studio

Genera con IA vídeos verticales (Reels, TikTok, Shorts) para una pastelería: guion, voces en castellano, montaje con las fotos
de los productos, subtítulos, música y el texto para publicarlo. Es una **demo**. Puede publicar en YouTube, Instagram,
Facebook y TikTok si se conectan las cuentas (opcional); nunca publica sin que se pulse **Publicar**.

## Instalarlo y abrirlo (Windows 10/11)

1. En GitHub: **Code → Download ZIP** y descomprime la carpeta (o `git clone`).
2. Doble clic en **`Iniciar.bat`**.
   - Si Windows avisa con «Windows protegió su PC»: **Más información → Ejecutar de todas formas**.
3. La primera vez descarga todo lo necesario (Node.js si no está, dependencias y el navegador de render). Tarda unos
   minutos y necesita internet. Después se abre solo en el navegador: http://localhost:8790

No hay que instalar nada a mano. Para cerrarlo, cierra la ventana negra.

## Actualizaciones automáticas

Cada vez que se abre `Iniciar.bat`, busca la última versión en GitHub. Si no puede (sin internet o sin acceso), abre la
que ya hay. La carpeta `data/` no se toca.

Solo funciona si se instaló con **Git**, no con el ZIP:

1. Instala Git: `winget install Git.Git`
2. `git clone https://github.com/RubenMoyaSilva/ProyectoTartas.git` (la primera vez pide iniciar sesión en GitHub)
3. Doble clic en `Iniciar.bat` dentro de la carpeta descargada.

## Conectar las cuentas (pestaña ⚙️ Ajustes)

| Cuenta | Para qué | Cómo |
|---|---|---|
| **Claude** (plan de pago) | Escribe los guiones | Botón **Conectar Claude** → inicia sesión en el navegador → **Comprobar** |
| **Google Gemini** | Las voces (obligatoria) | Crea una clave en [aistudio.google.com/apikey](https://aistudio.google.com/apikey), pégala y pulsa **Guardar y probar** |

Sin Claude, los guiones también los puede escribir Gemini con la misma clave.

**Al terminar una demo en un ordenador que no es tuyo:** en Ajustes pulsa **Borrar clave** y **Cerrar sesión** de Claude.

## Usarlo

1. **🏪 Mi tienda:** nombre, contacto, colores, logo y productos con sus fotos (mejor verticales). Los tres sabores que vienen
   son de ejemplo. Se pueden añadir otros productos y categorías (galletas, bollería…).
2. **✨ Crear vídeo:** elige voces, tipo y productos, escribe la idea (o pulsa **Sugerir idea**) y **Generar vídeo** (1-3 min).
3. **✔ Revisar:** cada vídeo nuevo espera aquí. **Aprobar**, o **Rechazar** explicando el motivo; al rechazar, la IA lo rehace
   con esos cambios (hasta 5 intentos). Todo se decide en el navegador.
4. **🎬 Biblioteca:** los vídeos decididos; descarga los aprobados y copia el texto de la publicación.
5. **🧠 Memoria:** lo que la IA ha aprendido de tus aprobaciones y rechazos; se usa en los guiones siguientes.

## Publicar en redes (opcional)

Sigue [docs/CONECTAR-REDES.md](docs/CONECTAR-REDES.md) para crear las apps de cada plataforma, pega sus claves en
**Ajustes** y pulsa **Conectar**. Después, en la **Biblioteca**, cada vídeo aprobado tiene el botón **Publicar**.
Sin conectar nada, la demo funciona igual.

## Costes y límites

- Claude usa la suscripción de la cuenta conectada.
- Gemini: cada vídeo gasta **1 petición de voz**. El plan gratuito tiene un límite diario.
- **Imágenes con IA** (opcional) necesita facturación activada en Google; las fotos reales siempre tienen prioridad.
- El montaje usa [Remotion](https://remotion.dev/license): gratis para particulares y empresas de hasta 3 personas. Una
  empresa mayor necesita licencia.

## Privacidad

La clave, la tienda, las fotos y los vídeos se guardan en la carpeta `data/` de cada ordenador, que **no se sube a GitHub**.
El panel solo es accesible desde ese mismo ordenador.

## Si algo falla

| Problema | Solución |
|---|---|
| La instalación se corta | Comprueba internet y vuelve a abrir `Iniciar.bat` |
| «Se ha agotado la cuota de Gemini» | Espera al día siguiente o activa la facturación |
| Una foto no se sube | Usa JPG o PNG (las HEIC del iPhone no valen) |
| Instalación rara | Borra las carpetas `node_modules` y `.runtime` y abre `Iniciar.bat` |

## Para desarrollar

`npm test` (pruebas) y `npm run prueba-video` (monta un vídeo sin claves ni IA).
Código: `src/` (servidor, IA, voz, montaje; plantilla en `src/remotion/`) y `public/panel.html`.
