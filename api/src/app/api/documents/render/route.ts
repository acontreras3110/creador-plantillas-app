import { requireOwner } from "@/lib/auth";
import { DocumentRenderInput, prepareDocument } from "@/lib/documents";
import { body, handler, HttpError, json } from "@/lib/http";
import { renderTemplate } from "@/lib/render";
import { semaphore } from "@/lib/semaphore";

export const dynamic = "force-dynamic";

// Cada petición trae la plantilla entera (hasta 10 MB): como en el PDF, 3 a la vez. La cola tiene
// tope para que una avalancha no acumule cuerpos en memoria.
const withSlot = semaphore(3, {
  maxQueue: 20,
  onFull: () => new HttpError(429, "Demasiadas vistas previas a la vez: reintenta en un momento", "cola_llena"),
});

/**
 * POST /api/documents/render  { name, html, variables, data } -> { html }
 * Vista previa de un borrador que NO está en la base (p. ej. un archivo local). No guarda nada.
 */
export const POST = handler(async (req: Request) => {
  await requireOwner(req); // antes de la cola: un anónimo no ocupa cupo
  try {
    return await withSlot(async () => {
      const input = await body(req, DocumentRenderInput);
      return json({ html: renderTemplate(prepareDocument(input), input.data, { requireAll: false }) });
    }, req.signal);
  } catch (e) {
    if (req.signal.aborted) return new Response(null, { status: 499 }); // se cansó de esperar en cola
    throw e;
  }
}, { okLevel: "debug" });
