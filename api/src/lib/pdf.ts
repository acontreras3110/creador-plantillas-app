import { chromium, type Browser, type BrowserContext } from "playwright";
import { marginCss, marginTemplate, reservedMargin, splitHeaderFooter } from "./headerFooter";
import { HttpError } from "./http";
import { log, outsideRequest } from "./logger";
import { semaphore } from "./semaphore";

/**
 * HTML -> PDF con Chromium (Playwright).
 *
 * - UN navegador reutilizado (arrancarlo cuesta ~1 s); un CONTEXTO nuevo por petición
 *   (aislado: sin cookies/estado compartido) que se cierra siempre (finally).
 * - Sin JavaScript (`javaScriptEnabled: false`) y sin red (toda petición se aborta):
 *   aunque algo se colara en el HTML, no puede ejecutar ni llamar a nada.
 * - Timeout por petición y máximo de PDFs simultáneos (cada página consume memoria).
 * - Cancelable con un AbortSignal (el cliente cortó): en cola no llega a empezar; generando,
 *   se abandona y se cierra el contexto. En ambos casos la promesa rechaza con `signal.reason`.
 */
type ChromiumStatus = "sin_arrancar" | "arrancando" | "conectado" | "desconectado" | "error";
const g = globalThis as unknown as { browser?: Promise<Browser>; chromiumStatus?: ChromiumStatus };

/** Estado para /api/health: solo mira, nunca arranca el navegador. */
export const chromiumStatus = (): ChromiumStatus => g.chromiumStatus ?? "sin_arrancar";

function getBrowser(): Promise<Browser> {
  if (!g.browser) {
    // Guardamos la PROMESA (no el Browser): si llegan 5 peticiones a la vez mientras
    // arranca, todas esperan al mismo arranque en vez de lanzar 5 navegadores.
    const start = Date.now();
    log.info("pdf.getBrowser", "Arrancando Chromium");
    g.chromiumStatus = "arrancando";
    g.browser = chromium.launch({ args: ["--disable-dev-shm-usage"] });
    g.browser.then(
      (b) => {
        g.chromiumStatus = "conectado";
        log.info("pdf.getBrowser", "Chromium listo", { version: b.version(), ms: Date.now() - start });
        b.on("disconnected", () => {
          g.browser = undefined; // se cayó -> relanzar la próxima vez
          g.chromiumStatus = "desconectado";
          outsideRequest(() => log.error("pdf.getBrowser", "Chromium desconectado o caído"));
        });
      },
      (err: unknown) => {
        g.browser = undefined; // no arrancó -> reintentar la próxima vez
        g.chromiumStatus = "error";
        // Excepción a "sin mensajes": al arrancar no hay datos del usuario y la 1ª línea es la causa.
        const detalle = err instanceof Error ? err.message.split("\n")[0] : undefined;
        log.error("pdf.getBrowser", "Chromium no arrancó", { ms: Date.now() - start, detalle, err });
      },
    );
  }
  return g.browser;
}

// Como mucho 3 PDFs a la vez; el resto espera en cola.
const withSlot = semaphore(3, {
  onQueue: (posicion, enCurso) => log.info("pdf.queue", "PDF en cola", { posicion, enCurso }),
});

const FORMAT = { format: "Letter", printBackground: true, preferCSSPageSize: true } as const;

async function openPage(context: BrowserContext, timeoutMs: number) {
  const page = await context.newPage();
  page.setDefaultTimeout(timeoutMs);
  await page.route("**/*", (route) => route.abort("blockedbyclient")); // sin red
  return page;
}

async function printPage(context: BrowserContext, html: string, timeoutMs: number): Promise<Buffer> {
  const page = await openPage(context, timeoutMs);
  const { body, header, footer, styles, margins } = splitHeaderFooter(html);
  if (!header && !footer) {
    await page.setContent(html, { waitUntil: "load" });
    return page.pdf(FORMAT);
  }

  const headerTemplate = marginTemplate(header, styles, "top");
  const footerTemplate = marginTemplate(footer, styles, "bottom");
  // Medir cada caja (al ancho de una hoja Carta) para reservarle ese margen.
  await page.setViewportSize({ width: 816, height: 1056 });
  const measure = async (part: string | null, template: string) => {
    if (!part) return 0;
    await page.setContent(`<body style="margin: 0"><div id="box" style="display: flow-root">${template}</div></body>`, {
      waitUntil: "load",
    });
    return reservedMargin((await page.locator("#box").boundingBox())?.height ?? 0);
  };
  const top = await measure(header, headerTemplate);
  const bottom = await measure(footer, footerTemplate);

  const css = marginCss(top, bottom, margins); // al final: gana a los estilos de la plantilla
  await page.setContent(body.includes("</body>") ? body.replace("</body>", () => `${css}</body>`) : body + css, {
    waitUntil: "load",
  });
  return page.pdf({ ...FORMAT, displayHeaderFooter: true, headerTemplate, footerTemplate });
}
function generate(html: string, timeoutMs: number, signal: AbortSignal | undefined, onStart: (queueMs: number) => void) {
  return withSlot(async (queueMs) => {
    onStart(queueMs);
    const browser = await getBrowser();
    signal?.throwIfAborted();
    const context = await browser.newContext({ javaScriptEnabled: false });
    // No basta con cerrar el contexto al abortar y esperar el error: si se cierra mientras
    // `newPage()` está en curso, esa promesa NO termina nunca (y el cupo se perdería).
    // Por eso se compite contra la señal; el `finally` cierra el contexto y corta el trabajo.
    let onAbort = () => {};
    const aborted = new Promise<never>((_, reject) => {
      onAbort = () => reject(signal!.reason);
      signal?.addEventListener("abort", onAbort, { once: true });
    });
    try {
      signal?.throwIfAborted(); // abortado durante newContext: el listener ya no saltaría
      // `race` se suscribe a las dos: la que pierda no queda como rechazo sin manejar.
      return await Promise.race([printPage(context, html, timeoutMs), aborted]);
    } catch (e) {
      signal?.throwIfAborted(); // si falló estando abortado, es cancelación y no error
      if (e instanceof Error && e.name === "TimeoutError") throw new HttpError(504, "El PDF tardó demasiado", "pdf_timeout");
      throw e;
    } finally {
      signal?.removeEventListener("abort", onAbort);
      await context.close();
    }
  }, signal);
}

type PdfOptions = { signal?: AbortSignal; timeoutMs?: number; templateId?: number };

/** `generate` + registro del resultado. `templateId` solo sirve para el log. */
export async function htmlToPdf(
  html: string,
  { signal, timeoutMs = 20_000, templateId }: PdfOptions = {},
): Promise<Buffer> {
  const start = Date.now();
  let esperaMs: number | undefined; // undefined = no llegó a salir de la cola
  try {
    const pdf = await generate(html, timeoutMs, signal, (ms) => (esperaMs = ms));
    log.info("pdf.htmlToPdf", "PDF generado", { templateId, ms: Date.now() - start, esperaMs, bytes: pdf.length });
    return pdf;
  } catch (err) {
    const fields = { templateId, ms: Date.now() - start };
    if (signal?.aborted) {
      const fase = esperaMs === undefined ? "cola" : "generando";
      log.info("pdf.htmlToPdf", "PDF cancelado por el cliente", { ...fields, fase });
    } else if (err instanceof HttpError && err.status === 504) {
      log.error("pdf.htmlToPdf", "Timeout generando PDF", fields);
    } else {
      // WARN y sin pila: la registra el handler junto con el 500.
      log.warn("pdf.htmlToPdf", "Fallo generando PDF", { ...fields, err });
    }
    throw err;
  }
}
