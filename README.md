# React Fullstack App

**Generador de documentos.** Diseñas una plantilla HTML con comodines (`{{cliente}}`), la app crea un
formulario a partir de ella y, al rellenarlo, el servidor devuelve el **PDF** final.

1. **Editar plantilla**: editor visual (como un Word) o de código, con comodines Handlebars.
2. **Rellenar formulario**: se genera solo, con un campo por comodín y validación.
   El botón **Rellenar con datos de prueba** completa todo de una vez (listas con 3 filas).
   Con **Rellenar desde JSON** se carga pegando un JSON o un archivo `.json`.
3. **Vista previa en vivo**: mientras escribes se ve el documento con tus datos.
4. **Generar PDF**: el servidor rellena la plantilla y Chromium (Playwright) la imprime en PDF.
   Se puede **cancelar** a medias. Además del PDF, se ve su contenido en **Markdown, texto y JSON**, con
   botones **Copiar** y **Descargar**.
5. **Probar en Postman**: la pestaña **Postman** muestra el método, la URL y el JSON `{ "data": … }` con lo
   que hay en el formulario, listos para copiar o descargar (no hace falta generar el PDF).

Las plantillas se guardan en la API (metadatos en Postgres, [HTML en S3](#html-de-las-plantillas-s3)) o, en Chrome y Edge, como `.html` en una
[carpeta de tu equipo](#carpeta-local). En **Utilidades** están «Comparar PDF», «Base64 ⇄ PDF» y «PDF a texto».

Con [inicio de sesión](#inicio-de-sesión-cognito) (AWS Cognito) cada usuario ve **solo sus plantillas** y puede guardar
sus PDF en la nube ([Mis PDF](#mis-pdf-s3)).

## Cómo funciona (vista simple)

```mermaid
flowchart LR
  U(["👤 Usuario"])
  W["🖥️ web/<br/>React · navegador"]
  A["⚙️ api/<br/>Next.js · servidor"]
  D[("🗄️ Postgres<br/>plantillas")]
  P["🖨️ Playwright<br/>HTML → PDF"]

  U -- "1 · diseña la plantilla" --> W
  W -- "guardar" --> A
  A -- "SQL" --> D
  U -- "2 · rellena el formulario" --> W
  W -- "datos" --> A
  A -- "HTML (vista previa)" --> W
  A -- "HTML rellenado" --> P
  P -- "3 · PDF" --> A
  A -- "PDF en Base64" --> W
  W -. "4 · Guardar (opcional)" .-> S[("🪣 S3<br/>Mis PDF")]
```

- El **front** (`web/`) solo muestra y recoge datos; nunca genera el PDF.
- La **API** (`api/`) es quien valida, sanea el HTML, guarda y genera el PDF.
- **Postgres** guarda las plantillas; corre en Docker.

## Tecnologías

### Front (`web/`)

| Tecnología | Para qué se usa |
|---|---|
| **React 19** + **TypeScript** | Interfaz por componentes, tipado estricto |
| **Vite** | Servidor de desarrollo y build |
| **aws-amplify** + **@aws-amplify/ui-react** | Sesión con Cognito, pantalla de inicio de sesión (`Authenticator`) y S3 (`aws-amplify/storage`) |
| **TanStack Query** | Estado del servidor: caché, carga/error, guardar, vista previa con cancelación (`useQuery` / `useMutation`) |
| **React Hook Form** + **Zod** | Formulario dinámico y su validación (esquema generado en runtime) |
| **CodeMirror** | Vista «Código» del editor |
| **Handlebars** | Detectar comodines (AST) y la vista previa con marcadores |
| **mammoth** | Importar Word (`.docx`) como HTML |
| **pdf.js** (`pdfjs-dist`) | Importar PDF (texto o páginas como imagen) y «Comparar PDF» (texto y render por página) |
| **diff** + **pixelmatch** | «Comparar PDF»: diff de texto por palabra (jsdiff) y de píxeles entre páginas |
| **openapi-typescript** | Tipos de la API generados desde `/api/openapi.json` |
| **oxlint** | Linter |

### API (`api/`)

| Tecnología | Para qué se usa |
|---|---|
| **Next.js 16** (route handlers) | Endpoints HTTP `/api/...` |
| **Zod** | Validar el JSON que entra |
| **aws-jwt-verify** | Verificar el access token de Cognito |
| **Drizzle ORM** + **Postgres 17** | Tabla `templates` y migraciones |
| **Handlebars** | Rellenar la plantilla con los datos (escapa el HTML) |
| **htmlparser2** | Saneado «quirúrgico»: quita `script`, `on*`… y deja el resto intacto |
| **Playwright** (Chromium) | Convertir el HTML rellenado en PDF, sin JS ni red |
| **LiteParse** (`@llamaindex/liteparse`) | Extraer el contenido del PDF (Markdown, texto, JSON), sin OCR ni red |
| **Vitest** + **PGlite** | Tests con un Postgres en memoria (sin Docker) |
| **Docker** + **Compose** | `db` → `migrate` → `api`, más `s3` (S3Mock) como S3 local |
| **@aws-sdk/client-s3** | Guardar y leer el HTML de las plantillas en S3 (S3Mock en local) |
| **AWS Lambda Web Adapter** + SDK de SSM | [Despliegue en Lambda](#desplegar-en-aws-lambda--neon--amplify-hosting): la misma API, con la cadena de conexión en SSM |

### Backend en la nube (`amplify/`)

| Tecnología | Para qué se usa |
|---|---|
| **Amplify Gen 2** (CDK) | Infraestructura como código: autenticación (Cognito, login con email), almacenamiento (S3) y, con `DEPLOY_API=1`, la API en Lambda |
| **Amplify Hosting** | Publicar `web/` (`amplify.yml`) |

## Inicio de sesión (Cognito)

Es **opcional**: sin las variables la web no muestra login; la API, en cambio, **falla cerrada**.

| Dónde | Variables | Sin ellas |
|---|---|---|
| `api/.env` | `COGNITO_USER_POOL_ID`, `COGNITO_CLIENT_ID` | `/api/templates*` y `/api/documents*` responden **503** |
| `api/.env` | `AUTH_DISABLED=1` (solo desarrollo) | — sin login y sin filtrar por usuario |
| `web/.env.local` | `VITE_COGNITO_USER_POOL_ID`, `VITE_COGNITO_CLIENT_ID` | la app funciona sin pantalla de login |

### Desplegar Cognito

Necesita una cuenta de AWS con credenciales configuradas y Node en la **raíz** del repo:

```bash
npm install                    # raíz: dependencias de Amplify
npx ampx sandbox --once        # crea user pool, identity pool y bucket; genera amplify_outputs.json (ignorado en git)
```

De `amplify_outputs.json` copia `auth.user_pool_id` y `auth.user_pool_client_id` a las variables de arriba. No son
secretos. La app **no** importa ese archivo. Para borrar lo creado: `npx ampx sandbox delete`.
`npm run typecheck:amplify` comprueba los tipos de `amplify/`.

### Qué hace cada lado

- **Web:** pantalla de inicio de sesión en español, **sin registro** (está cerrado en Cognito; las cuentas
  se crean desde AWS con `aws cognito-idp admin-create-user`), botón **Cerrar sesión** en la
  cabecera y el access token en cada petición. Cada usuario tiene su propia caché de TanStack Query: al salir o
  entrar otra cuenta (también desde otra pestaña) no queda nada del anterior. «Utilidades» queda detrás del login.
  La carpeta local recordada es del navegador, no del usuario.
- **API:** exige `Authorization: Bearer <access token>` (firma, emisor, caducidad, cliente y `token_use`).
  Sin token o inválido, **401**. Cada plantilla guarda su dueño (`owner` = `sub` de Cognito), que no sale en las
  respuestas; la de otro usuario responde **404**. `health`, `docs` y `openapi.json` son públicas. El token nunca se
  registra.
- **Plantillas anteriores al login** (o creadas con `AUTH_DISABLED=1`): quedan sin dueño y con login no se ven.
  Para asignarlas: `UPDATE templates SET owner = '<sub>' WHERE owner IS NULL;`
- Migración: `api/drizzle/0002_owner.sql` (la aplica el servicio `migrate`).

## Mis PDF (S3)

Con sesión iniciada y S3 configurado, junto al PDF generado aparece **Guardar** (no es automático) y en el menú de
usuario de la cabecera (botón de cuenta) la opción **Mis PDF**: nombre, fecha, tamaño, **Ver** y **Descargar** (URL firmada de 5 minutos) y **Borrar** con
confirmación. Sirve también para los borradores de la carpeta local.

- El navegador habla **directamente con S3** (`aws-amplify/storage`); la API no interviene.
- Almacenamiento `plantillasPdf` (`amplify/storage/resource.ts`): `pdfs/{identityId}/*` con leer, escribir y borrar
  solo para su dueño. Sin acceso de invitados ni de otros usuarios.
- Cada archivo se llama `<fecha de generación>_<nombre de la plantilla>.pdf`: no se pisan y guardar dos veces el mismo
  PDF no lo duplica.
- Los PDF contienen los datos del formulario y quedan en AWS hasta que **tú los borras o pasan 90 días**: la regla de
  ciclo de vida borra automáticamente todo lo del prefijo `pdfs/` a los 90 días; las subidas multipart incompletas se
  abortan a los 7. La regla se aplica **también a los PDF que ya existían** (cuenta la antigüedad del objeto, no la
  fecha del despliegue): al desplegarla se borrarán los de más de 90 días. Para cambiarlo, edita `PDF_RETENTION_DAYS`
  en `amplify/backend.ts`. Tope de tamaño: no existe en S3/IAM; el único límite es el de la API al generar el PDF (15 MB).

Para activarlo, despliega (`npx ampx sandbox --once`) y copia de `amplify_outputs.json` a `web/.env.local`:

| Variable | En `amplify_outputs.json` |
|---|---|
| `VITE_COGNITO_IDENTITY_POOL_ID` | `auth.identity_pool_id` |
| `VITE_S3_BUCKET` | `storage.bucket_name` |
| `VITE_S3_REGION` | `storage.aws_region` |

Sin las tres (o sin las del login) la función no aparece. `npx ampx sandbox delete` borra también el bucket y sus PDF.

## Desplegar en AWS (Lambda + Neon + Amplify Hosting)

Preparado, **no desplegado**. La API va en **Lambda** como imagen Docker (la etapa `lambda` de `api/Dockerfile`: la
misma de Compose más [AWS Lambda Web Adapter](https://github.com/aws/aws-lambda-web-adapter)), Postgres en **Neon**
(plan gratuito) y la web en **Amplify Hosting**. Sin VPC, NAT, RDS, Secrets Manager ni concurrencia aprovisionada.

La API está **desactivada por defecto**: solo se incluye con `DEPLOY_API=1`.

> ⚠️ Cuando ya esté desplegada, un `npx ampx sandbox` **sin** `DEPLOY_API=1` la **borra** (y la URL cambia al
> recrearla). Define `DEPLOY_API` y `CORS_ORIGINS` en cada despliegue.

Necesitas credenciales de AWS, Docker en marcha y Node 22 (`npm install` en la raíz). Comandos en PowerShell.

### 1. Base en Neon

Crea un proyecto en [Neon](https://neon.com), a ser posible en la misma región que AWS. Ofrece dos cadenas de
conexión: la **directa** (para migrar) y la **pooled**, con `-pooler` en el host (para la Lambda).

### 2. Migraciones

```powershell
cd api
npm install
$env:DATABASE_URL = Read-Host "Cadena DIRECTA de Neon"   # así no queda en el historial
npx drizzle-kit migrate
Remove-Item Env:DATABASE_URL
cd ..
```

### 3. Parámetro SSM con la cadena de conexión

En la consola de AWS, **en la región del despliegue**: Systems Manager → Parameter Store → **Create parameter**.

| Campo | Valor |
|---|---|
| Name | `/creador-plantillas/database-url` (otro nombre: define `DATABASE_URL_PARAM` al desplegar) |
| Tier | **Standard** (gratis) |
| Type | **SecureString**, clave `alias/aws/ssm` |
| Value | la cadena **pooled** de Neon |

La plantilla de CloudFormation solo lleva el nombre; la función lee el valor al arrancar
(`api/src/lib/secrets.ts`) y solo tiene permiso sobre ese parámetro.

### 4. Desplegar la API

```powershell
$env:DEPLOY_API = "1"
$env:CORS_ORIGINS = "http://localhost:5173"
npx ampx sandbox --once        # la primera vez construye y sube la imagen (~1 GB): tarda
```

La URL queda en `amplify_outputs.json` → `custom.apiUrl`. Comprueba `<URL>api/health` (`"db":"ok"`). Puedes probarla
ya desde la web local poniéndola en `VITE_API_URL` (`web/.env.local`).

### 5. Web en Amplify Hosting

`amplify.yml` publica **solo `web/`**; el backend se sigue desplegando desde tu equipo. Con los cambios subidos a
GitHub: consola de Amplify → **Create new app** → repositorio y rama → marca **monorepo** con raíz `web`, y añade:

| Variable | Valor |
|---|---|
| `AMPLIFY_MONOREPO_APP_ROOT` | `web` |
| `VITE_API_URL` | `custom.apiUrl` |
| `VITE_COGNITO_USER_POOL_ID` | `auth.user_pool_id` |
| `VITE_COGNITO_CLIENT_ID` | `auth.user_pool_client_id` |
| `VITE_COGNITO_IDENTITY_POOL_ID` | `auth.identity_pool_id` |
| `VITE_S3_BUCKET` | `storage.bucket_name` |
| `VITE_S3_REGION` | `storage.aws_region` |

Los valores salen de `amplify_outputs.json`; ninguno es secreto (acaban en el JavaScript público). Se fijan **al
compilar**: si cambian, vuelve a lanzar el build.

### 6. CORS

Con el dominio que te dé Hosting, repite el paso 4 con él:

```powershell
$env:DEPLOY_API = "1"
$env:CORS_ORIGINS = "https://<rama>.<id>.amplifyapp.com,http://localhost:5173"
npx ampx sandbox --once
```

### Qué se crea y cuánto cuesta

| Recurso | Detalle | Coste esperado (uso de práctica) |
|---|---|---|
| Lambda | x86_64, 2048 MB, 60 s, sin concurrencia reservada | 0 dentro de la capa gratuita |
| Function URL | pública (`NONE`; la API verifica el token), `RESPONSE_STREAM` | 0 |
| IAM | rol de la función y permiso sobre el parámetro | 0 |
| CloudWatch Logs | retención de 7 días | 0 con poco volumen |
| SSM Parameter Store | un SecureString estándar (lo creas tú) | 0 |
| ECR | imagen (~1,1 GB) en el repositorio de CDK `cdk-hnb659fds-container-assets-<cuenta>-<región>` | ~0,10 USD/mes **por cada versión guardada** |
| Amplify Hosting | build y ficheros estáticos | 0 dentro de la capa gratuita |
| Cognito y S3 | ya existían ([login](#inicio-de-sesión-cognito), [Mis PDF](#mis-pdf-s3)) | 0 con poco uso |
| Neon | plan gratuito | 0 |

Con el plan gratuito de la cuenta, lo que no cubra la capa gratuita se descuenta de los créditos. Las cifras son
orientativas: revisa **Billing** y crea un presupuesto de alerta.

**Imágenes en ECR:** cada despliegue con cambios en `api/` sube otra y no se borran solas. Para conservar solo las
dos últimas (**solo** si ningún otro proyecto CDK de esa cuenta y región usa imágenes: el repositorio es común), guarda
esto como `politica-ecr.json`:

```json
{ "rules": [{ "rulePriority": 1, "description": "solo las 2 ultimas",
  "selection": { "tagStatus": "any", "countType": "imageCountMoreThan", "countNumber": 2 },
  "action": { "type": "expire" } }] }
```

```powershell
aws ecr put-lifecycle-policy --repository-name cdk-hnb659fds-container-assets-<cuenta>-<región> --lifecycle-policy-text file://politica-ecr.json
```

### Borrar todo

1. `npx ampx sandbox delete` (API, logs, Cognito y bucket **con sus PDF**).
2. `aws ssm delete-parameter --name /creador-plantillas/database-url`
3. Borra las imágenes en ECR (consola → repositorio de CDK): no las quita el paso 1.
4. Consola de Amplify → la app de Hosting → **Delete app**.
5. Consola de Neon → borrar el proyecto.

### Límites conocidos

- **Arranque en frío:** la primera petición tras un rato tarda varios segundos (imagen grande y Neon dormido).
- **Petición máxima 6 MB** (en local, 10 MB). La rechaza AWS antes de llegar a la API, sin cabeceras CORS: la web la
  muestra como «API no disponible».
- **Cancelar** corta en el navegador, pero la Lambda termina el PDF igualmente.
- **Una petición por instancia.** Las cuentas nuevas pueden tener un límite bajo de concurrencia (**429**).
- **Chromium** arranca en cada PDF y, solo aquí, con `--single-process` (menos aislamiento; la plantilla sigue saneada,
  sin JavaScript y sin red).
- **Disco de solo lectura** salvo `/tmp`.
- **URL pública sin limitador:** cualquiera puede invocarla (sin token recibe 401) y gastar cuota; `health` despierta
  Neon. Si no la usas, bórrala.
- El parámetro SSM se lee al arrancar: tras cambiarlo, edita algo de la función (p. ej. su descripción en la consola)
  para que arranquen instancias nuevas.
- Las plantillas de tu base local no se copian a Neon.

## Tema claro y oscuro

Opción **Oscuro / Claro** en el menú de usuario de la cabecera; se recuerda en `localStorage` (`web/src/lib/theme.ts`). Cambia la
interfaz y el editor de código. La hoja del documento sigue blanca, como saldrá en el PDF.

## Utilidades

Pestaña **Utilidades**, con tres subpestañas. No dependen de la plantilla abierta y conservan archivos y
resultados al cambiar de pestaña.

### Comparar PDF

Elige dos PDF (A original, B nuevo) y compara su **texto** (diff por palabra, agregado en verde y
borrado en rojo), su **aspecto** (A, B y una imagen con los píxeles distintos en rojo, % de cambio por página) y
ambos textos **lado a lado**. Todo ocurre en el navegador con pdf.js: los PDF no se suben a ningún servidor.
Límites: 20 MB y 100 páginas por archivo; PDF con contraseña, dañado o sin texto (escaneado) se avisa sin romper. Las fuentes y recursos de pdf.js se sirven desde la propia app (sin CDN).

### Base64 ⇄ PDF

Pega un Base64 (solo, como `data:` URL o la respuesta JSON de la API con `pdfBase64`), o elige un
archivo `.txt`/`.json`, para ver y descargar el PDF. También al revés: elige un PDF y copia o descarga su Base64. Todo en el navegador, sin llamar a la API. Las descargas se llaman `documento-DD_MM_AA-HHMMSS`.

### PDF a texto

Elige un PDF y obtén su contenido en **Markdown**, **Texto** y **JSON** (pestañas, «Copiar» y descarga `.md`/`.txt`/`.json`). La extracción la hace la API (`POST /api/documents/extract`), igual que en «Rellenar»; el PDF no se guarda. Límite: 4 MB (la petición a Lambda admite 6 MB y el Base64 añade un 33 %).

## Carpeta local

Con el destino **En una carpeta de mi equipo** aparece una tarjeta de carpeta, encima de la plantilla: elegir una
carpeta (**Elegir carpeta**), abrir sus `.html` (**Archivos de la carpeta**, sin subcarpetas), editarlos, guardarlos en el
mismo archivo, rellenarlos y generar el PDF. **Cambiar carpeta…** y **Olvidar carpeta** están en el menú **⋯ Más**.

- Usa la **File System Access API** (`showDirectoryPicker`): **Chrome y Edge**. En Firefox y Safari se avisa y
  el resto de la app funciona igual. El navegador no da la ruta de la carpeta, solo su nombre.
- La carpeta se recuerda (IndexedDB); tras reabrir, el navegador puede pedir **Permitir acceso** con un clic.
- «Se guarda en:» elige **dónde guardar**: **En la aplicación** (la base) o **En una carpeta de mi equipo**. Un
  documento nuevo recuerda lo último elegido; uno abierto empieza en su origen.
- Cambiar el destino lleva el documento al otro sitio: **Guardar también en la aplicación** crea una plantilla **nueva**
  en la base (el archivo no cambia); **Guardar copia en la carpeta** crea un archivo y pasas a trabajar con él. No se pisa otro archivo,
  ni uno que haya cambiado en disco (el `.html` o su `.plantilla.json`), sin confirmar.
  Si conservas el `.plantilla.json`, se guarda solo el `.html` y tu nombre y obligatorias siguen «sin guardar».
- Con un archivo abierto, **Guardar cambios** escribe siempre en su carpeta, aunque después elijas otra con **⋯ Más >
  Cambiar carpeta…**; **⋯ Más > Guardar como archivo nuevo…** va a la elegida ahora.
- `contrato.html` = el HTML del editor, byte a byte. Nombre, categoría y variables (etiqueta, obligatoria) van
  aparte en `contrato.plantilla.json`; sin él, el `.html` se abre igual (todo obligatorio).
- Solo archivos UTF-8. Editar en la vista **Diseño** reescribe el HTML igual que con una plantilla de la base
  (p. ej. saltos de línea CRLF → LF).
- El archivo se muestra como el HTML importado: `iframe` sin scripts. No se modifica al abrirlo; el saneado de
  la API se aplica al guardarlo en la aplicación.
- **Rellenar formulario** funciona con el archivo **tal como está guardado**, sin subirlo a la base: el
  borrador viaja a `/api/documents/*`, que lo sanea y valida como al crear y no lo guarda. La pestaña
  «Postman» no aparece (su petición necesita el `id` de una plantilla guardada). Si el archivo usa una clave no
  válida (`{{cliente.nombre}}`, `{{ñ}}`) o más de 200 variables, la pestaña dice cuál sin llamar a la API.

## Categorías de plantillas

Cada plantilla puede ir en una categoría con niveles: `poliza > renovacion > cliente 1`. Se escribe en el campo
**Categoría (opcional)** (segunda línea de la barra) y se guarda con la plantilla; **Mis plantillas** las muestra como árbol.
(En la API el campo sigue llamándose `folder`.)

- La API recibe y devuelve `folder` (`"poliza/renovacion/cliente 1"`; también acepta `>`; `""` = sin categoría).
  Como `PUT` reemplaza todo, omitir `folder` la saca de su categoría.
- No hay tabla de carpetas: el árbol se **deriva** de las plantillas (`web/src/feature/templates/folders.ts`),
  así que una categoría existe mientras tenga alguna plantilla.
- Migración: `api/drizzle/0001_folder.sql` (la aplica el servicio `migrate`).

## El editor de plantillas (y por qué no TipTap)

**No se usa TipTap.** Se usó en el paso 2 y se retiró en el paso 3e (con sus dependencias).

- **Problema:** TipTap es un editor de *texto enriquecido*: **normaliza** el HTML a su propio esquema.
  Con plantillas reales (cientos de líneas de CSS, tablas, clases, `{{#each}}` dentro de `<tbody>`)
  cambiaba el diseño o descartaba partes al importar. Una plantilla de documento debe salir **idéntica**.
- **Solución:** editar el **documento real** en lugar de un modelo intermedio. Tres vistas sobre el
  **mismo** estado `html` (una sola fuente de verdad, en `HtmlTemplateWorkspace`):

| Vista | Archivo / librería | Cómo funciona |
|---|---|---|
| **Diseño** | `DesignEditor.tsx` | `iframe` con el HTML real que se vuelve **editable** (`body.contentEditable` + barra de formato): se escribe encima como en Word. Editor **no controlado**: carga una vez y avisa los cambios al padre (con debounce). |
| **Código** | CodeMirror (`@uiw/react-codemirror`) | El HTML en crudo con resaltado. |
| **Vista previa** | `DocumentPreview.tsx` + `preview.ts` (Handlebars) | La plantilla con cada `{{comodín}}` como **marcador** resaltado. |

- **Barra de formato** (`FormatToolbar.tsx` + `textFormat.ts`): estilo (Párrafo, Título 1–3), fuente, tamaño
  en pt (6–96), negrita/cursiva/subrayado, color, alineación, viñetas y numeración, interlineado y **quitar
  formato**. Muestra el valor de donde está el cursor (vacío si hay varios). Con texto seleccionado cambia solo
  ese texto; sin selección, el bloque. Escribe `style` (`<span>` o el bloque), sin `<font>`, y deja el resto
  del HTML como estaba ("Quitar formato" no toca los estilos de celdas, encabezado, pie ni bloques). Fuentes: solo **Arial, Times New Roman y Courier New**, porque el contenedor del PDF
  tiene sus equivalentes métricos (Liberation); otras saldrían distintas.
- **Insertar / Importar** (`InsertMenu.tsx`): junto a las vistas, agrupa **Imagen**, **Importar Word / PDF**
  e **Importar HTML**.
- **Zoom y móvil:** **Ajustar** adapta la hoja al ancho (por defecto en pantallas de hasta 700 px). En móvil la
  barra de formato muestra lo básico y el resto tras «Más», el destino y la categoría se pliegan y el panel de variables queda debajo del documento.
- **Panel:** dos grupos, **Insertar** (variables, lista, imagen, condición) y **Página** (encabezado y pie,
  tamaño y márgenes, marca de agua). Cada variable tiene un interruptor obligatoria / opcional.
- **Sangría** (`indent.ts`, botones de sangría o **Tab / Shift+Tab**): en párrafos, títulos y cajas, `margin-left` en
  pasos de 36pt (hasta 8, o hasta donde quepa); en celdas, `padding-left` (la tabla no se mueve); en listas,
  sublista o subir un nivel (en la primera viñeta se sangra la lista entera). No parte `{{#each}}`/`{{#if}}`.
  Solo se disminuye la sangría puesta con el editor (`data-sangria`): los márgenes propios no se tocan.
  Para salir del documento con el teclado: **Esc** y luego **Tab**.
- **Enlaces** (`link.ts`, botón de enlace o **Ctrl+K**): con texto seleccionado crea el enlace; con el cursor
  en uno permite cambiar la URL o quitarlo; sin selección inserta la propia dirección. Solo `http`, `https`,
  `mailto`, `tel` y comodines (`{{web}}`, `https://x.cl/{{id}}`); `ejemplo.com` pasa a `https://ejemplo.com`.
  En las vistas previas el clic no navega; en el PDF quedan clicables.
- **Deshacer / rehacer** (`designHistory.ts`): pila propia de la vista Diseño (botones y Ctrl+Z / Ctrl+Y).
- **`designDoc.ts`**: el parser HTML del navegador saca el texto `{{#each}}` fuera de una `<table>`
  («foster parenting»). Antes de cargar en el iframe se protegen los comodines y al salir se restauran.
- **`analyze.ts`**: detecta las variables con el **AST de Handlebars** (no con regex), igual que la API.
- **Encabezado y pie** (`headerFooter.ts` en `web/` y `api/`): se activan en el panel y van en el HTML
  como `<header data-pdf-header>` / `<footer data-pdf-footer>`. El PDF los repite en cada página, rellena sus
  comodines y numera con `<span class="pageNumber">` / `totalPages`. El margen se calcula según su alto
  (medido al ancho de la hoja elegida). Si margen superior + inferior pasan de **856 px** (Carta menos 200 px
  para el contenido), la API responde **422** (`encabezado_muy_alto`).
  La vista previa no pagina: aparecen una sola vez. No heredan el estilo de `body`: usar `style` propio.
- **Marca de agua** (`watermark.ts`, `WatermarkSection.tsx`): imagen con posición (3 × 3), tamaño e intensidad.
  Es un bloque `position: fixed` en el HTML, que Chromium repite en todas las páginas del PDF (la vista
  previa lo muestra una sola vez).
- **Tamaño de hoja** (`pageSize.ts`): **Carta**, **A4** u **Oficio** (21,6 × 33 cm), en **Tamaño y márgenes**.
  Cambia el ancho del editor y de las vistas previas, y el tamaño del PDF (`@page { size }`).
- **Márgenes de la hoja** (`margins.ts`, `MarginsSection.tsx`): arriba, abajo, izquierda y derecha (0–5 cm).
  Se guardan en el HTML como `<style data-pdf-margins>` con `@page`, así valen en todas las páginas. Si el
  encabezado o el pie necesitan más alto que el margen, manda su alto (la API pone su `@page` tras el doctype
  y al final de la plantilla, porque Chromium respeta el primer `!important`). No sirven para un PDF importado como imagen.
- **Salto de página** (`pageBreak.ts`): botón **Insertar salto de página** de la barra de la vista Diseño. Parte el párrafo en el
  cursor; en pantalla se ve como una franja entre hojas y en el PDF empieza una hoja nueva. Clic en la franja
  para quitarlo.
- **Listas** (`ListForm.tsx`, `lists.ts`): **Nueva lista** en el panel pide nombre y columnas e inserta una
  tabla (con bordes) o viñetas con `{{#each}}`. Si el cursor está dentro de un párrafo, este se parte (Diseño)
  o la lista va detrás (Código). Dentro de una tabla, de una lista o de un `{{#each}}`, la nueva se inserta
  **después** del contenedor más externo. Si no hay un sitio seguro (etiquetas o `{{#each}}` sin cerrar, cursor
  fuera de `<body>`), no inserta y avisa (`blockInsert.ts`).
- **Condiciones** (`ConditionForm.tsx`, `conditions.ts`): **Nueva condición** en el panel escribe
  `{{#ifEquals nota 1}}A{{else ifEquals nota 2}}B{{else}}C{{/ifEquals}}`. La vista previa del editor muestra
  todas las ramas; **Rellenar formulario** muestra solo la que corresponde al dato.
- **Tamaño y posición de imagen**: en **Diseño**, clic en la imagen → barra con ancho (5–100 %),
  izquierda/centro/derecha, **Texto al lado** (la imagen flota y el texto la rodea, también en el encabezado y el
  pie), subir/bajar un bloque (`imagePosition.ts`) y **Quitar**. Al subir una imagen queda seleccionada.
- **Imágenes** (`images.ts`, `ImageTools.tsx`): el botón **Imagen** del menú **Insertar / Importar** (o la sección **Imagen** del panel) inserta el archivo **dentro** del HTML
  (`data:`), porque el PDF se genera sin red. Las grandes se reducen a 1600 px (máx. ~500 KB cada una) y la
  plantilla completa admite hasta 3 MB. Si hay imágenes por URL, un aviso permite sustituirlas por el archivo.
- **Importar Word / PDF** (`importDocument.ts`, `ImportDocumentButton.tsx`): convierte el archivo en el
  navegador (no se sube) y **reemplaza** la plantilla actual, tras confirmar.
  - **Word `.docx`**: conserva títulos, negritas, listas, tablas e imágenes; pierde fuentes, colores,
    márgenes, encabezado y pie. El `.doc` antiguo hay que guardarlo como `.docx`.
  - **PDF, texto editable**: solo párrafos y títulos; tablas, columnas e imágenes se pierden. No sirve
    para PDF escaneados.
  - **PDF, como imagen**: cada página se ve igual (máx. 15), pero no se puede escribir encima; se puede
    añadir contenido antes o después, encabezado, pie y marca de agua.
- Detalle paso a paso: [`web/NOTAS.md`](web/NOTAS.md) (pasos 2, 3 y 3e).

## Estructura de carpetas

```text
creador-plantillas-app/
├── docker-compose.yml          db (Postgres) + migrate + api
├── package.json                solo el backend de Amplify (api/ y web/ tienen el suyo)
├── amplify.yml                 Amplify Hosting: publica web/
├── amplify/                    ── NUBE (Amplify Gen 2) ── backend.ts · auth/ · storage/ · api/ (Lambda)
├── CLAUDE.md                   plan por pasos y decisiones de diseño
├── postman/                    colección Postman (todos los endpoints + tests)
├── .claude/                    agentes de Claude Code (ver «Agentes de Claude Code»)
│   ├── agents/                 Explore · implementador · revisor
│   └── skills/                 orquestar · revisar
│
├── api/                        ── SERVIDOR (Next.js) ──
│   ├── Dockerfile              imagen con Chromium (Playwright); etapa `lambda` para AWS
│   ├── drizzle/                migraciones SQL generadas
│   ├── src/
│   │   ├── app/api/            un archivo route.ts por endpoint
│   │   │   ├── docs/                   GET  Swagger UI (probar la API)
│   │   │   ├── health/                 GET  estado
│   │   │   ├── openapi.json/           GET  especificación OpenAPI
│   │   │   └── templates/              GET lista · POST crear
│   │   │       └── [id]/               GET · PUT · DELETE
│   │   │           ├── render/         POST vista previa (HTML)
│   │   │           └── pdf/            POST generar PDF (cancelable)
│   │   ├── db/                 schema.ts (tabla) + conexión (config.ts: SSL y pool)
│   │   ├── lib/                lógica sin HTTP:
│   │   │   ├── auth.ts         verificar el token de Cognito y filtrar por dueño
│   │   │   ├── template.ts     saneado + detectar comodines
│   │   │   ├── imageData.ts    validación de imágenes data: (MIME, magic bytes, SVG, tope)
│   │   │   ├── render.ts       rellenar con Handlebars
│   │   │   ├── pdf.ts          Playwright: navegador reutilizado, timeout, límite de 3, cancelable
│   │   │   ├── extract.ts      LiteParse: contenido del PDF en un proceso aparte, de uno en uno
│   │   │   ├── schemas.ts      esquemas Zod de entrada/salida
│   │   │   ├── openapi.ts      documento OpenAPI
│   │   │   ├── logger.ts       logger propio (formato, escape, sin datos del usuario)
│   │   │   ├── secrets.ts      en Lambda, leer DATABASE_URL de SSM
│   │   │   ├── health.ts       comprobación de la BD
│   │   │   └── http.ts, env.ts errores { detail }, log por petición y configuración
│   │   ├── instrumentation*.ts arranque, apagado y errores del proceso
│   │   └── proxy.ts            CORS para el front
│   └── tests/                  Vitest (incluye un PDF real)
│
└── web/                        ── FRONT (Vite + React) ──
    ├── NOTAS.md                apuntes de cada paso (conceptos de React)
    └── src/
        ├── main.tsx, App.tsx   arranque y QueryClient
        ├── api/                client.ts (fetch + errores) y schema.d.ts (tipos generados)
        ├── lib/                logger.ts (consola, mismo formato que la API)
        └── feature/            una carpeta por funcionalidad:
            ├── auth/           inicio de sesión: configuración, puerta de entrada y «Cerrar sesión»
            ├── templates/      página, barra (abrir/guardar/borrar), api.ts, queries.ts
            ├── pdfs/           «Mis PDF»: guardar en S3, listar, ver/descargar y borrar
            ├── html-template/  editor: Diseño · Código · Vista previa, variables, importar
            ├── local/          plantillas en una carpeta del equipo (File System Access API)
            ├── utilities/      pestaña «Utilidades»: subpestañas compare/, base64/ y pdf-extract/
            ├── compare/        «Comparar PDF»: dos PDF locales, diff de texto + visual (sin subir nada)
            ├── base64/         «Base64 ⇄ PDF»: convierte en el navegador
            ├── pdf-extract/    «PDF a texto»: la API extrae Markdown, texto y JSON de un PDF
            ├── fill/           formulario dinámico, listas, vista previa en vivo, visor del PDF y su contenido
            ├── template/       tipos compartidos
            └── health/         indicador de conexión con la API
```

**Regla de organización:** por *funcionalidad*, no por tipo de archivo. Dentro de cada feature:
`api.ts` = llamadas HTTP puras, `queries.ts` = hooks de TanStack Query, `*.tsx` = componentes.

## Arrancar

```bash
# API + Postgres (Docker)
cp api/.env.example api/.env     # sin login: descomenta AUTH_DISABLED=1 (ver «Inicio de sesión»)
docker compose up --build        # http://localhost:3000/api/health (incluye S3Mock en 127.0.0.1:9090)

# Front
cd web
npm install                      # repetir tras traer cambios con dependencias nuevas
npm run dev                      # http://localhost:5173
```

Si 3000/5432 están ocupados: `DB_PORT=55432 API_PORT=3010 docker compose up --build`
y en `web/.env.local`: `VITE_API_URL=http://localhost:3010`.

Los puertos de `db`, `s3` y `api` se publican solo en `127.0.0.1` (`docker-compose.yml`): no son accesibles desde otras
máquinas. Para exponerlos en la red, cambia el mapeo de `ports` (p. ej. `"${API_PORT:-3000}:3000"`), sabiendo que `db`
usa credenciales de desarrollo (`app`/`app`).

### Desarrollo local (sin contenedor de API)

```bash
DB_PORT=55432 docker compose up -d db s3   # api/.env: HTML_* de .env.example
cd api && npx drizzle-kit migrate && npm run dev -- -p 3010   # api/.env -> DATABASE_URL :55432
cd web && npm run dev -- --port 5173 --strictPort
cd web && npm run gen:api        # regenera src/api/schema.d.ts desde /api/openapi.json
```

## API

| Método | Ruta | Descripción |
|---|---|---|
| GET | `/api/health` | Estado: `{ status, db, chromium }`; **503** si la BD no responde |
| GET | `/api/templates` | Listar plantillas (sin `html`; no lee S3) |
| POST | `/api/templates` | Crear `{ name, html, variables }` |
| GET | `/api/templates/:id` | Obtener una plantilla |
| PUT | `/api/templates/:id` | Reemplazar `{ name, html, variables }` |
| DELETE | `/api/templates/:id` | Eliminar |
| POST | `/api/templates/:id/render` | Vista previa `{ data }` → `{ html }` (no exige obligatorios) |
| POST | `/api/templates/:id/pdf` | Generar PDF `{ data, formats? }` → `{ filename, pdfBase64, extracted?, extractionError? }` |
| POST | `/api/documents/render` | Vista previa de un borrador sin guardarlo `{ name, html, variables, data }` → `{ html }` |
| POST | `/api/documents/pdf` | PDF de un borrador sin guardarlo `{ name, html, variables, data, formats? }` |
| POST | `/api/documents/extract` | Contenido de un PDF `{ pdfBase64 }` (máx. 4 MB ya decodificado; 413 `pdf_grande`) → `{ extracted?, extractionError? }` (Markdown, texto y JSON) |
| GET | `/api/openapi.json` | Especificación OpenAPI (contrato) |
| GET | `/api/docs` | **Swagger UI**: leer y probar la API en el navegador |

- Comodín = expresión Handlebars en el HTML: `{{cliente-nombre}}`, `{{#if x}}`, `{{#each coberturas}}`, `{{#ifEquals medio-pago 1}}`.
- Variable: `{ key, label, required }` (`required` por defecto `true`). Errores: `{ detail }` (422 si la plantilla
  es inválida o falta un dato obligatorio, 409 si ya tienes 200 plantillas, 413 si el PDF generado es demasiado
  grande, 504 si el PDF tarda demasiado, 499 si el cliente cancela).
- **422 `variable_no_permitida`:** una variable (`{{__proto__}}`, `{{constructor}}`, `{{prototype}}`, también como parte de
  una ruta) se rechaza al **guardar** (también un borrador en `/api/documents/*`, que analiza igual): «Nombre de variable no permitido».
  Al leer plantillas antiguas que ya las tuvieran, simplemente se ignoran.
- **413 `imagen_grande`:** al guardar (`POST`/`PUT`; también en la vista previa y el PDF de un borrador) una plantilla con una imagen `data:` **auténtica** de más de 1,5 MB, la
  API responde 413 «Una imagen pesa más de 1,5 MB…» en vez de quitarla en silencio. Las imágenes inválidas (el contenido no
  es el MIME declarado) o los SVG con scripts, `on*`, URLs externas, `<!ENTITY`… se siguen quitando al sanear.
- **Autenticación:** `/api/templates*` y `/api/documents*` piden `Authorization: Bearer <access token>`
  (**401**; **503** sin configurar). Ver [Inicio de sesión](#inicio-de-sesión-cognito).
- **Quién puede escribir o pedir trabajo** (`POST`/`PUT`/`DELETE`): **403** si llega un `Origin` que no está en
  `CORS_ORIGINS` ni es el de la propia API; **415** si el cuerpo no es `application/json` (usa
  `-H "Content-Type: application/json"` con curl). Sin `Origin` (curl, Postman) funciona igual.
- `CORS_ORIGINS` (lista separada por comas) se normaliza en la API: se quitan espacios y las `/` finales de cada origen.
- Límites: cuerpo de hasta 10 MB (**413**); `/api/documents/render` atiende 3 a la vez y encola 20 (**429**).
- **422 `plantilla_demasiado_grande`:** el render cuenta las vueltas de todos los `{{#each}}` y los caracteres que
  generan; si pasa de **100 000 vueltas** o **20 000 000 de caracteres** se rechaza (listas anidadas o bloques repetidos).
- **422 `campo_anidado_en_lista`:** al guardar (y en los borradores), `{{cliente.nombre}}` dentro de un `{{#each}}` se
  rechaza; usa campos simples. `{{this.x}}` y `{{x}}` valen; `{{../x}}` cuenta como variable de primer nivel.
- **Helper `{{log}}` desactivado:** no se registra (escribiría datos del usuario en los logs); usarlo con argumentos da
  422 `render_fallido` al renderizar.
- **PDF:** plazo total de **20 s** desde que toma turno (**504** `pdf_timeout`) y, además de 3 simultáneos (1 en
  Lambda), cola máxima de **20** (**429** `cola_llena`).
- Topes: **200 plantillas por usuario** (`POST /api/templates` -> **409** `limite_plantillas`; sin login no aplica) y
  PDF generado de **15 MB** y **200 páginas** como máximo (**413** `pdf_grande` / `pdf_paginas`, en `/pdf` de plantillas y
  de borradores). Las páginas se cuentan con los objetos `/Type /Page` del PDF de Chromium.
- Cada plantilla trae `dataMapping`: el molde de datos para rellenarla, calculado del HTML:

```json
"dataMapping": {
  "asegurado": "",
  "coberturas": [{ "codigo": "", "descripcion": "" }]
}
```

### Copiar la petición desde la app (Postman)

En **Rellenar formulario → 📮 Postman**:

1. Pulsa **Rellenar con datos de prueba** (o escribe tus datos).
2. En Postman crea una petición `POST` con la URL copiada (p. ej. `http://localhost:3000/api/templates/32/pdf`).
3. **Body → raw → JSON** y pega el resultado de **Copiar JSON**.
4. Con login: en **Headers** añade `Authorization: Bearer <access token>`. El token está en DevTools → Network →
   una petición a la API → Request Headers (caduca; 1 h por defecto).

Para recibir además el contenido del PDF, agrega `"formats": ["markdown","text","json"]` junto a `"data"`.
Si faltan datos obligatorios, la pestaña lo avisa: la API responderá `422`.

### Rellenar el formulario desde un JSON

En **Rellenar formulario → 📥 Rellenar desde JSON**, pega el JSON o elige un archivo. Acepta los dos formatos:

```jsonc
{ "data": { "cliente": "Ana" }, "formats": ["json"] }   // el de la pestaña Postman
{ "cliente": "Ana" }                                     // o solo los datos
```

- Si `data` es un objeto, se toma como envoltorio (una variable nunca es un objeto).
- **Reemplaza** todo el formulario; lo ausente queda vacío. Lo que la plantilla no usa se ignora.
- Si ninguna clave coincide con la plantilla, muestra un error y no toca nada. Si el formulario ya tiene datos,
  pide confirmación.
- Una alerta lista los obligatorios que faltan (variables, listas sin filas y columnas vacías por fila), se
  actualiza al completarlos y se cierra cuando no queda nada.
- Los números se copian tal como están escritos (`1.50`, `12345678901234567890`), los booleanos pasan a texto y
  `null` queda vacío. Avisa de tipos incorrectos y recorta a los límites de
  la API (10 000 caracteres por texto, 500 filas).

### Contenido del PDF (`formats`)

`POST /api/templates/:id/pdf` acepta `formats` (máx. 3: `"markdown"`, `"text"`, `"json"`). Sin él, la respuesta
no cambia.

```jsonc
// { "data": { ... }, "formats": ["markdown", "json"] }
{
  "filename": "Carta.pdf",
  "pdfBase64": "JVBERi0...",
  "extracted": { "markdown": "# Título ...", "json": "{\n  \"pages\": [ ... ] }" }, // "text" si se pide
  "extractionError": "..."   // solo si la extracción falló o quedó incompleta
}
```

- `json` es un **string** JSON indentado: `{ pages: [{ page, width, height, textItems: [{ text, x, y, width,
  height, fontName, fontSize }] }] }` (puntos, origen arriba a la izquierda).
- **El PDF manda:** si la extracción falla o tarda demasiado, responde **200** con el PDF y `extractionError`.
- Lo hace **LiteParse** sobre el PDF ya generado, **sin OCR ni red**, en un proceso aparte: de uno en uno, 4 s
  por parseo (se mata el proceso), 5 s contando la cola y máximo 200 páginas.
- **Límite de diseño:** con `formats` la respuesta, PDF incluido, **espera a la extracción**: como máximo esos
  5 s. La cola es compartida, así que los parseos de otras peticiones también consumen ese plazo.
- Si el cliente cancela responde `499`, pero un parseo ya empezado termina solo (o lo mata el límite de 4 s).
- El Markdown se **reconstruye** desde la posición del texto: las tablas con bordes salen bien, pero las viñetas
  de las listas `<ul>` se pierden (quedan como un párrafo) y una tabla sin bordes puede perder su cabecera.

### Vista previa y cancelación

- **Vista previa en vivo** (pestaña «Rellenar»): 400 ms después de dejar de escribir se pide `/render` y el
  HTML se muestra en un `<iframe sandbox="">`. Las peticiones que quedan viejas se abortan.
- **Cancelar PDF**: el botón aborta la petición; la API detecta el corte, deja de generar y responde `499`.
- **Diferencia con el PDF:** el iframe de la vista previa **sí puede cargar recursos remotos** de la
  plantilla (imágenes, fuentes, CSS), mientras que el PDF se genera **sin red**. Una imagen por URL se ve
  en la vista previa y no en el PDF: el editor lo avisa (usar **🖼 Imagen**). Además, la vista previa no pagina
  ni aplica `@media print`.

### OpenAPI y Swagger UI

`/api/openapi.json` es el **contrato** de la API (rutas, cuerpos, respuestas). Se genera en
`api/src/lib/openapi.ts` a partir de los **mismos esquemas Zod** que validan las peticiones, así que no se desfasa.

- **Tipos del front:** `cd web && npm run gen:api` lo lee y escribe `src/api/schema.d.ts`.
- **Swagger UI:** http://localhost:3010/api/docs (dev) o http://localhost:3000/api/docs (Docker).
  Lista los endpoints y con **Execute** hace la petición real (mismo origen, sin CORS).
  Es un HTML que carga `swagger-ui-dist` (versión fijada) desde CDN: sin dependencias npm.
  Con login, pega el access token en **Authorize**.

### Colección Postman

[`postman/templates-api.postman_collection.json`](postman/templates-api.postman_collection.json):
Postman → **Import** → elegir el archivo. Variable `baseUrl` = `http://localhost:3010` (dev) o `:3000` (Docker).

| Carpeta | Peticiones |
|---|---|
| 1 · Sistema | Health, OpenAPI |
| 2 · Plantillas | Crear (guarda `templateId`), Listar, Obtener, Reemplazar (PUT, comprueba el saneado de `<script>`) |
| 3 · Vista previa y PDF | Vista previa sin obligatorios, Generar PDF (pestaña **Visualize** muestra el PDF), PDF con contenido extraído, PDF solo Markdown / Texto / JSON |
| 4 · Errores | 422 falta dato, 422 Handlebars inválido, 422 variable sin definir, 404, 404 en vista previa, 422 formato no soportado |
| 5 · Limpieza | Eliminar y comprobar 404 |

La colección no envía token: úsala con `AUTH_DISABLED=1` o añade la autorización **Bearer Token** a la
colección.

Cada petición trae **tests**. Ejecutarla entera (Runner de Postman o por consola):

```bash
npx newman run postman/templates-api.postman_collection.json            # 20 peticiones, 45 asserts
npx newman run postman/templates-api.postman_collection.json --env-var baseUrl=http://localhost:3000
```

### Seguridad del PDF (por capas)

1. **Zod** valida los datos.
2. **Handlebars** escapa los valores (`<script>` sale como texto).
3. El HTML rellenado se **vuelve a sanear**.
4. **Chromium** imprime **sin JavaScript y sin red**.

### Imágenes `data:` (anti «PHP disfrazado de JPG»)

Las imágenes no se guardan como fichero: viajan como `data:` URI dentro del HTML. El saneado
(`api/src/lib/imageData.ts`, integrado en `template.ts`) valida cada `data:` de `src`, `srcset`, `poster`,
`href`, `xlink:href` y de los `url(...)` de `style` y `<style>`:

- MIME permitido: png, jpeg/jpg, gif, webp, svg+xml (cualquier otro `data:` se quita).
- **Magic bytes** reales del formato declarado (un `image/jpeg` con `<?php ...` se descarta).
- SVG solo si es inerte: sin `<script>`, `on*=`, `foreignObject`, `javascript:`, entidades ni referencias externas.
- Tope de 1,5 MB por imagen decodificada.

Lo inválido se **elimina** (el atributo, o solo ese `url()`); la petición no se rechaza. Las URLs http(s) no se tocan.

## Logs

Logger propio (`api/src/lib/logger.ts`), sin dependencias; el resto del código solo usa `log.*`, así que
cambiar a Pino toca un archivo. **Una línea por evento**:

```text
2026-11-30T18:49:59.664Z [INFO][pdf.htmlToPdf][req=505cb8] PDF cancelado por el cliente templateId=10 ms=5 fase=cola
└ fecha ISO ───────────┘ └tipo┘└ función ──┘ └ petición ┘ └ mensaje ───────────────┘ └ clave=valor ─────────────┘
```

- Tipos: `DEBUG`, `INFO`, `WARN`, `ERROR`, `FATAL`. En `ERROR`/`FATAL` la pila va debajo, indentada.
- `[req=…]`: id de la petición. Viaja en la cabecera `X-Request-Id` y el front lo muestra en el error:
  «Plantilla no encontrada (código 74f226)».

| Variable (`api/.env`) | Efecto |
|---|---|
| `LOG_LEVEL` | `debug`, `info`, `warn`, `error`, `fatal` o `silent`. Sin definir: `debug` en desarrollo, `info` en producción (en tests, silencio) |
| `LOG_FILE` | Además de la consola, añade a ese archivo. Si no se puede escribir avisa una vez y sigue. No rota |

| Función | Qué registra |
|---|---|
| `server.start`, `db.check` | Arranque (Node, entorno, config sin credenciales) y conexión a la BD |
| `process.signal`, `process.exit` | Apagado |
| `process.uncaughtException`, `process.unhandledRejection` | `FATAL` (una conexión cortada por el cliente es `WARN`) |
| `next.onRequestError` | Errores que Next captura fuera de los handlers |
| `db.pool`, `db.query` | Conexión nueva (`DEBUG`) o perdida (`ERROR`); consultas de más de 500 ms (`WARN`) |
| `http.request` | Método, ruta, estado y ms. 400/404/422 `WARN` con `motivo`; 499 `INFO`; 5xx `ERROR`. Health, vista previa, docs y OpenAPI: `DEBUG` si van bien |
| `proxy.cors` | Origen rechazado (`WARN`) |
| `template.sanitize` | Cuántos elementos y atributos se quitaron al guardar (`WARN`) |
| `templates.create` / `update` / `delete` | `INFO` con el id |
| `pdf.queue`, `pdf.getBrowser`, `pdf.htmlToPdf` | Cola, arranque y caída de Chromium, duración y bytes, cancelado, timeout |
| `pdf.extract` | Extracción del contenido: duración y páginas; recortada, fallo o timeout (`WARN`); cancelada |

**Nunca se registra:** valores del formulario, HTML, Base64, contraseñas, `DATABASE_URL`, nombres de plantilla
o de archivo, ni el **mensaje** de las excepciones (Handlebars, Zod, pg o Playwright pueden citar el HTML o los
parámetros): solo nombre, código (`ECONNREFUSED`, SQLSTATE…), tabla y pila. Los saltos de línea se escapan para
que nadie pueda falsificar líneas.

**Verlos:**

```bash
docker compose logs -f api                       # Docker
docker compose logs api | grep "req=a1b2c3"      # todo lo de una petición
npm run dev -- -p 3010                           # dev: salen en esa terminal
```

En el navegador (DevTools → Console) el front registra `api.apiFetch`: petición fallida, cancelada o API no
disponible, con el mismo formato.

## HTML de las plantillas (S3)

**Decisión:** el HTML de las plantillas sale de Postgres y va a un bucket S3 propio de la API. La BD conserva solo
metadatos (`name`, `folder`, `variables`, fechas, dueño) más `html_key` (`templates/{uuid}.html`, uuid nuevo en cada
guardado) y `data_mapping` (calculado al guardar, para que el listado no lea S3). Migración `0003_html_s3`: `html` pasa
a ser nullable (legado), se añaden `html_key` y `data_mapping`. El contrato público no cambia.

El HTML de las plantillas se guarda en un bucket S3 propio de la API (variable `HTML_BUCKET`, salida `HtmlBucketName`),
privado, cifrado, solo HTTPS y sin versionado. Se conserva (RETAIN) al borrar el stack. La Lambda solo puede
GetObject/PutObject/DeleteObject sobre `templates/*` (sin ListBucket, por lo que una clave inexistente da 403, no 404).
El bucket solo existe con `DEPLOY_API=1`.

- **Escritura (POST/PUT):** sanear y analizar → subir a S3 con clave nueva → insertar/actualizar la fila. Si la BD falla,
  se borra el objeto nuevo; tras un PUT se borra el viejo; tras un DELETE, el objeto (siempre «best effort», se registra
  el fallo sin HTML). Un fallo de borrado deja un objeto huérfano, nunca una fila sin contenido.
- **Lectura:** detalle, vista previa y PDF usan `loadHtml(row)` (`html_key` → S3; si no, la fila legada con `html`).
  Una clave que no existe (S3 responde 403 o NoSuchKey) da 500 «El contenido de la plantilla no está disponible».
- **Falla cerrado:** sin `HTML_BUCKET`, crear/editar responde **503** «Almacenamiento no configurado» (no hay respaldo en
  la BD). Las filas legadas se siguen leyendo.
- **Variables** (`api/.env.example`): `HTML_BUCKET`; solo en local `HTML_S3_ENDPOINT`, `HTML_S3_ACCESS_KEY`,
  `HTML_S3_SECRET_KEY`. **Región del cliente S3:** `HTML_S3_REGION`, si no `AWS_REGION` (la del stack en Lambda) y, si
  tampoco, `us-east-1`. En Lambda, sin claves: credenciales del rol.
- **Nombre estable del bucket (despliegue, `amplify/api/resource.ts`):** las `html_key` de la BD apuntan al bucket por
  nombre. Si el stack se recrea y el bucket se autogenera, nace otro y las plantillas quedan huérfanas. Fija
  `HTML_BUCKET_NAME` (único en todo S3, p. ej. `creador-plantillas-html-<cuenta>-<región>`) al desplegar; si el bucket
  **ya existe** (se conserva al borrar el stack, o es el autogenerado actual: míralo en la salida `HtmlBucketName`), añade
  `HTML_BUCKET_EXISTING=1` para importarlo en vez de crearlo. `HTML_BUCKET_EXISTING=1` sin nombre falla. Sin
  `HTML_BUCKET_NAME` se autogenera (solo para sandboxes desechables).
- **S3Mock local:** `docker compose up` levanta `s3` (`adobe/s3mock`, **fijada por digest** `sha256:…` en `docker-compose.yml` para que una `latest` nueva no rompa el arranque; API en `127.0.0.1:9090`, sin consola web, claves `dev`,
  **solo desarrollo**) que crea el bucket `plantillas-html`. Datos en el volumen `s3data`. Puerto: `S3_PORT`.
- **Migrar plantillas existentes** (idempotente; solo filas con `html` y sin `html_key`; deja `html` en NULL):

  ```bash
  cd api
  DATABASE_URL=... HTML_BUCKET=... npm run migrate:html -- --dry-run   # solo lista, no escribe
  DATABASE_URL=... HTML_BUCKET=... npm run migrate:html                # migra (añade HTML_S3_* en local: endpoint `http://localhost:9090`, claves `dev`)
  ```

  **Orden al desplegar (con plantillas ya guardadas):** (1) haz una **copia de la BD** (Neon); (2) aplica la migración
  `0003` (`npx drizzle-kit migrate`; el servicio `migrate` de Docker la aplica sola): solo añade columnas y permite
  nulos, así que la API antigua sigue funcionando; (3) despliega la **API nueva** (lee `html_key` y también filas
  legadas con `html`; **no** la despliegues antes de migrar: consulta `html_key`/`data_mapping`, que no existen hasta
  entonces, y respondería 500); (4) `npm run migrate:html -- --dry-run` y revisa la lista; (5) sin `--dry-run`.
  `migrate:html` deja `html` en NULL: si lo ejecutas antes de desplegar la API nueva, la antigua vería plantillas vacías.
- **Riesgo conocido:** BD y S3 no son transaccionales; los huérfanos son posibles y baratos. Si hiciera falta, un
  barrido que compare `templates/*` con `html_key` los limpia.

## Tests de la API

```bash
cd api
npm install
npm test                    # Vitest + PGlite (Postgres en memoria, sin Docker)
npm run db:generate         # nueva migración tras cambiar src/db/schema.ts
```

Front: `cd web && npm test` (Vitest, entorno `node`, funciones puras).

## Agentes de Claude Code

Configurados en `.claude/`. Se cargan al abrir la sesión en la carpeta del repo.

| Nombre | Qué hace | Cuándo |
|---|---|---|
| Skill `orquestar` | Un líder planea y revisa; `Explore` lee y `implementador` escribe | Tareas grandes |
| Skill `revisar` | Corre las pruebas y lanza `revisor` (solo lectura), que intenta romper los cambios | Al escribir `/revisar` |

```mermaid
flowchart TB
  U([Usuario])

  subgraph ORQ["Skill orquestar · desarrollar"]
    L1["Líder<br/>planea, reparte y revisa"]
    E["Explore · Haiku<br/>solo lectura"]
    I["implementador · Sonnet<br/>escribe código y docs"]
    L1 -->|pregunta| E
    E -->|conclusiones| L1
    L1 -->|encargo| I
    I -->|informe| L1
  end

  subgraph REV["Skill revisar · probar"]
    L2["Líder<br/>corre tipos, lint y tests"]
    R["revisor · Opus<br/>solo lectura, intenta romperlo"]
    V["Líder<br/>comprueba cada hallazgo"]
    L2 -->|diff| R
    R -->|hallazgos| V
  end

  U -->|tarea grande| L1
  U -->|"/revisar"| L2
  L1 -->|resultado| U
  V -->|informe| U
  U -.->|elige qué corregir| L1
```

| Agente | Modelo | Herramientas | Definición |
|---|---|---|---|
| `Explore` | Haiku | Leer y buscar | `.claude/agents/Explore.md` |
| `implementador` | Sonnet | Leer, escribir y terminal | `.claude/agents/implementador.md` |
| `revisor` | Opus | Leer y buscar | `.claude/agents/revisor.md` |

El **líder** es la sesión principal: no es un agente aparte. Las preguntas y los cambios pequeños los hace
directo, sin agentes. `implementador` no hace commit ni push, y `revisor` no corrige nada.

---

<details>
<summary><strong>Diagramas detallados</strong> (flujos y componentes)</summary>

### Qué pasa al escribir en el formulario (vista previa)

```mermaid
sequenceDiagram
  actor U as Usuario
  participant F as Formulario (React Hook Form)
  participant L as LivePreview
  participant Q as TanStack Query
  participant A as API Next.js

  U->>F: escribe
  F-->>L: useWatch (valores)
  L->>L: useDebouncedValue (400 ms)
  L->>Q: nueva queryKey (id, updatedAt, datos)
  Q->>A: POST /api/templates/:id/render (con signal)
  opt sigue escribiendo antes de la respuesta
    Q--xA: aborta la petición vieja
  end
  A-->>Q: { html }
  Q-->>L: data -> iframe sandbox (mientras tanto, la anterior)
```

### Qué pasa al pulsar «Generar PDF»

```mermaid
sequenceDiagram
  actor U as Usuario
  participant F as Formulario (React Hook Form)
  participant Q as TanStack Query
  participant A as API Next.js
  participant C as Chromium (Playwright)

  U->>F: Generar PDF
  F->>F: Zod valida (si falla: errores en los campos)
  F->>Q: pdf.generate(id, data)
  Q->>A: POST /api/templates/:id/pdf
  A->>A: valida datos · Handlebars rellena · re-sanea
  A->>C: HTML (sin JS, sin red)
  C-->>A: bytes del PDF
  A-->>Q: { filename, pdfBase64 }
  Q-->>F: pdf.data -> PdfViewer (Blob URL + descarga)
  opt «Cancelar»
    U->>Q: controller.abort()
    Q--xA: corta la conexión
    A->>C: cierra el contexto (responde 499)
    Q-->>F: «Generación cancelada»
  end
```

### Qué pasa al pulsar «Guardar»

```mermaid
sequenceDiagram
  actor U as Usuario
  participant W as Workspace (React)
  participant Q as TanStack Query
  participant A as API Next.js
  participant P as Postgres

  U->>W: clic en Guardar
  W->>Q: save.mutate({ id, input })
  Q->>A: PUT /api/templates/:id (POST si es nueva)
  A->>A: Zod valida · sanea · detecta {{variables}}
  alt plantilla inválida
    A-->>Q: 422 { detail } -> error en la barra
  else ok
    A->>P: UPDATE templates
    A-->>Q: 200 plantilla guardada
    Q->>Q: setQueryData(detalle) + invalidar lista
    Q-->>W: «✓ Guardado»
  end
```

### Componentes del front

```mermaid
flowchart TB
  App --> Page["TemplateEditorPage<br/>useTemplate(id) · pestañas"]
  Page --> WS["✎ HtmlTemplateWorkspace<br/>estado del borrador: name, html"]
  Page --> Utils["🧰 UtilitiesPage<br/>subpestañas"]
  Utils --> Cmp["🔍 ComparePage<br/>comparePdfs · AbortController · sin servidor"]
  Utils --> B64["🧩 Base64Page<br/>Base64ToPdf · PdfToBase64 · PdfViewer"]
  WS --> Local["LocalFolderBar<br/>useLocalFolder() · useLocalFiles()"]
  Page --> Fill["📝 FillTemplate<br/>useGeneratePdf() · useTemplateForm()"]
  WS --> Bar["TemplateBar<br/>abrir · guardar · borrar"]
  WS --> Design["DesignEditor"]
  WS --> Code["CodeMirror"]
  WS --> Prev["DocumentPreview"]
  WS --> Vars["HtmlVariablePanel"]
  Fill --> Form["DynamicForm<br/>+ ListField"]
  Form --> Json["FillFromJsonDialog · ImportAlert<br/>rellenar desde JSON"]
  Fill --> Live["LivePreview<br/>useWatch · useTemplatePreview()"]
  Fill --> Viewer["PdfViewer"]
  Fill --> Postman["PostmanRequest<br/>useWatch · JSON para Postman"]
```

- **Estado del servidor** (plantillas, vista previa, PDF) y **disco** (carpeta local) → TanStack Query. **Borrador** → `useState`. Lo demás se **deriva**.

### Modelo de datos

```mermaid
erDiagram
  TEMPLATES {
    integer id PK
    varchar name "max 150"
    text html "legado: HTML en la BD (null si esta en S3)"
    text html_key "templates/uuid.html en S3, nullable"
    jsonb data_mapping "molde de datos, nullable"
    jsonb variables "key, label, required"
    text owner "sub de Cognito, nullable, indexado"
    timestamptz created_at
    timestamptz updated_at
  }
```

</details>
