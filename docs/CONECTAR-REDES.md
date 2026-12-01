# Conectar las redes sociales

Lo hace **una vez** quien instala Dulce Studio. Se crean las apps de desarrollador, se pegan sus claves en
**Ajustes → Configuración de las apps** y después se pulsa **Conectar** en cada red para que el dueño de la cuenta inicie sesión.

> Las consolas de cada plataforma cambian a menudo: si un menú no se llama igual, busca el nombre del permiso.

## Antes de empezar: qué pasa sin revisión de la app

| Red | Sin la revisión de la plataforma |
|---|---|
| YouTube | El vídeo se sube pero puede quedar **en privado**: se publica a mano en YouTube Studio |
| Instagram y Facebook | Solo pueden conectarse cuentas con un **rol en la app** (administrador, desarrollador o tester) |
| TikTok | Solo cuentas añadidas como usuarios de prueba; el vídeo llega como **borrador** al móvil |

## YouTube (Google Cloud)

1. En [console.cloud.google.com](https://console.cloud.google.com) crea un proyecto.
2. Activa la API **YouTube Data API v3**.
3. Configura la pantalla de consentimiento (externa) y **publica la app ("En producción")**. En modo "Prueba" la conexión caduca a los 7 días.
4. Credenciales → Crear → **ID de cliente de OAuth** → tipo **Aplicación de escritorio**.
5. Copia el **ID de cliente** y el **secreto** en Dulce Studio (apartado Google).

## Instagram y Facebook (Meta for Developers)

Hace falta una **página de Facebook** y una cuenta de Instagram **profesional** vinculada a esa página.

1. En [developers.facebook.com](https://developers.facebook.com/apps) crea una app con **Facebook Login**.
2. En URI de redireccionamiento de OAuth válidos añade `http://localhost:8765/callback`.
3. Permisos: `pages_show_list`, `pages_read_engagement`, `pages_manage_posts`, `instagram_basic`,
   `instagram_content_publish`, `business_management`.
4. Copia el **identificador** y la **clave secreta** de la app en Dulce Studio (apartado Meta).
5. Añade en los roles de la app a quien vaya a conectar su cuenta.

Meta corta el acceso a los datos a los 90 días: si empieza a fallar, desconecta y vuelve a conectar.

## TikTok (TikTok for Developers)

1. En [developers.tiktok.com](https://developers.tiktok.com) crea una app (o un sandbox para probar).
2. Añade **Login Kit** (plataforma Desktop) y **Content Posting API**, con los permisos `user.info.basic` y `video.upload`.
3. En Redirect URI pon `http://127.0.0.1:8765/callback`.
4. En sandbox, añade la cuenta que vaya a conectarse como usuario de prueba.
5. Copia el **Client key** y el **Client secret** en Dulce Studio (apartado TikTok).

Límite de TikTok: 5 borradores pendientes cada 24 h.

## Seguridad

Las claves y los accesos quedan en `data/redes.json`, **sin cifrar**, en el ordenador donde se usa. No se suben a GitHub.
En un ordenador ajeno, quien tenga acceso a esa carpeta puede leerlos: al terminar, usa **Desconectar** y **Borrar claves**.
