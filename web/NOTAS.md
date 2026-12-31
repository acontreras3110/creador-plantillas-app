# Notas de aprendizaje — generador de documentos

## Paso 2 · Editor TipTap + toolbar ✅
Código: `src/feature/editor/` (`extensions.ts`, `TemplateEditor.tsx`, `Toolbar.tsx`), `App.tsx`.

- **El editor tiene su propio estado**, fuera de React (documento de ProseMirror: texto,
  cursor, selección, historial de deshacer). Funciona como un input **no controlado**:
  - `content: initialHtml` -> solo el contenido **inicial** (como `defaultValue`).
  - `onUpdate` -> el editor **avisa** de cada cambio; lo subimos al padre con `onChange(html)`.
  - ❌ Controlarlo (`setContent(html)` en cada cambio) recrea el documento: salta el cursor y
    se pierde el deshacer. ✅ Fuente de verdad = el editor; React guarda una **copia**.
- `onCreate` también avisa: TipTap **normaliza** el HTML inicial (el `<pre>` muestra el real).
- **`useEditor`** crea la instancia una vez por montaje y la conserva entre renders.
- **`useEditorState({ editor, selector })`**: suscribirse a datos de un store externo.
  Re-renderiza la toolbar solo si el resultado del selector cambia (¿negrita activa?, ¿se
  puede deshacer?). Misma idea que los selectores de Redux/Zustand.
- **Comandos**: `editor.chain().focus().toggleBold().run()`. `focus()` devuelve el cursor
  al texto tras pulsar el botón.
- **Extensiones alineadas con la API**: `code`, `codeBlock` y `link` desactivados porque la
  allowlist de la API los borraría al guardar.
- **Props**: `Toolbar` recibe `editor`; `ToolButton` es un componente "tonto" (todo por props,
  `active`/`disabled` opcionales con valor por defecto). `aria-pressed` sirve para
  accesibilidad y para el CSS.
- **Estado derivado**: `html.length` se calcula en el render, no se guarda.

🔍 Pruébalo: escribe y mira el `<pre>` cambiar a cada tecla. Pon el cursor dentro de un texto en
negrita: el botón **B** se ilumina solo (eso es `useEditorState`). React DevTools ->
Components -> `App` -> hook `State`: es la copia del HTML.

## Paso 3 · Comodines como nodo propio + panel de variables ✅
Código: `feature/editor/VariableNode.ts`, `feature/editor/VariablePanel.tsx`,
`feature/template/types.ts`, `App.tsx`.

- **Nodo personalizado** (`Node.create`): `group: 'inline'`, `atom: true` (indivisible: se
  selecciona y borra entero, el cursor no entra). ❌ Texto `{{x}}` se puede romper a medias;
  ✅ un nodo no, y listar las variables usadas = recorrer el documento.
- Traducción en ambos sentidos:
  - `parseHTML`: `<span data-variable>` -> nodo (al cargar una plantilla, vuelven a ser chips).
  - `renderHTML`: nodo -> `<span data-variable="key">{{key}}</span>` (lo que espera la API).
  - `addAttributes`: el dato `key` <-> atributo `data-variable`.
- **Comando propio** `insertVariable(key)` + `declare module '@tiptap/core'` (module
  augmentation) para que TS lo conozca en `editor.chain()...`.
- **Lifting de la instancia**: `useEditor` pasó de `TemplateEditor` a `App`, porque el panel
  (insertar) y la vista (variables usadas) necesitan el editor. `TemplateEditor` quedó
  presentacional (recibe `editor` por props).
- **¿Dónde vive cada estado?**
  - `variables` (definiciones) -> App (las usan panel y vista).
  - `usedKeys` -> **derivado** del documento con `useEditorState` + `doc.descendants`.
  - etiqueta/tipo del formulario -> **local** en `VariablePanel`.
- **Estado derivado** en el panel: `key = keyFromLabel(label)` y el `error` se calculan en cada
  render. ❌ `useState` para la clave = dos estados que sincronizar a mano.
- **Inmutabilidad**: añadir `[...prev, v]`, quitar `prev.filter(...)`.
- Regla de negocio en la UI: no se puede borrar una variable **en uso** (la API daría 422).

🔍 Pruébalo: crea "Dirección del cliente" (mira la clave sin tilde), insértala, bórrala con
Retroceso (desaparece entera) y fíjate en "en uso"/"sin usar" y en el JSON de la derecha.

### Paso 3b · Panel de variables escalable (100+ variables) ✅
- **Caja scrolleable**: `max-height: 45vh` + `overflow-y: auto` en `.variable-list`. Con 5 o
  500 variables el panel mide lo mismo; lo que sobra se scrollea dentro. (Probado con 105:
  caja de 354 px, contenido de 4525 px, la página no crece.)
- Filas compactas: clic en la fila = insertar; texto largo cortado con `…`
  (`text-overflow: ellipsis` + `min-width: 0` en el hijo flex, si no, el texto ensancha la fila).
- `flex-shrink: 0` en las filas: en una columna flex con altura limitada, sin esto las filas
  se aplastan en vez de desbordar.
- Panel `position: sticky`: se queda a la vista al hacer scroll de la página.
- **Buscador** = estado local `query` + lista filtrada **derivada** (no se guarda):
  `visibleVariables = variables.filter(...)`. Contador "3/105 en uso", también derivado.
- Bug encontrado: `keyFromLabel` cortaba a 50 **después** de quitar `_` finales -> la clave
  podía terminar en `_`. Orden correcto: cortar y luego limpiar.

### Paso 3c · Comodines sin tipo (obligatorio/opcional) + importar HTML ✅
Código: `feature/editor/placeholders.ts`, `ImportHtmlDialog.tsx`, `VariableNode.ts` (input rule),
`VariablePanel.tsx`, `extensions.ts` (tablas), `App.tsx`. API: `schemas.ts` (`required`).

- **Variable = `{ key, label, required }`**. Sin tipo: el valor que llegue (formulario o BD) se
  inserta tal cual. `required` (por defecto `true`) decide si el formulario lo exige.
  Interruptor `*` / `○` por fila -> `onToggleRequired` -> `map` + spread en App.
- **3 formas de crear comodines desde texto `{{clave}}`**:
  1. **Importar HTML** (pegar o archivo `.html`): "Reemplazar documento" o "Insertar en el cursor".
     Los comodines nuevos se definen solos.
  2. **Pegar** HTML en el editor: `editorProps.transformPastedHTML` (función pura HTML -> HTML).
  3. **Escribir** `{{clave}}`: *input rule* del nodo (`nodeInputRule`) lo convierte al cerrar `}}`.
  En 2 y 3 aparece el aviso **"Comodines sin definir"** (derivado: usadas − definidas) con
  botón "Definirlos". Sin `useEffect`: se define con una acción del usuario.
- **`convertPlaceholders`** usa `DOMParser` + `TreeWalker` sobre nodos de **texto**.
  ❌ Regex sobre el string HTML tocaría atributos. Claves normalizadas:
  `{{ deudorRut }}` -> `deudor_rut`; `{{123}}` se queda como texto.
- **`<dialog>` nativo + `useRef`**: abrirlo exige llamar a `showModal()` del elemento DOM;
  la ref da acceso a él (cambiarla no re-renderiza). Leer un archivo es async (`await file.text()`).
- **Tablas** (`TableKit`): sin la extensión, TipTap descarta `<table>` al importar. Botones de
  fila/columna solo visibles **dentro** de una tabla (renderizado condicional con `inTable`).
- Lo que el editor no conoce (script, img, enlaces, estilos) se descarta al importar; la API
  vuelve a sanear al guardar (defensa en dos capas).

## Paso 3d · Modo HTML: documentos diseñados con visor fiel ✅
Código: `src/feature/html-template/` (`analyze.ts`, `preview.ts`, `DocumentPreview.tsx`,
`HtmlVariablePanel.tsx`, `HtmlTemplateWorkspace.tsx`), `App.tsx` (selector de modo).

- **Problema**: TipTap es un editor de texto enriquecido; con un HTML maquetado (CSS de 1700
  líneas, grid, `@page`, clases, Handlebars) descarta estilos/divs/clases -> no parece documento.
- **Solución**: dos modos. *Visual* (TipTap) para documentos simples; *HTML* para diseñados:
  el HTML se conserva **tal cual** y se edita como código.
- **Visor = `<iframe srcDoc>`**: documento aparte con su propio CSS (no choca con el de la app),
  igual que lo imprimirá Playwright. `sandbox="allow-same-origin"` sin `allow-scripts`: los
  `<script>` no corren; same-origin solo para leer la altura (`onLoad`). Hoja de 8.5in sobre una
  "mesa" gris; zoom con CSS `zoom`. `[no-print-layout]` se oculta (como al imprimir).
- **Variables con el AST de Handlebars** (`Handlebars.parse`): distingue variable
  (`{{asegurado}}`), helper + parámetros (`{{#ifEquals medio-pago 1}}`), lista
  (`{{#each coberturas}}` + `{{this.codigo}}` = campos). ❌ Regex no puede distinguirlos.
- **Vista previa**: `Handlebars.create()` (instancia aislada) + datos "marcador" (cada variable
  -> `<mark>` con su nombre vía `SafeString`); listas con 1 fila de ejemplo; `ifEquals`
  recuadrado con su condición.
- **Claves tal cual**: `tipo-poliza` ya NO se renombra (regex admite `-` y mayúsculas, también en
  la API). Renombrar rompería el reemplazo con los datos reales.
- **Estado**: solo `html` y `requiredByKey`. Variables y vista previa son **derivadas**.
  - `useDeferredValue(html)`: el editor responde a cada tecla; análisis + iframe (caros) usan el
    valor diferido -> escribir no se traba.
  - `useMemo`: recalcular solo si cambia el HTML.
  - Si el HTML está a medio escribir (`{{#if}}` sin cerrar) se muestran las últimas variables y
    vista previa válidas (setState condicional durante el render).
- **CodeMirror controlado** (`value` + `onChange`) sí funciona: la librería aplica solo la
  diferencia. Insertar en el cursor: `view.dispatch(view.state.replaceSelection(...))`.
- "Datos a guardar" del modo visual ahora es un `<details>` plegable (sin estado de React).

Probado con `condiciones-endoso.html` (108 KB): 40 variables + lista `coberturas` (4 campos),
59 marcadores, 2 bloques condicionales, se ve como el documento original.

## Paso 3e · Un solo editor: Diseño (sin código) + Código, sincronizados ✅
Código: `feature/html-template/` (`designDoc.ts`, `DesignEditor.tsx`, `HtmlTemplateWorkspace.tsx`,
`blankTemplate.ts`). Se retiró TipTap (modo visual) y sus dependencias.

- **Vistas del MISMO `html`**: ✎ Diseño (editar el documento real), </> Código, ◫ Dividido,
  👁 Vista previa. Fuente de verdad única en el workspace; las vistas lo leen y emiten cambios.
- **Diseño = iframe editable**: `body.contentEditable = 'true'` + `document.execCommand`
  (negrita, alinear, deshacer). El CSS original se respeta porque es el documento real.
- **Proteger Handlebars al editar** (`toDesignHtml` / `fromDesignDocument`):
  - bloques (`{{#each}}`, `{{/if}}`, `{{else}}`) -> **comentarios** `<!--hb:...-->` (válidos dentro
    de `<tbody>`; como texto, el parser los sacaría de la tabla: *foster parenting*).
  - en línea (`{{asegurado}}`) -> **chip** `<span contenteditable="false">` (no se rompe a medias).
  - El original va codificado (`encodeURIComponent`) -> la vuelta es exacta.
  - No se tocan etiquetas, atributos, `<style>` ni `<script>` (split por regex con grupo).
  - Etiquetas visuales de bloques ("↻ Repetir por cada: coberturas") con `data-design-ui`;
    se quitan al serializar.
- **Editor NO controlado** (como TipTap): carga una vez; emite con *debounce* (300 ms).
  `lastEmittedRef` evita recargar el iframe con nuestro propio cambio (el cursor saltaría).
  Cambios externos (código, importar) -> recarga con retardo de 400 ms
  (`useEffect` + `setTimeout` + cleanup).
- **"Latest ref"**: los listeners del iframe se registran una vez; leen `onChangeRef.current`
  para no usar un `onChange` viejo (stale closure).
- **`ref` como prop (React 19) + `useImperativeHandle`**: el padre llama
  `designRef.current.insert('{{x}}')`. `lastFocusedRef` decide en la vista dividida si insertar
  en código o en diseño.
- **Bug de Chrome**: `execCommand('insertHTML')` con un chip al final de un párrafo lo saca FUERA
  del `<p>`. Se inserta con la Range API (`range.insertNode`). Contra: esa inserción no entra
  en Ctrl+Z (el chip se borra con Retroceso).
- `instanceof Element` falla con nodos del iframe (cada documento tiene sus constructores):
  usar `nodeType`.
- **Limitación**: al guardar desde Diseño el navegador **normaliza** el HTML (`<meta/>` ->
  `<meta>`, `data-dynamic` -> `data-dynamic=""`, `<tbody>` implícito). Mismo resultado visual.
  Si solo usas Código, el HTML no se toca.

Probado con `condiciones-endoso.html`: editar texto, negrita, insertar comodín y lista en el
cursor, sincronización código <-> diseño; los 8 bloques condicionales y el `{{#each}}` dentro de
`<tbody>` sobreviven a la ida y vuelta.

## Paso 4 · Guardar y cargar plantillas (API real) ✅
Código: `feature/templates/` (`api.ts`, `queries.ts`, `TemplateBar.tsx`, `TemplateEditorPage.tsx`)
y `HtmlTemplateWorkspace.tsx`. API: `api/src/lib/template.ts`.

**API: saneado quirúrgico** (sanitize-html retirado)
- ❌ Allowlist: reescribe el documento entero (pierde `<style>`, doctype, escapa `{{> x}}`).
- ✅ `htmlparser2` recorre el HTML, anota solo los RANGOS peligrosos (`script`, `iframe`, `link`,
  `meta http-equiv`, `on*`, `javascript:`) y los corta. El resto queda **byte a byte**.
  Plantillas reales: solo se quitan ~1,5 KB (el `<script type="module">` y el `<link rel=icon>`).
- Variables con el **AST de Handlebars** también en el servidor; `{{#if}}` sin cerrar -> 422.
- Dev local: API en `:3010`, Postgres en `:55432` (3000/5432 los usa todo-api-ts).
  `api/.env` y `web/.env.local` (`VITE_API_URL`), ambos fuera de git.

**Tipos generados**: `npm run gen:api` -> `src/api/schema.d.ts`;
`type Template = components['schemas']['TemplateOut']`. Si la API cambia, TS avisa.

**TanStack Query** (`queries.ts`)
- `templateKeys`: fábrica de query keys -> invalidar `['templates']` cubre lista y detalles.
- `useTemplate(id)`: siempre se llama (reglas de hooks); `enabled: id !== null`.
  `staleTime: Infinity` + sin refetch al enfocar: no pisar lo que estás editando.
- `useSaveTemplate`: un solo guardar (POST si no hay id, PUT si hay). `onSuccess`:
  `setQueryData(detalle)` (ya tenemos la respuesta) + `invalidateQueries(lista)`.

**Estado y props**
- `key` para reiniciar: abrir otra plantilla = `key` nueva -> React desmonta y monta el workspace;
  todo su estado local arranca de `initial`. ❌ `useEffect(() => setHtml(initial.html))`.
- **Sin guardar = DERIVADO**: `saved` (última versión confirmada por la API) vs borrador
  (nombre, html, obligatorias). No existe `setIsDirty`.
- Guardar analiza el html **actual** (no el diferido, que puede ir una tecla atrás).
- Respuesta del servidor (quitó un `<script>`): `setHtml(now => now === enviado ? servidor : now)`.
  **Updater funcional**: lee el html de AHORA, no el del closure; si seguiste escribiendo
  mientras viajaba la petición, no se pisa.
- `beforeunload` con `useEffect` + cleanup, solo mientras hay cambios.
- Cambiar de plantilla con cambios -> `confirm` (en el workspace, que sabe si hay cambios;
  el `<select>` solo avisa con `onOpen`).

Probado: crear "Carta de prueba" -> queda abierta con id; subir `condiciones-endoso.html`
(40 variables + lista) y abrirla; marcar `seguro` como opcional -> "● Sin guardar" -> Guardar ->
persistido; `<script>` escrito en Código -> el servidor lo quita, el editor muestra lo guardado y
queda "✓ Guardado"; Borrar -> vuelve a "Nueva" sin GET 404.

## Paso 5 · Formulario dinámico (React Hook Form + Zod en runtime) ✅
Código: `feature/fill/` (`formModel.ts`, `DynamicForm.tsx`, `ListField.tsx`, `FillTemplate.tsx`)
y pestañas en `templates/TemplateEditorPage.tsx`.

- **Todo derivado de la plantilla GUARDADA** (`formModel.ts`, funciones puras):
  `analyzeTemplate(html)` dice valor o lista (+ campos); `variables` de la API da etiqueta y
  obligatoria. -> `FormField[]` -> `buildSchema` (Zod) y `buildDefaults` (RHF).
  ❌ Un esquema escrito a mano por plantilla. ✅ Esquema construido en runtime desde metadata.
- **React Hook Form = inputs NO controlados**: `register(name)` guarda una ref al `<input>`;
  escribir no re-renderiza el formulario. ❌ 40 `useState` -> 40 campos re-renderizados por tecla.
- **zodResolver**: `handleSubmit(fn)` valida y solo llama a `fn` con datos válidos y ya
  parseados (`.trim()` aplicado). `mode: 'onTouched'`: valida al salir del campo y luego en
  cada tecla. Al fallar, foco en el primer campo con error.
- **Listas (`{{#each}}`) con `useFieldArray`** en un componente por lista: ❌ hooks dentro de un
  `.map()` (el número de hooks cambiaría entre renders). `key={row.id}` (id estable de RHF),
  ❌ `key={index}`. Nombres con ruta: `coberturas.0.codigo` -> `data.coberturas[0].codigo`.
- **Esquema dinámico y TypeScript**: el tipo del esquema no se conoce al compilar ->
  `FormValues = Record<string, string | ListRow[]>` y `as Resolver<FormValues>`.
- **`key` para regenerar**: `useForm` lee `defaultValues`/`resolver` solo al montar;
  `key={template.updatedAt}` -> al guardar una versión nueva, formulario nuevo.
- **Pestañas sin perder estado**: ❌ `{tab === 'edit' ? <Editor/> : <Form/>}` desmonta el otro.
  ✅ Ambos montados; el inactivo con `hidden`.
- Limitación: campos de lista con punto (`{{this.cliente.nombre}}`) se anidarían en RHF; el
  esquema los trata planos.

Curiosidad al probar por JS: asignar `input.value = x` NO dispara el `onChange` de React (su
"value tracker" cree que no cambió). Hay que usar el setter nativo del prototipo + evento `input`.

Probado con `condiciones-endoso.html`: 40 campos (`seguro` opcional sin `*`) + lista
`coberturas` (4 campos). Enviar vacío -> "39 campo(s) con errores" y foco en `tipo-poliza`;
fila nueva vacía -> solo esa falla; quitarla -> datos válidos con 40 claves y valores recortados.
Cambiar a Editor (renombrar -> "● Sin guardar") y volver: formulario y editor conservan su estado.

## Paso 6 · PDF con Playwright (Base64) + visor ✅
API: `api/src/lib/render.ts`, `api/src/lib/pdf.ts`, `POST /api/templates/{id}/pdf`.
Web: `feature/fill/PdfViewer.tsx`, `FillTemplate.tsx`, `useGeneratePdf` en `queries.ts`.

**API: render seguro, por capas**
1. Datos validados con Zod (solo strings / listas de strings, con límites) + obligatorios -> 422.
2. Handlebars **escapa** `{{x}}`: `<script>` escrito en el formulario sale como texto en el PDF.
   Instancia aislada (`Handlebars.create()`), helper `ifEquals` (compara como texto).
3. La salida se **vuelve a sanear** (por si la plantilla usa `{{{x}}}` sin escapar).
4. Playwright **sin JavaScript** (`javaScriptEnabled: false`) y **sin red** (`page.route` aborta todo).
- Navegador **reutilizado** (se guarda la PROMESA del arranque: 5 peticiones a la vez esperan al
  mismo arranque) + **contexto nuevo por petición** cerrado en `finally`.
- Timeout (504) y **semáforo** de 3 PDFs simultáneos.
- 1ª petición ~4,6 s (arranca Chromium); siguientes ~0,7 s con `condiciones-endoso.html`.
- Docker: runner `mcr.microsoft.com/playwright:v1.65.1-noble` (Chromium necesita glibc; Alpine no).
  La versión de la imagen debe coincidir con la del paquete npm.
  ⚠️ Probarlo en Docker encontró un bug: el trazado `standalone` de Next no copia
  `playwright-core/browsers.json` -> 500. Se copian los paquetes `playwright*` completos.
  En Docker: 1ª petición 1,9 s, siguientes 0,12 s.

**Web**
- Generar PDF = **`useMutation`**, no `useQuery`: es una acción del usuario, no una lectura
  cacheable (sin caché ni reintentos automáticos). `isPending` / `isError` / `data`: cero
  `useState` de loading o error. Si se envía dos veces, gana la ÚLTIMA llamada.
- **Visor**: Base64 -> `Blob` -> `URL.createObjectURL` -> `<iframe>` + enlace `download`.
  ❌ `data:application/pdf;base64,...` (Chrome lo bloquea en iframes).
- **`useEffect` con cleanup** = sincronizar con algo externo (memoria de blobs):
  crear la URL en el efecto, `revokeObjectURL` en el cleanup (nuevo PDF o desmontaje).
  oxlint avisa `set-state-in-effect`; aquí es legítimo y está silenciado con explicación:
  ❌ `useMemo` + revoke en cleanup -> StrictMode revoca la URL que se está mostrando.

Probado: PDF de 3 páginas de `condiciones-endoso.html` (diseño original, firma `data:`, párrafo
`ifEquals medio-pago 1`, fila de `coberturas`, `<b>` del usuario como texto). En el navegador:
"Generando PDF…" con botón deshabilitado -> visor; al regenerar la URL vieja queda revocada;
504 simulado -> mensaje de error. 15 tests de API (incluye PDF real con Playwright).

## Extra · Swagger UI en `/api/docs` ✅

- `openapi.json` = contrato de la API (como `/openapi.json` de FastAPI), generado desde los esquemas Zod.
  Lo usa `npm run gen:api` para los tipos del front (`components['schemas']['TemplateOut']`).
- `GET /api/docs` (`api/src/app/api/docs/route.ts`): HTML con Swagger UI desde CDN apuntando a
  `/api/openapi.json` (ruta relativa: sirve en :3010 y :3000). Sin dependencias nuevas.
- Probado: lista los 6 endpoints; *Execute* en `GET /api/templates` -> 200 con datos reales. 16 tests de API.

## Extra · Colección Postman ✅

- `postman/templates-api.postman_collection.json` (formato v2.1): 13 peticiones en 5 carpetas, cada una con tests.
- *Crear plantilla* guarda el id con `pm.collectionVariables.set("templateId", ...)`; el resto usa `{{templateId}}`
  -> se ejecuta en orden con el Runner y al final se borra lo creado (no ensucia la BD).
- *Generar PDF* comprueba que `pdfBase64` empieza por `JVBERi0` (= `%PDF-` en Base64) y lo muestra en *Visualize*.
- Probado con Newman contra :3010 -> 13 peticiones, 25 asserts, 0 fallos.

## Paso 7 · Vista previa en vivo y cancelación ✅
API: `POST /api/templates/{id}/render`, `lib/pdf.ts`. Web: `feature/fill/` (`LivePreview.tsx`,
`useDebouncedValue.ts`, `useTemplateForm.ts`, `FillTemplate.tsx`) y `templates/queries.ts`.

**Observar el formulario sin re-renderizarlo**
- **`useWatch({ control })`**: suscripción a los valores; re-renderiza **solo al componente que lo
  llama** (`LivePreview`). ❌ `form.watch()` en el padre: todo el formulario por cada tecla.
- Para eso `useForm` subió al padre (`useTemplateForm`): *lifting state up* sin copiar los valores
  a `useState`.
- `JSON.stringify(values)` en el render: foto inmutable (RHF muta sus arrays) y comparable por valor.

**Debounce** (`useDebouncedValue`, 400 ms)
- `useEffect` + `setTimeout` + cleanup: cada cambio cancela el temporizador anterior.
- La dependencia se compara por identidad: con un objeto nuevo en cada render no terminaría nunca.

**La vista previa es una query** (`useTemplatePreview`)
- POST, pero es una *lectura* (mismos datos -> mismo HTML) -> `useQuery`.
- **Key con los datos**: `['templates','preview', id, updatedAt, datos]`. Cada respuesta se guarda en
  su key: una vieja que llega tarde no puede pisar a la nueva (adiós race conditions).
- **`placeholderData: keepPreviousData`**: mientras llega la key nueva se sigue viendo la anterior.
  Si la nueva falla, `data` es `undefined`: se ve el error y «Reintentar».
- `enabled` = vista previa visible; `staleTime: Infinity`, `gcTime: 30 s`, sin reintentos ni foco.
- «actualizando…» es **derivado**: `snapshot !== debounced || isFetching`.

**Cancelar: automático vs manual**
- `AbortController.abort()` -> su `signal` avisa -> `fetch` corta y la promesa rechaza (`AbortError`).
- **`useQuery`: automático.** Entrega `signal` a la `queryFn`; si nadie observa ya esa key, aborta.
  Solo si la `queryFn` usa el `signal`.
- **`useMutation`: manual.** `AbortController` por petición guardado en **`useRef`** (persiste entre
  renders, no re-renderiza). Se aborta al pulsar «Cancelar» y al desmontar (cleanup de `useEffect`;
  con StrictMode es inocuo porque al montar no hay petición).
- Cancelar llega como `isError`; `isCancelled` se **deriva** de `variables.signal.aborted` y se muestra
  «Generación cancelada», sin rojo.
- `mutate` sucesivos: el hook solo refleja el último; la petición abortada no pisa a la nueva.
- La mutación vive en `FillTemplate`, por encima de la `key={updatedAt}`; pestañas «Vista previa» /
  «PDF» con `hidden` (no desmontan). Generar de nuevo (aunque se cancele) descarta el PDF anterior.

**`<iframe sandbox="">`**
- Sin scripts, sin formularios y con origen opaco (no puede tocar la app). `srcDoc` = el HTML.
- ⚠️ Puede cargar recursos remotos de la plantilla; el PDF se genera **sin red**.
- Cada `srcDoc` nuevo recarga el documento: el scroll dentro del iframe vuelve arriba.

**API**
- `/render`: mismo camino que el PDF (escape + saneado), sin Chromium y sin exigir obligatorios.
- **Corte del cliente**: `req.signal` llega hasta `htmlToPdf`; se responde **499** (convención de
  nginx «client closed request»: nadie lo lee, no es un fallo del servidor).
- **Semáforo** (3 PDFs): en cola, abortar saca la petición de la cola; al terminar, el cupo se
  **traspasa** al siguiente (sin bajar el contador, para que nadie se cuele). Como un
  `asyncio.Semaphore` / `java.util.concurrent.Semaphore` hecho a mano.
- ⚠️ **Trampa de `newPage`**: si el contexto se cierra mientras `context.newPage()` está en curso, esa
  promesa **no termina nunca** y el cupo se perdería. Por eso `Promise.race([imprimir, abortado])`
  y `context.close()` en `finally`.

🔍 Pruébalo: DevTools -> Network. Escribe con pausas: un `render` por pausa; con red lenta
(throttling) las viejas salen como *canceled*. React DevTools -> *Highlight updates*: al teclear solo
parpadea `LivePreview`. Genera un PDF y pulsa «Cancelar».


## Extra · Botón «Rellenar con datos de prueba» ✅

- `fill/dummyData.ts` (función pura): `FormField[]` -> valores, adivinados por el nombre del comodín
  (rut, fecha, monto, `medio-pago` = `1`...). Listas con 3 filas.
- `reset(valores, { keepDefaultValues: true })`: reemplaza todo el formulario de una vez (incluidas las filas
  de `useFieldArray`) y la vista previa se actualiza sola por `useWatch`. «Limpiar» sigue vaciando.
  ❌ `setValue` campo por campo.
- Probado con «Condiciones endoso»: 51 inputs llenos, vista previa actualizada, PDF generado sin errores.


## Extra · Logger y código de error ✅

Código: `lib/logger.ts`, `api/client.ts`.

- **Un solo punto**: todo pasa por `apiFetch`, así que ahí se registra (fallida, cancelada, API caída).
  ❌ `useEffect` que mire `query.error` en cada componente: duplicados y olvidos. Registrar no es sincronizar
  la UI con nada.
- **Registrar y relanzar** (`throw error`): la promesa sigue rechazando y TanStack Query no se entera del log.
  ❌ Capturar y devolver `null`: la query lo daría por bueno (`isSuccess`).
- **Código en el mensaje**: `ApiError` añade «(código a1b2c3)» al construirlo; ningún componente cambió,
  todos pintan ya `error.message`.
- **CORS**: JS solo puede leer `X-Request-Id` porque la API envía `Access-Control-Expose-Headers`.
- **Tipos**: `Fields` solo admite primitivos; no se puede volcar `data` por descuido.

🔍 Predice y prueba (DevTools → Console):
1. Escribe en «Rellenar» y pulsa «Cancelar» durante un PDF: ¿qué nivel sale? ¿Hay algo en rojo en la UI?
2. Para la API y recarga: ¿cuántas líneas «API no disponible» aparecen por cada query? (pista: reintentos de
   TanStack Query: 1 + 3).
3. Genera un PDF sin un obligatorio saltándote la validación (desde Swagger): busca el `X-Request-Id` de la
   respuesta en la terminal de la API.


## Extra · Imágenes en la plantilla ✅

Código: `feature/html-template/images.ts` (sin React) e `ImageTools.tsx`. API: límite de `html` en `schemas.ts`.

- **Problema**: el PDF se genera sin red -> una imagen por URL no sale. ✅ Incrustarla como `data:` en el HTML.
  ❌ Dejar que el servidor descargue URLs: permitiría pedirle direcciones internas (SSRF).
- **Reducir antes de incrustar**: `createImageBitmap` + `<canvas>` (máx. 1600 px). Las pequeñas quedan byte a byte.
- **Async y estado**: leer el archivo tarda y puedes seguir escribiendo ->
  `setHtml((now) => replaceImageUrl(now, url, dataUrl))`. ❌ `replaceImageUrl(html, ...)`: `html` del closure, viejo.
- **Estado derivado**: `findExternalImages(html)` con `useMemo`; al sustituir, el aviso desaparece solo.
- **`<input type="file" hidden>` + `useRef`**: el botón visible llama a `inputRef.current.click()`.
  Se vacía `input.value` para poder elegir el mismo archivo otra vez.

🔍 Pruébalo: importa `<img src="https://example.com/a.png">`, mira el aviso, sustitúyelo y genera el PDF.

## Extra · Crear condiciones (si / si no) ✅

Código: `feature/html-template/conditions.ts` (sin React), `ConditionForm.tsx` y `preview.ts`.

- **La condición vive en el HTML**, no en un estado aparte: el formulario solo escribe Handlebars y la
  variable aparece en el panel porque la lista se deriva del HTML.
- **Estado local** en `ConditionForm`: nadie más necesita lo que se está escribiendo. Sube solo el resultado
  (`onInsert(snippet)`).
- **Lista de casos en el estado**: añadir `[...prev, fila]`, editar `prev.map(...)`, quitar `prev.filter(...)`.
  `key={row.id}`: con `key={index}`, al quitar un caso React reutilizaría los inputs de otro.
- **Validez derivada**: `valid` se calcula en cada render.
- `{{else ifEquals x 2}}` encadena casos sin anidar bloques a mano.

🔍 Pruébalo: crea la condición, guarda y en «Rellenar» escribe 1, 2 y 7 en `nota`.

## Extra · Encabezado y pie de página ✅

Código: `feature/html-template/headerFooter.ts` y `api/src/lib/headerFooter.ts` + `pdf.ts`.

- **Una sola fuente de verdad**: no hay estado "tiene encabezado". Se deriva del HTML (`hasPart(html, 'header')`)
  y el botón alterna con `setHtml((now) => ...)`.
- **Props**: el panel recibe `hasHeader`/`hasFooter` y avisa con `onTogglePart`; no modifica nada por sí mismo.
- **PDF**: Chromium dibuja encabezado y pie en un documento aparte (`headerTemplate`/`footerTemplate`), así que
  la API los saca del HTML, mide su alto y reserva ese margen en `@page`.

🔍 Pruébalo: agrega ambos, edita su texto en Diseño, rellena una lista de 60 filas y genera el PDF.

## Extra · Tema claro / oscuro ✅

Código: `lib/theme.ts`, `App.tsx`, variables CSS en `index.css`.

- **CSS**: los dos temas usan las mismas reglas; `:root[data-theme='dark']` solo cambia variables.
- **Estado externo a React** (atributo en `<html>` + `localStorage`) leído con `useSyncExternalStore`:
  el botón y CodeMirror se actualizan sin pasar `theme` como prop por toda la app.
- Se aplica al cargar el módulo, antes del primer render, para que no parpadee.

🔍 Pruébalo: cambia a oscuro, recarga y mira que se recuerda.

## Extra · Marca de agua ✅

Código: `feature/html-template/watermark.ts` y `WatermarkSection.tsx`.

- **Sin estado propio**: `readWatermark(html)` (derivado con `useMemo`) pinta los controles y cada cambio
  reescribe el HTML con `setHtml((now) => writeWatermark(now, next))`.
- **Componente controlado**: recibe `watermark` y avisa con `onChange`.
- **CSS de impresión**: Chromium repite los `position: fixed` en cada página.

🔍 Pruébalo: ponla abajo a la derecha, genera un PDF de varias páginas y cambia la intensidad.
## Extra · Importar Word / PDF ✅

Código: `feature/html-template/importDocument.ts` y `ImportDocumentButton.tsx`.

- **Proceso async en el componente**: `busy` bloquea el botón y `message` muestra el error o aviso. No se usa
  TanStack Query porque no hay datos del servidor: todo pasa en el navegador.
- ✅ `await import('mammoth')`: la librería se descarga solo al importar (code splitting).
  ❌ `import mammoth from 'mammoth'` arriba: la pagarían todos al abrir la app.
- Se confirma **después** de convertir: si el archivo falla, la plantilla actual no se toca.
- `onImport` entrega el HTML al padre, que sigue siendo la única fuente de verdad.
- Un PDF no tiene párrafos, solo letras con posición: se agrupan por altura y se separan por huecos.

🔍 Pruébalo: importa un `.docx` con `{{nombre}}` y mira el panel de variables; mira en DevTools → Red cuándo
se descargan las librerías.

## Extra · Salto de página y márgenes ✅

Código: `margins.ts`, `MarginsSection.tsx` y `pageBreak.ts` (botón en `DesignEditor.tsx`).

- Mismo patrón que la marca de agua: `readMargins(html)` (derivado) → componente controlado →
  `setHtml((now) => writeMargins(now, next))`. No hay un estado `margins` que sincronizar.
- ❌ `padding` en `.page`: solo deja margen arriba en la primera hoja. ✅ `@page { margin }`.
- `@media screen` / `@media print`: el mismo HTML se comporta distinto en el editor y en el PDF.

🔍 Pruébalo: pon 4 cm a la izquierda, mira la vista Código y genera un PDF de varias páginas.

Salto de página: es DOM del iframe (no controlado), así que tras insertarlo hay que llamar a `scheduleSync()`;
cambiar el DOM a mano no dispara `input`.

## Extra · Tamaño de hoja ✅

Código: `feature/html-template/pageSize.ts`.

- El tamaño se **deriva** del HTML (`readPageSize`) en el editor y en las dos vistas previas: no se pasa
  como estado ni se guarda aparte.
- ❌ Medir `scrollHeight` con el iframe alto: nunca baja (de Oficio a Carta quedaba largo).
  ✅ `contentHeight` lo encoge un instante antes de medir; `minHeight` mantiene la proporción de la hoja.

🔍 Pruébalo: cambia entre Carta, A4 y Oficio y mira el ancho en DevTools.

## Extra · Secciones de plantillas ✅

Código: `feature/templates/folders.ts`, `TemplatePicker.tsx` y `TemplateBar.tsx`.

- El árbol es **estado derivado**: `buildTree(templates.data)` sobre la misma caché de `useTemplates()`.
  Al guardar, la lista se invalida y el árbol se rehace solo.
- **Componente recursivo** (`Level`): una sección pinta sus subsecciones consigo mismo.
- Abrir/cerrar niveles lo lleva `<details>`: sin `useState`.
- `folder` en el workspace guarda lo que se escribe; la ruta se deriva con `toPath` al comparar y guardar.
- Tipos: `npm run gen:api` trajo `folder` de la API.

🔍 Pruébalo: guarda dos plantillas en `poliza > endoso` y mira en Red que no se pide nada para pintar el árbol.


## Corrección · Enter creaba hojas nuevas ✅

Código: `keepContainers` en `feature/html-template/DesignEditor.tsx`.

- ❌ En `contentEditable`, Enter parte el bloque donde está el cursor. Con texto suelto, ese bloque era
  `<div class="page">`: cada Enter creaba otra hoja entera.
- ✅ Se escucha `beforeinput` (`insertParagraph`): fuera de `p`, títulos, `li` o `pre`, se inserta `<br>`.
- Las hojas vacías ya guardadas no se borran solas: se quitan en la vista Código.

🔍 Pruébalo: escribe debajo de la tabla, pulsa Enter y mira en Código que solo aparece un `<br>`.


## Corrección · Cambios perdidos en Diseño, fragmentos y listas ✅

Código: `DesignEditor.tsx`, `HtmlTemplateWorkspace.tsx`, `designDoc.ts`, `analyze.ts`.

- **Debounce con `flush`**: ❌ durante 300 ms lo escrito vivía solo en el iframe; un cambio del panel lo
  pisaba (o al revés) y cambiar de vista lo perdía. ✅ `flush()` lo emite antes de un cambio externo, al
  guardar o abrir otra, al perder el foco y al desmontar. Sin nada pendiente, no emite.
- `editHtml` = `flush` + `setHtml(updater)`: las dos actualizaciones se encolan y el cambio se aplica sobre
  lo recién escrito. Importar usa `replace`: descarta lo pendiente y recarga ya.
- **Iframe viejo** (los 400 ms antes de recargar): se bloquea la edición; un comodín insertado ahí se
  aplica al terminar de cargar.
- **`useLayoutEffect`**: su cleanup corre con el iframe todavía en el DOM; el de `useEffect`, ya no.
- «● Sin guardar» aparece desde la primera tecla (`onPendingChange`).
- **Fragmentos sin `<html>`**: se abre `<body>` antes de cargarlos; ya no se pierden los
  `<style>`/`<meta>`/`<title>` iniciales ni un `{{#if}}` inicial.
- `{{#if cob}}{{#each cob}}`: `cob` es lista (igual que la API).
- Saneado de la API: un `<frame>`, o un `<object>` que cierra su contenedor (`</div>`), ya no borra el resto
  del documento. Un `<object>` o `<script>` que nunca se cierra sí corta hasta el final (no se puede sanear).

🔍 Pruébalo: escribe en Diseño y cambia el tamaño de hoja o pulsa «Código» al instante: el texto sigue ahí.
💡 Si Vite en Docker no refleja un cambio hecho desde Windows: `docker restart react-fullstack-web`.

## Extra · Contenido del PDF en Markdown, texto y JSON ✅
API: `formats` en `POST /api/templates/{id}/pdf` (LiteParse, `api/src/lib/extract.ts`).
Web: `feature/fill/` (`FillTemplate.tsx`, `ExtractedContent.tsx`, `extractFormats.ts`, `useObjectUrl.ts`).

- **Una petición, cuatro pestañas**: «Generar PDF» pide los tres formatos; PDF, Markdown, Texto y JSON leen la
  misma `pdf.data`. ❌ Pedir cada formato al abrir su pestaña: sería generar otro PDF.
- **Estados escritos una vez** (`PdfResult`, con `children` como función): sin generar, generando, cancelado,
  error y datos. Al regenerar, `data` pasa a `undefined`: nunca se ve contenido del PDF anterior.
- **Avisos derivados**: `extractionError` (el PDF sigue disponible; puede venir con `extracted` si se
  recortaron páginas) y «versión anterior» (`variables.updatedAt !== template.updatedAt`). Otra plantilla no
  hereda nada: `FillTemplate` lleva `key={id}`.
- **Texto plano**: `{content}` en `<pre>`. ❌ `dangerouslySetInnerHTML`.
- **Copiar = `useMutation`** (async que puede fallar), con `networkMode: 'always'`. El «Copiado» se borra solo
  porque el componente se desmonta mientras se genera.
- **`useObjectUrl`**: el efecto con `revokeObjectURL` salió de `PdfViewer` a un hook que usan el PDF y las
  descargas. `toBlob` es dependencia del efecto: debe ser estable (fuera del componente).
- **CSS**: `.result-tabs` con `flex-wrap`; `minmax(0, 1fr)` en una columna para que el `<pre>` no la ensanche.

🔍 Pruébalo: genera, abre «JSON», pulsa «Copiar» y vuelve a generar. En DevTools → Red hay un solo `pdf` y su
respuesta trae `extracted`. Estrecha la ventana a 800 px. Guarda la plantilla y vuelve a «Rellenar»: aviso de
versión anterior.

## Extra · Nueva lista visual ✅
Código: `feature/html-template/` (`ListForm.tsx`, `lists.ts` y `blockInsert.ts`, estos dos sin React).

- **La lista vive en el HTML**: el formulario solo escribe `<table>` o `<ul>` con `{{#each}}`; aparece en el
  panel de variables porque este se deriva del HTML.
- **Estado local mínimo**: nombre, columnas y formato. Los errores y `valid` se derivan en cada render.
  ❌ `useState` + `useEffect` para validar: iría un render por detrás.
- **Sube el estado solo lo necesario**: baja `existingKeys` (para no repetir nombres), sube el `snippet`.
- `key={column.id}`: con `key={index}`, al quitar una columna React reutilizaría los inputs de otra.
- **Nombres reservados**: `this`, `true`, `false`, `null`, `undefined` (Handlebars no los lee como dato) y los
  de todo objeto (`constructor`, `toString`...).
- **Bloques dentro de un párrafo**: ❌ `<p>Hola <table>` no es HTML válido. ✅ En Diseño se parte el párrafo
  por el cursor (`makeRoomForBlock`); en Código se inserta detrás de él (`findCodeTarget`).
- **Dentro de tabla, lista o `{{#each}}`**: ❌ una lista anidada se lee como columna de la exterior y no se
  pinta; una tabla entre filas la recoloca el parser. ✅ Se inserta después del contenedor más externo.
- **Insertar puede fallar**: `onInsert` devuelve el motivo (o `null`) y `ListForm` solo se limpia si fue bien.
- **`{{#each}}` en la tabla**: `protectHandlebars` lo convierte en comentario antes de que lo lea el parser,
  así no lo expulsa de `<tbody>`.

🔍 Pruébalo: pon el cursor en mitad de un párrafo, crea `cuotas` con dos columnas e inserta. Mira «Código» y
luego «Vista previa». Intenta crear otra `cuotas`: el botón queda deshabilitado. En «Rellenar» (tras guardar)
la lista pide una fila con esas dos columnas.

## Extra · Pestaña «Postman» ✅
Código: `feature/fill/` (`PostmanRequest.tsx`, `CopyButton.tsx`, `formModel.ts`).

- **Todo derivado**: `useWatch` -> `toPdfData` -> `JSON.stringify(…, null, 2)` en cada render. Sin `useState`,
  sin `useEffect` y sin peticiones. «Rellenar con datos de prueba» y «Limpiar» se reflejan solos.
- **Una sola transformación**: «Generar PDF» y esta pestaña usan `buildSchema` (recorta espacios en los
  obligatorios). `validate: false` quita solo las reglas que rechazan: se ve el JSON aunque falten datos.
- **Aviso de 422**: usa la regla de la API (obligatorio en blanco o lista sin filas). Una fila a medias la
  frena el formulario, pero la API la acepta.
- **URL compartida**: `API_URL` + `pdfPath(id)`, lo mismo que usa `generatePdf`.
- **`CopyButton`**: «Copiado» solo si `copy.variables === text`; al cambiar el JSON desaparece sin efectos.
- `useWatch` en un componente aparte: por tecla no se re-renderiza el formulario.

🔍 Pruébalo: abre «Postman» sin generar nada (aviso de 422), pulsa «Rellenar con datos de prueba», copia el
JSON y pégalo en Postman (Body → raw → JSON). Escribe en un campo: el JSON cambia y «Copiado» desaparece.
En DevTools → Red, la pestaña no pide nada.

## Extra · Rellenar desde JSON ✅
Código: `feature/fill/` (`jsonImport.ts`, `FillFromJsonDialog.tsx`, `ImportAlert.tsx`, `DynamicForm.tsx`).

- **Entrada externa = `unknown`**: se recorren los campos de la plantilla y se busca cada uno en el JSON (solo
  propiedades propias, `Object.hasOwn`). Lo que sobra ni se mira.
- **Envoltorio o datos directos**: si `data` es un objeto es `{ "data": … }`; una variable nunca es un objeto.
- **Números sin pérdida**: ❌ `JSON.parse` convierte `1.50` en `1.5`. ✅ Se valida y luego se entrecomillan los
  números antes de parsear.
- **No destruir por error**: sin ninguna clave conocida no se reemplaza; con datos escritos, `window.confirm`.
  `onFill` devuelve `false` si se cancela y el diálogo conserva el texto.
- **La alerta se cierra de verdad**: cuando no queda nada, un efecto avisa al padre (`problems = null`).
  ❌ Solo ocultarla: reaparecía al borrar un campo más tarde.
- **`reset(valores)` + `trigger()`**: reemplaza todo (filas incluidas) y marca los errores al instante. Vista
  previa y «Postman» se enteran solas por `useWatch`.
- **Alerta derivada**: lo que falta sale de `buildSchema(fields).safeParse(valores)` en cada render. En
  `useState` solo van los problemas del JSON (tipo incorrecto, recortes), que el formulario no puede deducir.
- **El diálogo no toca el formulario**: con JSON inválido muestra el error y no llama a `onFill`.

🔍 Pruébalo: pega un JSON con una sola variable y mira la alerta; completa los campos: se cierra, y no vuelve al
borrar uno. Con datos escritos, pega otra vez y cancela la confirmación. Prueba `{` y `{"x": 1}` (error dentro
del diálogo, formulario intacto).

## Extra · Pestaña «🔍 Comparar PDF» ✅
Código: `feature/compare/` (`ComparePage.tsx`, `comparePdfs.ts`, `textDiff.ts` y `pixelDiff.ts` —estos dos sin
React ni pdf.js—, vistas `TextView` / `VisualView` / `SideBySideView`, `FilePicker`, `useBlobUrl`).

- **Todo en el navegador**: los bytes salen del disco a pdf.js; no hay `fetch`. Por eso no hay TanStack Query
  (no hay datos remotos): una tarea local con progreso, en `useState`.
- **Estado = unión discriminada** (`idle | running | error | done`). ❌ Tres booleanos (`loading`, `error`,
  `result`) permiten "cargando y con resultado" a la vez. ✅ Un solo `run` y cada estado lleva SUS datos.
- **Cancelar la comparación vieja**: un `AbortController` en un `useRef` (no pinta nada, no debe re-renderizar).
  Lanzar otra, cambiar un archivo, «Cancelar» o desmontar -> `abort()`; `comparePdfs` comprueba
  `signal.throwIfAborted()` entre pasos y el componente ignora lo que llegue de una ejecución abortada.
  Además, al abortar se llama a `task.destroy()` (getDocument) y `renderTask.cancel()` (página en curso): la
  promesa se rechaza al instante y el worker se libera, sin esperar a terminar la página. Los errores que eso
  provoca se convierten en un único `AbortError`, tratado como cancelación silenciosa.
  ❌ Sin esto, una comparación lenta que acaba tarde pisaría el resultado de la nueva.
- **Memoria**: de a UNA página: se dibuja A, luego B, se compara y se libera el canvas (`width = 0`). Solo
  se guardan 3 PNG comprimidos por página (A, B, diferencias); las `<img>` usan `useBlobUrl`, que revoca la URL.
- **Rendimiento del diff**: se hace por página (no sobre el documento entero) y con `timeout` de jsdiff; si se
  agota, esa página se muestra como cambiada. Entre páginas hay un `setTimeout(0)` para que React pinte el
  progreso. El resultado se calcula UNA vez y las vistas solo lo leen (nada se recalcula al cambiar de vista).
- **Sitio para comparar**: con resultado la carga se contrae a una línea y la utilidad usa todo el ancho
  (`:has(.compare-done)`). «Cambiar archivos» la despliega sin tirar el resultado (`editing`); solo elegir
  otro archivo lo invalida. ❌ Volver a `idle` para mostrar las cajas: obligaba a recalcular todo.
  En «Visual» se ven las tres imágenes o una sola, con la barra fija arriba (`position: sticky`).
- **Páginas de distinto tamaño**: se pegan en la esquina de un lienzo blanco común (`padToCanvas`) y se avisa.
  Si un PDF tiene menos páginas, el lado que falta es una página en blanco.
- **Recursos de pdf.js propios**: fuentes estándar, CMaps, ICC y wasm (JPEG2000/JBIG2) sin CDN. Sin ellos los
  PDF escaneados o con fuentes no incrustadas salen en blanco. Un plugin de `vite.config.ts` (`pdfjsAssets`) los
  sirve en dev y los emite en `dist/pdfjs/` en build, con nombres fijos; `lib/pdfjs.ts` (compartido con el
  importador) pasa `wasmUrl`, `cMapUrl`, `iccUrl`, `standardFontDataUrl` y `maxImageSize` (4096², contra bombas de imagen).
- **Orden del texto**: `getTextContent` da los trozos en orden del flujo, no de lectura. Se agrupan por línea y
  se ordenan por posición (`toLines`, la del importador) y se normaliza a NFC.
- **Límites conocidos**: un texto que cambia de PÁGINA aparece como borrado en una y añadido en otra (se compara
  página a página); y un diff muy largo puede tardar (tope de 1,5 s por página).
- **Validación en capas**: tipo `application/pdf` (o vacío: Windows a veces no lo informa; manda la cabecera), tamaño (20 MB), cabecera `%PDF-` en el primer KB (el tipo lo
  declara el navegador y no basta), y luego pdf.js: `PasswordException` -> «protegido con contraseña»; cualquier
  otro fallo -> «¿dañado?». Máx. 100 páginas. Sin texto en ningún lado -> aviso de «escaneado» y la vista Visual sigue.
- **Seguridad**: pdf.js 6 ya no evalúa código ni ejecuta scripts del PDF (las opciones `isEvalSupported` /
  `enableScripting` ya no existen para `getDocument`); sin `url` no hace red; el worker sale del bundle
  (`?url`), sin CDN. El texto extraído se pinta como hijo de `<ins>/<del>/<span>` (React lo escapa):
  ❌ `dangerouslySetInnerHTML`.
- **Pestaña siempre montada** (oculta con `hidden`, como las otras): al cambiar de pestaña no se pierden
  archivos ni resultado.
- Accesibilidad: `aria-pressed` en pestañas y vistas, `alt` en cada imagen, `role="status"`/`alert`, y el
  diff no depende solo del color (añadido subrayado, borrado tachado).

🔍 Pruébalo: compara dos PDF casi iguales (Texto: verde/rojo; Visual: rojo en la tercera imagen). Prueba un
`.txt`, un PDF corrupto, y lanza «Comparar» y cambia un archivo a mitad: no aparece el resultado viejo.
En DevTools → Red no sale ninguna petición con los PDF.

## Pestaña «Base64 ⇄ PDF» (`feature/base64/`)

- `parseBase64Pdf` (pura): acepta Base64 solo, `data:...;base64,` o el JSON de la API (`pdfBase64`).
  Valida caracteres y que empiece como un PDF (`%PDF-`) antes de mostrar nada. Acepta Base64 URL-safe.
- Las descargas se llaman `documento-DD_MM_AA-HHMMSS` (`documentName`), con la hora local del momento en que se generan.
- El resultado se calcula en el clic, no en un `useEffect`; editar el texto lo borra.
- `file.text()` es async: un contador en `useRef` descarta la lectura si el usuario ya cambió algo.
- Reutiliza `PdfViewer` (Blob URL que se revoca sola). No hay petición a la API.

🔍 Pruébalo: genera un PDF en «Rellenar», copia la respuesta de Postman y pégala. Prueba con el texto cortado a
la mitad y con el Base64 de una imagen.

**PDF a Base64** (`PdfToBase64`, misma pestaña): `FileReader.readAsDataURL` convierte sin bloquear; se comprueba la
cabecera `%PDF-` y el tamaño antes. La caja muestra solo los primeros 5.000 caracteres: copiar y descargar llevan todo.

🔍 Pruébalo: convierte un PDF, copia el Base64 y pégalo en «Base64 → PDF»: debe salir el mismo documento.

## Repaso de estilos (`index.css`, `compare.css`)

- **Scroll horizontal en móvil**: `grid-template-columns: 1fr` es `minmax(auto, 1fr)`: la columna no baja del
  ancho mínimo de su contenido. ❌ `1fr` con una barra `nowrap` dentro. ✅ `minmax(0, 1fr)` + `flex-wrap: wrap`.
- Las reglas de pantallas estrechas van juntas **al final** de `index.css` (900, 700 y 500 px): a igual
  especificidad gana la última.
- **Especificidad**: `main input:not(...)` pesa más que `.template-name` o `.form-field input`; lo que esas
  reglas ponían de `padding`/`font-size` nunca se aplicó (borrado).
- Variables nuevas: `--warning`, `--warning-border`, `--radius`, `--radius-card`, `--mono`.
- Dos estilos de selección: **relleno** (`.page-tabs`, solo la navegación principal y la posición de la marca de
  agua) y **suave** (`.view-tabs`, todas las subpestañas, también las de Comparar y Base64).
- Campo con error: borde + `box-shadow`, no `outline`, para no tapar el anillo de foco.

🔍 Pruébalo: DevTools → modo dispositivo a 375 px y en consola
`document.documentElement.scrollWidth <= innerWidth` en cada pestaña.

## Barra de formato (vista Diseño)

Tres piezas: `FormatToolbar.tsx` (pinta y pide), `textFormat.ts` (DOM puro, sin React) y
`designHistory.ts` (deshacer). `DesignEditor` las une: es el único que toca el iframe.

**Estado de la barra = derivado de la selección.** No se guarda "tamaño elegido": se LEE.
- `selectionchange` -> `requestAnimationFrame` -> `readFormat` -> `setFormat`.
- ❌ `setFormat(objetoNuevo)` en cada tecla: React re-renderiza aunque nada cambie.
- ✅ Updater que devuelve `prev` si es igual: React se salta el render.
- `null` / `''` = la selección mezcla valores.

**Borrador de un input controlado** (campo de tamaño): `value={draft ?? format.size ?? ''}`. Mientras
escribes manda `draft`; si no, lo derivado. Sin `useEffect` que copie uno en otro.
- ❌ Leer `draft` al aplicar: Enter enfoca el documento, el `blur` llega antes del re-render y aplica dos veces.
- ✅ Además del estado, una ref que se vacía al instante.
- ❌ Aplicar dentro del `blur`: se pisaba el cursor que acababas de poner con el clic. ✅ `setTimeout`.

**No perder la selección:** botones con `preventDefault` en `mousedown`; los desplegables y campos sí roban
el foco, así que la última selección vive en una ref.

**DOM propio en vez de `execCommand`** (salvo B/I/U):
- ❌ `fontSize`/`fontName` crean `<font>`; las listas quedan dentro de `<p>`.
- ❌ `el.style.x = ...` reescribe todo el atributo. ✅ Se edita el texto de `style`, solo esa propiedad.
- Un chip es indivisible y su `style` se pierde al guardar: se envuelve en un `<span>`.
- `setAttribute(nombre)` valida el nombre; para copiar atributos, `setAttributeNode(attr.cloneNode())`.
- Formato = siempre `<span>` (también sin selección). El `style` de celdas, encabezado y pie es diseño de la
  plantilla: "Quitar formato" no lo toca (ni el interlineado o la alineación del bloque).
- Quitar viñetas: los bloques del `<li>` salen tal cual y solo el texto suelto va a un `<p>`; al partir, el
  `id` se queda en la primera parte y la numeración sigue (`start`).
- Número y viñeta heredan del `<li>`, no del `<span>`: si toda la viñeta comparte fuente, tamaño o color,
  `syncMarker` los copia al `<li>`. Al centrar o alinear a la derecha, `list-style-position: inside`
  para que el número se mueva con el texto.
- `try/finally` en `runAction`: un fallo a medias igual se sincroniza y se puede deshacer.
- Un envoltorio no cruza `{{#each}}`/`{{#if}}`, celdas ni bloques. Si no se puede, no se toca nada.

**Deshacer:** el Ctrl+Z nativo no conoce los cambios hechos a mano. Se guardan copias del `<body>`
(`cloneNode`) y el cursor como ruta de hijos; escribir seguido (500 ms) es un solo paso. Máximo 100.
- Dos cursores por paso: antes del cambio (deshacer) y después (rehacer). Se anota en `beforeinput`.
  ❌ Sin él, el cursor caía suelto en `<body>` y lo tecleado salía en el PDF fuera de la hoja.
- Selector de color: `onChange` de React es el evento `input` (uno por cada tono al arrastrar). ✅ El paso de
  deshacer se cierra con el `change` NATIVO (o `blur`, o la siguiente acción), escuchado con `addEventListener`.

**Handlebars en una etiqueta** (`<p {{#if x}}class="a"{{/if}}>`): el parser lo lee como atributos sueltos y al
guardar quedaba roto. `designDoc.ts` lo codifica en `data-hb-attrs` y lo repone al serializar.

🔍 Pruébalo: predice el HTML (vista Dividido) al cambiar el tamaño de una palabra dos veces: ¿cuántos
`<span>` hay? Con React Profiler, escribe y mira si `FormatToolbar` se renderiza en cada tecla. Selecciona
dos celdas de la tabla, cambia el color y deshaz.

## Sangría (vista Diseño, `indent.ts`)

Entra por la misma puerta que el resto del formato: `FormatAction` -> `runAction` -> DOM del iframe. Un botón
o una tecla = un paso de deshacer.

- **Saber qué deshacer:** ❌ restar 36pt al margen que haya. ✅ `data-sangria` (pasos) y `data-sangria-base`
  (lo escrito antes). Al volver a 0 queda el `style` de la plantilla.
- **Medir en vez de adivinar el tope:** se aplica, se mide (`getBoundingClientRect`) y si no cabe se revierte.
- **Listas:** la sangría es la estructura (`<ul>` dentro del `<li>` anterior). Los comentarios `hb:` mandan: se
  mueve el bloque entero o nada.
- **Párrafo sangrado -> lista:** la sangría pasa al `<ul>`. ❌ En cada `<li>`: Enter la clonaba y las
  sublistas la sumaban.
- `syncMarker` mira solo el texto de su viñeta, no el de las sublistas.
- **Teclado:** el listener de `keydown` usa una variable local (`leaving`), no estado: no pinta nada.
  ❌ Capturar Tab sin salida. ✅ Esc y luego Tab.

🔍 Pruébalo: en Dividido, predice el HTML tras Tab en la segunda viñeta. ¿Y si hay un `{{#each}}` en medio?

## Utilidades (`feature/utilities/`)

Pestaña con subpestañas: el mismo patrón de `hidden` un nivel más abajo. El estado de cada herramienta sigue
dentro de ella; `UtilitiesPage` solo guarda cuál se ve.

## Carpeta local (`feature/local/`)

- **El disco es estado externo**, como el servidor: `useQuery` para carpeta y lista, `useMutation` para elegir,
  abrir y guardar. `networkMode: 'always'`.
- **Origen en UNA sola pieza de estado:** `session = { id, local }` en `TemplateEditorPage`. Un documento local
  tiene `id: null`, así que no existe camino hacia un `PUT`.
- **Gesto del usuario:** el selector y `requestPermission` solo funcionan desde un clic.
- **IndexedDB** guarda el handle (objeto, no texto); el permiso se vuelve a comprobar.
- **Conflictos:** antes de escribir se relee el archivo y se compara con lo que había al abrirlo.
- **Bytes:** `TextDecoder` con `fatal` e `ignoreBOM`; `file.text()` alteraría BOM y archivos no UTF-8.
- **Barra plegable** (`TemplateBar`): plegada muestra destino, nombre y el botón principal; el resto se oculta con
  `hidden` (no se desmonta) y la preferencia se guarda en `localStorage`.

🔍 Pruébalo: abre un archivo, cámbialo con otro editor y pulsa Guardar. En DevTools → Application → IndexedDB
mira qué se guardó.

- **Destino ≠ origen:** `destination` es estado aparte; el botón (Crear, Guardar, Subir, Guardar en carpeta) se
  DERIVA de comparar ambos.

## Rellenar un archivo local (`fill/fillSource.ts`)

- **Una forma común** (`FillSource`: id o null, versión, nombre, html, variables): el formulario no sabe si la
  plantilla viene de la base o del disco. Solo `useTemplatePreview` y `useGeneratePdf` eligen el endpoint.
- **Versión sin remontar el editor:** al guardar el archivo, el workspace avisa (`onLocalSaved`) y la sesión
  sube `rev`. ❌ Subir `n`: es la `key` del editor y perdería vista, cursor y deshacer.
- **Query key:** `['templates','preview','local', version, datos]`: la versión identifica el contenido sin meter
  100 KB de HTML en la key.
- **Permiso de la carpeta del documento:** `useFolderPermission(local.folder)`, no la elegida ahora.

🔍 Pruébalo: abre un archivo, escribe sin guardar y mira «Rellenar». Guarda y predice qué se reinicia: ¿el
formulario, el PDF ya generado, el cursor del editor? Mira en Network a qué URL va la petición.

## Enlaces (`link.ts`, `LinkDialog.tsx`)

- Misma puerta que el formato: `FormatAction` `link` / `unlink` → DOM del iframe → un paso de deshacer.
- **Lista blanca de esquemas**, no negra. El servidor vuelve a sanear la salida: un dato `javascript:` en
  `{{web}}` no llega al PDF.
- **No romper la estructura:** un `<a>` por tramo seguido de textos y chips; nunca envuelve celdas, viñetas ni
  comentarios `{{#each}}`. Un enlace tocado a medias se toma entero (sin `<a>` anidados).
- **Diálogo fuera de la barra:** se abre por ref (`linkRef.current.open()`) desde el botón y desde Ctrl+K; lee
  la selección en ese evento, no en un efecto.
- **Vistas previas:** `target="_blank"` + sandbox sin `allow-popups` = el clic no hace nada.

🔍 Pruébalo: selecciona dos celdas y crea un enlace; cuenta los `<a>` en Código. Deshaz una vez.

## Corrección · Sangría en fragmentos

❌ `body > div` como «hoja»: sin `.page`, la caja creada se trataba como hoja y cada Tab anidaba otra.
✅ Contenedores: `.page`, encabezado, pie y el ÚNICO `<div>` que envuelve el documento (no la caja propia).

## Correcciones · guardar, validar y previsualizar

- **La base de «sin guardar» es el disco**, no lo que se intentó escribir: `writeDocument` devuelve `saved`.
- **Validar antes de pedir:** `FillSource.problem` explica lo que la API rechazaría con un «Datos inválidos».
- **HTML no se edita con regex ingenuas:** un `<a` puede estar dentro de un atributo. `inertLinks` usa
  `DOMParser`; la vista previa usa un marcador de texto y pone el `<mark>` solo fuera de las etiquetas.
- **CORS no protege al servidor:** un `POST` `text/plain` llega sin preflight; por eso la API exige JSON y Origin.

🔍 Pruébalo: en la consola de otra web lanza un `fetch` `POST` a `:3000` y mira el estado en los logs.

## Extra · Interfaz más amable (cabecera, barra, móvil, panel, iconos)

- **Cabecera en una fila:** las pestañas y su estado siguen en `TemplateEditorPage`; `App` le pasa el final de la
  cabecera como prop (`headerEnd`). ❌ Subir el estado `tab` a `App` solo por el diseño.
- **Menú «Insertar / Importar»** (`InsertMenu.tsx`): los botones siguen siendo sus componentes, siempre montados.
  ❌ `{open && children}`: se perderían el archivo en proceso, los avisos y el `<dialog>`. ✅ Cerrado, la caja
  es `display: contents` y el CSS oculta solo los botones (menos el que tiene `aria-busy`).
- **Zoom «Ajustar»** (`useSheetZoom.ts`): en estado solo la elección del usuario; el zoom aplicado se DERIVA
  (`elegido ?? (estrecha ? 'fit' : el de siempre)`). La pantalla (`matchMedia`) entra con
  `useSyncExternalStore`; el ancho de la mesa, con `ResizeObserver`. La elección se recuerda hasta recargar.
- **Móvil:** el panel va debajo con `order` (mismo DOM: con teclado se recorre antes que el documento). La barra
  de formato es una fila con scroll propio; sus desplegables son nativos y no se recortan.
- **Interruptor obligatoria / opcional:** `role="switch"` + `aria-checked`, con el estado también en texto.
- **Zona de soltar** (`FilePicker`): toda la caja es la `<label>` del input nativo, que sigue siendo enfocable.
  ❌ `onDragLeave` sin mirar `relatedTarget`: parpadea al pasar por encima de los hijos.
- **Iconos** (`lib/Icon.tsx`): un solo juego SVG con `currentColor` y `aria-hidden`; el nombre accesible lo
  pone el botón. Un `<option>` no admite SVG: va solo el texto.

🔍 Pruébalo: a 375 px elige 100% de zoom, cambia a Código y vuelve: ¿qué zoom queda? Abre «Insertar /
Importar», elige un archivo inválido y predice dónde aparece el error con el menú ya cerrado.

## Inicio de sesión con Cognito (`feature/auth/`)

- **La sesión es estado externo** (Amplify la guarda en localStorage). `useUserId` se suscribe con un efecto
  (`Hub` + evento `storage`) y devuelve su limpieza. Tres valores: `undefined` (no se sabe), `null` (nadie), id.
  ❌ Empezar en `null`: parpadearía la pantalla de login a quien ya tiene sesión.
- **Carrera:** dos `getCurrentUser()` seguidos pueden resolverse al revés; un contador deja ganar solo al último.
- **Caché por usuario:** `<UserSession key={userId}>` crea su `QueryClient`. ❌ Uno global + `clear()` en un efecto:
  el primer render del usuario nuevo ya pintó los datos del anterior. Las peticiones en vuelo del anterior caen en
  un cliente que nadie mira. La `key` reinicia además editor, formulario y PDF.
- **Token:** `apiFetch` llama a `fetchAuthSession()` en cada petición (lo renueva si caducó). Un solo sitio, igual
  que los errores. ❌ Guardarlo en estado: caduca.
- **Sin login:** `authEnabled` es una constante de arranque (no cambia en ejecución); decide en `main.tsx` qué
  árbol montar. `LazyAuthGate` hace que Amplify UI y su CSS solo se descarguen si hace falta.
- **CSS:** `styles.css` de Amplify trae un reset global; se importan solo los componentes del Authenticator. El
  modo oscuro va por `ThemeProvider colorMode={theme}`, alimentado por el mismo `useTheme()` de la app.
- **«Cerrar sesión»** es una `useMutation`; no toca estado: Amplify avisa por `Hub` y la puerta cambia sola.

🔍 Pruébalo: escribe un nombre sin guardar, abre otra pestaña, sal y entra con otra cuenta. Vuelve a la primera y
predice qué queda. En Network mira la cabecera `Authorization` y el preflight `OPTIONS` que ahora aparece.

## «Mis PDF» en S3 (`feature/pdfs/`)

- **Sin API:** el navegador habla con S3 (`aws-amplify/storage`) con credenciales temporales del Identity Pool.
  Que cada uno vea solo lo suyo lo impone IAM (`pdfs/{identityId}/*`), no React.
- **La key es la identidad del PDF:** `<fecha de generación>_<nombre>.pdf`. Reintentar o pulsar dos veces escribe
  el mismo objeto. ❌ Fecha del clic: copias duplicadas.
- **«Guardado» se deriva** de la lista de S3 preguntando por ese `fileName`. ❌ `useState(false)` + efecto para
  reiniciarlo: el PDF nuevo heredaría el estado. Borrarlo en «Mis PDF» reactiva el botón solo.
- **La mutación vive en `FillTemplate`**, junto a `useGeneratePdf`: por encima de la `key` que remonta la sesión.
- **`uploadData` devuelve una tarea**, no una promesa: se espera `.result`.
- **`onSuccess` devuelve `invalidateQueries`:** la mutación sigue `isPending` hasta que la lista está al día.
- **Ver:** la pestaña se abre en el clic y recibe la URL después. ❌ `window.open` tras un `await`: bloqueado.
- **Mutaciones por fila** (`PdfRow`): cada una con su «Borrando…» y su error.
- **`enabled: active`:** la pestaña sigue montada (oculta) y la lista se pide al abrirla.

🔍 Pruébalo: genera, guarda, vuelve a generar (¿qué dice el botón?). Borra en «Mis PDF» y vuelve a «Rellenar».
En Network mira las peticiones a `cognito-identity` y a S3, y abre la URL firmada pasados 5 minutos.

## Pantalla «Rellenar»: más espacio y barras ordenadas

- **Proporción:** `.fill-layout` pasa de `3fr | 2fr` (máx. 1280px) a `minmax(340px,2fr) | minmax(0,3fr)` (máx. 1800px):
  el resultado ocupa ~60 % y la vista previa deja de verse a 0.5. ≤900px sigue apilado.
- **Zoom:** `useSheetZoom` acepta `'fit'` como valor por defecto; la vista previa arranca en «Ajustar al ancho».
  El zoom ELEGIDO sigue mandando (derivado, sin `useEffect`).
- **Alto:** mesa y iframe PDF usan `100vh - 150px` (antes 190/150 con huecos).
- **Pestañas de resultado:** UNA fila (`nowrap` + scroll horizontal), con icono, misma pastilla de 34px que `.page-tabs`.
  ❌ Rejilla 3+3 que dependía de un container query.
- **Cabecera:** `.header-end` separado por una línea; sus botones comparten altura/forma con las pestañas.
- **Formulario:** herramientas (datos de prueba, JSON) en una fila con separador; «Generar PDF» primaria destacada.
- **Visor PDF:** `.pdf-toolbar` junto al enlace Descargar y Guardar, en una fila sobre el iframe.

## «PDF a texto» en Utilidades (`feature/pdf-extract/`)

- **Extracción en la API, no en el navegador:** misma lógica que «Rellenar» (`extractPdf`: un parseo, tres formatos),
  así el resultado es idéntico. Endpoint nuevo `POST /api/documents/extract { pdfBase64 } -> { extracted?, extractionError? }`.
  ❌ pdf.js en el front: sería otra extracción con otro resultado. Coste: el PDF viaja a la API (no se guarda).
- **Base64 en JSON** como el resto de la API. Topes: 4 MB de PDF (AWS Lambda admite 6 MB de petición y Base64 pesa 4/3), cabecera
  `%PDF-` y Base64 válido -> 400/413 claros. Un fallo de extracción NO rechaza: va en `extractionError`.
- **Es una acción, no una lectura:** `useMutation` lanzada al elegir el archivo (evento). ❌ `useEffect` sobre `file`.
  Cancelación manual con un `AbortController` por petición en un `useRef`; «cancelado» se deriva de
  `mutation.variables.signal.aborted` (sin otro `useState`).
- **Se reutiliza** `FilePicker`, `ExtractedContent` (pinta como texto en `<pre>`, nunca HTML), `EXTRACT_FORMATS` y
  `CopyButton`. Las tres pestañas quedan montadas y la inactiva con `hidden`.
- **Validación en el cliente antes de enviar:** tamaño y cabecera `%PDF-` (el nombre `.pdf` no basta).
- Estados: sin archivo, extrayendo (con «Cancelar»), error (validación o API), PDF sin texto (`''`) y
  `extractionError`. CSS propio en `pdfExtract.css`.

🔍 Pruébalo: elige un PDF escaneado (sin texto) y uno de texto; mira en Network el cuerpo `{ pdfBase64 }` y cancela
a mitad con un PDF grande: la petición queda en «cancelled».

## Validación de imágenes e importaciones en el front (`html-template/imageSniff.ts`)

- **Qué se valida:** antes de incrustar una imagen se leen sus primeros bytes (`sniffImage`: PNG, JPEG, GIF, WebP;
  SVG por texto `<svg`). Si no coincide con ninguno, se rechaza. El `data:` usa el MIME **detectado**, no el declarado.
  Los SVG pasan además por `isSafeSvg` (sin `<script>`, `on*=`, `<foreignObject>`, `javascript:`, entidades ni
  referencias externas). Las imágenes de un DOCX pasan por el mismo camino (no se fía su `contentType`).
- **Por qué `file.type` no basta:** el navegador lo deduce de la extensión; un `shell.php` renombrado a `foto.jpg`
  llega como `image/jpeg`. ❌ `if (file.type.startsWith('image/'))` -> ✅ mirar el contenido.
- **Importar:** tope de 25 MB y cabecera (`PK\x03\x04` para DOCX, `%PDF-` para PDF); el HTML solo admite
  `.html/.htm/.xhtml` y sin bytes NUL. El HTML NO se sanea en el cliente.
- **Topes de tamaño:** una imagen de entrada no puede pasar de 10 MB (`MAX_INPUT_IMAGE_BYTES`; se mira `file.size`
  ANTES de leer el archivo). El error se ve en `ImageButton`; en un DOCX esa imagen cuenta como omitida y sale en el
  aviso. ~~Al guardar en «Mis PDF» el tope era 25 MB (`MAX_SAVED_PDF_BYTES`, `PdfTooLargeError`)~~: **obsoleto**, se
  borró (ver «Correcciones de la auditoría — editor y limpieza»); ahora solo limita la API (15 MB al generar).
- **La defensa definitiva es la API:** el front es ayuda de usabilidad; cualquiera puede saltárselo con `curl`.
  La API vuelve a validar y sanea.

## Menú de usuario en la cabecera (`feature/auth/UserMenu.tsx`)

- **Qué cambió:** «Mis PDF» ya no es una pestaña de `.page-tabs` (no cuadraba con Editar/Rellenar/Utilidades, que son
  *modos* de la página). Ahora hay un botón de cuenta (icono + flecha) en `.header-end` con un desplegable:
  «Mis PDF» (solo si `storageEnabled`), tema Claro/Oscuro y «Cerrar sesión» (solo si `authEnabled`). `ApiStatus`
  sigue fuera del menú. El valor `'pdfs'` de `tab` y el panel `MyPdfsPage` (siempre montado, con `hidden`) siguen igual.
- **Cómo abre la pestaña:** ❌ subir `tab` a `App`. ✅ `headerEnd` pasó de nodo a **función** `(api) => ReactNode`;
  `TemplateEditorPage` le da `{ openPdfs, pdfsActive }`. El estado sigue en un solo sitio y `App` no sabe de pestañas.
  Con «Mis PDF» activo el ítem lleva `aria-current` y ninguna pestaña queda pulsada (a propósito).
- **Accesibilidad (menu button, WAI-ARIA):** `aria-haspopup="menu"` + `aria-expanded`; `role="menu"`/`menuitem`;
  Escape, clic fuera o elegir cierran; Escape y elegir devuelven el foco al botón; flechas/Inicio/Fin mueven el foco.
  Los ítems tienen `tabIndex=-1` (se llega con flechas; al abrir se enfoca el primero).
- **Sin duplicar:** reutiliza `SignOutButton` (nueva prop `menuItem`), `Icon` (iconos nuevos `user`, `logout`) y
  `setTheme/useTheme`. El `useEffect` de «clic fuera» solo escucha mientras está abierto y se limpia solo.
- **CSS:** pastilla de 34px/99px como las demás; desplegable `position:absolute; right:0` con `max-width: calc(100vw - 24px)`
  para no salirse en móvil; colores con las variables del proyecto (vale para claro y oscuro).

🔍 Pruébalo: abre el menú con el teclado (Enter, flechas, Escape) y mira cómo vuelve el foco; elige «Mis PDF» y
comprueba `aria-current` en el ítem; en móvil (<500px) abre el menú y mira que no se corte.

## Panel del editor como barra de iconos (`HtmlVariablePanel.tsx`)

- **Qué cambió:** en pantalla >900px la columna lateral pasó de 300px a 48px: una barra con 7 iconos (Variables, Lista,
  Imagen, Condición | Encabezado y pie, Márgenes, Marca de agua; separador entre «Insertar» y «Página»). Cada icono
  abre un panel flotante de 320px (`position:absolute` sobre la hoja, con sombra/borde como `.user-menu-list`) y la
  hoja no se mueve ni se estrecha: el diseño de la plantilla manda. A ≤900px todo sigue apilado como antes.
- **Una sola instancia:** ❌ montar el contenido dos veces (uno para la barra, otro para móvil). ✅ Cada herramienta
  es un `pane()` siempre montado; en la barra se oculta con `hidden`, en estrecha `hidden` es `false`. Así no se pierde lo
  escrito en ListForm/ConditionForm/«Nueva variable»/búsqueda al cerrar el panel.
- **Estado:** solo se guarda cuál está abierto (`active`, uno a la vez). Que haya barra o no es DERIVADO de la pantalla
  con `useMediaQuery` (`lib/useMediaQuery.ts`, `useSyncExternalStore` como `useSheetZoom`).
- **Cierre:** Escape (el foco vuelve al icono), clic fuera (`pointerdown` en `document`), volver a pulsar el icono, y clic
  dentro del iframe de Diseño (el iframe no propaga eventos: se detecta por el `blur` de la ventana, ignorando el que
  provoca insertar desde el propio panel). «Variables» se queda abierto para insertar varias seguidas; Lista, Imagen y
  Condición se cierran tras insertar bien (`insertAndClose`).
- **Los `<details>`** de cada tarjeta se dejan abiertos en la barra (efecto al activar la barra) y su título queda como
  cabecera no clicable. La lógica de inserción (`handleInsert` en el workspace) no se tocó.
- ARIA: botones con `aria-label`, `title`, `aria-expanded`, `aria-controls`; barra `role="toolbar"`.

🔍 Pruébalo: abre Variables, inserta dos seguidas (el panel sigue abierto); escribe en «Nueva lista», cierra con Escape y
reábrelo (lo escrito sigue); estrecha la ventana a <900px y mira que vuelve el panel apilado.

## Extra · Barra de plantilla en lenguaje claro ✅
Misma funcionalidad (handlers, destino db/local, permisos, conflictos, `DESTINATION_KEY`), otra presentación.
- **Fila principal siempre visible** (ya no se pliega con «Abrir»; se borró la preferencia `document-bar-open`):
  «Mis plantillas» · nombre · estado · botón primario · «⋯ Más» (`BarMoreMenu.tsx`, patrón de `UserMenu`).
- **Segunda línea:** «Se guarda en:» (`SaveDestination.tsx`: `role="radiogroup"` con radios nativos, así las flechas y
  el lector funcionan solos) + «?» (popover no modal: Escape / clic fuera) + «Categoría (opcional)».
- **Un solo texto de ayuda** (`hint` en `TemplateBar`), derivado de los mismos casos de antes; sustituye al `title`,
  `p.origin` y los hints de la sección de carpeta.
- **Carpeta:** `LocalFolderBar` pasa a ser una tarjeta que solo se monta con destino «carpeta de mi equipo». Cada acción
  aparece UNA vez: permiso/«Elegir carpeta» en la tarjeta (prop `access`), «Cambiar carpeta…» y «Olvidar carpeta» en «⋯ Más».
- ❌ Controles duplicados y jerga. ✅ Estado en un sitio, acción en un sitio.
- **De 3 a 2 filas (escritorio):** ❌ la frase de ayuda era un `<p class="bar-hint">` aparte (3.ª fila). ✅ El mismo `hint`
  va al `title` del botón primario y a un `<span id="bar-hint" class="sr-only">` enlazado con `aria-describedby`.
  El aviso de navegador sin carpetas pasa a «Carpetas: solo Chrome o Edge.» en la misma línea (el texto completo
  sigue en el `title` de la opción desactivada). Se borró `.bar-hint` del CSS; en <700px sigue envolviendo.

| Antes | Ahora |
|---|---|
| Abrir (plegable) | siempre visible; se elimina |
| Abrir plantilla ▾ | Mis plantillas ▾ |
| Dónde guardar: Base de datos / Carpeta local | Se guarda en: En la aplicación / En una carpeta de mi equipo |
| Sección | Categoría (opcional) |
| Crear / Guardar | Crear plantilla / Guardar cambios |
| Subir | Guardar también en la aplicación |
| Guardar en carpeta | Guardar copia en la carpeta |
| Guardar como en «X»… | ⋯ Más > Guardar como archivo nuevo… |
| Borrar | ⋯ Más > Borrar plantilla |
| Cambiar carpeta / Olvidar | ⋯ Más > Cambiar carpeta… / Olvidar carpeta |
| Abrir archivo | Archivos de la carpeta |
| Permitir acceso / Elegir carpeta (2 sitios) | uno solo, en la tarjeta de carpeta |
| Barra en 3 filas (fila de ayuda aparte) | 2 filas: ayuda en el `title` del botón + `sr-only` |

🔍 Pruébalo: cambia entre las dos opciones de «Se guarda en:» con las flechas; abre «?» y cierra con Escape; abre «⋯ Más»
con el teclado; estrecha a <700px (nombre y botón a ancho completo).

## Correcciones de la revisión (carpeta local, menús, panel)
- **«Olvidar carpeta» con un archivo abierto:** si no hay carpeta elegida (`localFolder.data` null) la tarjeta ofrece siempre
  «Elegir carpeta» (antes `readyFolder` seguía true por el archivo y no salía nada) y ya no dice «Carpeta: X» de una carpeta
  olvidada; la carpeta del archivo abierto se explica en la nota de debajo.
- **Errores de carpeta:** `folderAction.error` sale en la tarjeta (prop `folderError`), no mezclado en el error de guardado
  (que tapaba al otro); el botón de acceso se desactiva mientras `folderAction.isPending`.
- **Importar Word/PDF:** `checkHeader(...)` ahora tiene `.catch` → «No se pudo leer el archivo.»
- **PDF → 4 MB** (`PdfExtractPage`): Lambda admite 6 MB de petición y el Base64 añade 33 %.
- **Menús que no se cerraban al hacer clic en la hoja:** el clic dentro del iframe no llega a `document`.
  Nuevo hook `lib/useDismiss.ts` (clic fuera + `blur` de la ventana hacia un iframe); lo usan `BarMoreMenu`, `UserMenu`,
  `SaveDestination` (popover «?») y `HtmlVariablePanel`. En el panel, tras insertar (foco ya en el iframe) el hook escucha
  clic y Escape DENTRO del iframe, así que «Variables» se cierra igualmente.
- **Panel en modo carril:** los `<summary>` no son enfocables (`tabindex="-1"`) y `open` se fuerza al cambiar de panel:
  con Tab + Enter ya no se pliega una tarjeta que no se puede reabrir.

## SVG: mismas reglas que la API (`imageSniff.ts`)
- **Qué cambió:** ❌ `isSafeSvg` (lista propia, más laxa y más estricta a la vez que la API) -> ✅ `svgProblem(texto)`, un port de
  `svgProblem` de `api/src/lib/imageData.ts`: devuelve el **motivo** (o `null` si el SVG es inerte). Lo que se acepta al elegir
  el archivo ya no lo borra la API al guardar.
- **Acepta:** `style="fill:url(&quot;#g&quot;)"` (se decodifican entidades numéricas y las nombradas `quot amp lt gt apos`, hasta
  3 pasadas), `url(#id)`, `href="#id"` e `<image href="data:image/(png|jpeg|gif|webp);base64,…">` solo si los **magic bytes**
  coinciden con el MIME declarado (nunca un `data:` de otro SVG: sin recursión).
- **Rechaza:** `script/foreignObject/iframe/object/embed/applet/frame/frameset/meta/link/base`, `on*=`, `javascript:`,
  `vbscript:`, `data:text/html`, `<!ENTITY`, `<?xml-stylesheet`, `@import`, DOCTYPE con `[`, href/src que no empiece por `#`,
  `url(` que no empiece por `#`.
- **Mensaje:** `images.ts` ya no dice siempre «scripts, eventos o enlaces externos»: `El SVG no se puede usar: <motivo>.`
- **Si cambia la política de la API, hay que cambiarla aquí** (están duplicadas a propósito: el front no puede importar de `api/`).
  Sin infraestructura de tests en `web/`; se probó a mano con `node` sobre casos (válidos: fill con `&quot;`, `<image>` PNG; rechazados:
  script, `onload`, URL externa, `url(http…)`, xml-stylesheet, DOCTYPE con ENTITY, `data:text/html`, PNG falso, SVG anidado).
- **Imagen > 1,5 MB (API 413 `imagen_grande`):** `apiFetch` ya convierte cualquier respuesta no-OK en `ApiError` con el `detail` de la
  API, así que `save.error.message` (barra de plantilla, `role="alert"`) muestra «Una imagen pesa más de 1,5 MB…» (+ código de petición); no hace
  falta código nuevo. Al insertar, `fileToDataUrl` ya reduce a ~500 KB (`MAX_DATA_URL`), así que una imagen subida con el botón nunca llega a 1,5 MB;
  solo puede pasar pegando HTML con un `data:` enorme, y entonces responde la API. Por eso no se añadió un aviso en el front.

🔍 Pruébalo: sube un SVG con `<rect style="fill:url(&quot;#g&quot;)"/>` y un `<linearGradient id="g">`; luego otro con `onload=` y lee el motivo.

## Correcciones de la auditoría — analizador y formulario
- **`{{../cliente}}` en un `each`:** ❌ se tomaba como campo de la lista. ✅ `analyze.ts` mira `path.depth`: si es > 0 (`../`, `../../`)
  se registra como variable de primer nivel. Mismo criterio que `analyzeVariables` de la API.
- **Campo con punto dentro de una lista** (`{{#each items}}{{cliente.nombre}}{{/each}}`): RHF lo leería como objeto anidado y la API
  responde 422. `problemOf` (`fillSource.ts`) lo avisa para archivos locales, igual que `{{cliente.nombre}}` fuera de listas.
- **Límites en el formulario:** `buildSchema` aplica 10.000 caracteres por texto y 500 filas por lista (`MAX_TEXT`/`MAX_ROWS`,
  exportadas desde `jsonImport.ts`), con el nombre del campo en el mensaje.
- **Tests:** Vitest (entorno `node`, solo funciones puras) en `analyze.test.ts` y `formModel.test.ts`; `npm test`.
  `writeDocument`/`designDoc` no se probaron: necesitan DOM.

## Correcciones de la auditoría — editor y limpieza
- **Texto perdido al crear plantilla:** al responder el POST, `onOpen(id)` cambia la `key` y monta otro editor con la versión del servidor.
  ❌ Lo escrito mientras viajaba la petición se perdía. ✅ `creating = save.isPending && templateId === null`: `.html-workspace` lleva
  `inert` (bloquea teclado, ratón y foco, también en el iframe de Diseño y CodeMirror), el nombre y la categoría de `TemplateBar` se
  desactivan y se muestra «Guardando…» (`role="status"`). Al actualizar una existente no hace falta: ya se conserva lo escrito.
- **Código sin uso borrado:** `PdfTooLargeError`, `MAX_SAVED_PDF_BYTES`, `base64Bytes` y la comprobación de 25 MB al guardar en «Mis PDF»:
  «Guardar» solo recibe PDF de la API, que ya rechaza los de más de 15 MB. (Las menciones antiguas en secciones previas de estas notas quedan obsoletas.)
- **`useObjectUrl` genérico** (`<T>(source, toBlob)`): lo usa también `compare/VisualView.tsx` y se borra `compare/useBlobUrl.ts` (mismo patrón, misma revocación de URLs).
- **`lib/readBase64.ts`:** una sola copia (antes idéntica en `PdfToBase64` y `PdfExtractPage`).
- **`useSheetZoom`** usa `lib/useMediaQuery` en vez de su propio `matchMedia` + subscribe.
- **`lib/useMenuKeys.ts`:** el teclado del «menu button» (foco inicial, flechas, Inicio/Fin, Escape, Tab) vive en un hook junto a `useDismiss`; lo usan `UserMenu` y `BarMoreMenu`.
- **Menores:** `MAX_INPUT_IMAGE_BYTES` ya no se exporta; `Destination` se importa de `SaveDestination` (sin re-export en `TemplateBar`);
  `ConditionForm` recibe `onInsert={insertAndClose}`. `pane()` conserva el `TOOLS.find` del `label`: pasarlo a mano en 7 llamadas duplicaría las etiquetas.

## Mejoras de diseño del editor

- Barra de formato: en pantalla estrecha se ve deshacer y estilo de texto; el resto, tras «Más» (❌ una fila con scroll: se cortaba; ❌ todo envuelto: tapaba el documento).
- `blockedReason`: el motivo por el que «Crear/Guardar» está apagado se ve como texto (❌ botón apagado sin explicación).
- `button.primary:disabled`: sin opacidad, para que el texto se lea.
- Barra lateral: etiqueta corta bajo cada icono (el `aria-label` la contiene).
- ≤500px: destino y categoría se pliegan tras un botón.
- Táctil o ≤700px: controles de al menos 44px.

## Mejoras de diseño: formulario y utilidades

- Pestañas del resultado: envuelven en otra línea (❌ scroll horizontal).
- `FilePicker`: input nativo oculto a la vista y enfocable; foco visible en la caja.
- «Comparar»: texto visible con lo que falta.
- Formulario: sin `{{clave}}` como placeholder e introducción en una línea.

## Encabezado: etiqueta e imagen al lado

- La etiqueta «Encabezado / Pie de página» del editor va fuera de la caja (❌ `float`: desordenaba las líneas).
- Barra de imagen agrupada: tamaño, posición (con botón activo), «Texto al lado» (casilla) y quitar (❌ 13 botones seguidos).
- «Texto al lado» vale para cualquier imagen, y al subir una queda seleccionada con sus opciones a la vista.
- `wrapImage`: imagen a un lado y texto al otro con `float`; la caja usa `flow-root` (editor y PDF).
