/**
 * Semáforo mínimo: como mucho `max` tareas a la vez; el resto espera en cola (con tope opcional).
 * Cancelable: si la señal se aborta mientras espera, sale de la cola sin consumir cupo.
 */
type Options = {
  maxQueue?: number;
  /** Error cuando la cola está llena. */
  onFull?: () => Error;
  onQueue?: (position: number, running: number) => void;
};

export function semaphore(max: number, { maxQueue = Infinity, onFull, onQueue }: Options = {}) {
  let running = 0; // cupos ocupados
  const queue: (() => void)[] = [];

  /** Espera en cola a que le TRASPASEN un cupo; si se aborta antes, sale de la cola. */
  const waitTurn = (signal?: AbortSignal) =>
    new Promise<void>((resolve, reject) => {
      const turn = () => {
        signal?.removeEventListener("abort", onAbort);
        resolve();
      };
      // Solo puede saltar mientras `turn` sigue en la cola (`turn` retira este listener).
      const onAbort = () => {
        queue.splice(queue.indexOf(turn), 1);
        reject(signal!.reason);
      };
      queue.push(turn);
      signal?.addEventListener("abort", onAbort, { once: true });
    });

  return async function withSlot<T>(fn: (queueMs: number) => Promise<T>, signal?: AbortSignal): Promise<T> {
    signal?.throwIfAborted();
    let queueMs = 0;
    if (running >= max) {
      if (queue.length >= maxQueue) throw onFull?.() ?? new Error("Cola llena");
      const start = Date.now();
      onQueue?.(queue.length + 1, running);
      await waitTurn(signal);
      queueMs = Date.now() - start;
    } else running++;
    try {
      signal?.throwIfAborted(); // abortado justo después de recibir el turno
      return await fn(queueMs);
    } finally {
      // El cupo pasa DIRECTO al siguiente (running no baja): así una petición recién llegada
      // no puede colarse entre que se libera y el que esperaba se reanuda.
      const next = queue.shift();
      if (next) next();
      else running--;
    }
  };
}
