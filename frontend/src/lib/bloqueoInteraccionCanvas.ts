// =============================================================================
// USER INTERACTION LOCK DEL LIENZO (pausa del autoguardado durante gestos)
// -----------------------------------------------------------------------------
// Mientras el operador mantiene un gesto activo sobre el lienzo —arrastre
// (drag), cambio de tamaño (resize), dibujado o toque (pointerdown /
// touchmove)— el reloj del autoguardado queda EN PAUSA. El guardado sólo se
// reprograma cuando el gesto termina (pointerup / touchend / pointercancel /
// touchcancel).
//
// Implementación: listeners en FASE DE CAPTURA sobre `window`, así el lock se
// activa ANTES de que corran los handlers del motor de gestos y se libera ANTES
// de su `pointerup` (donde el motor llama a `guardadoEditor.programar`).
//
// Módulo de DOM puro: no hace fetch ni conoce el estado del lienzo. Lo consume
// lib/debounceGuardado.ts (reloj del autoguardado).
// =============================================================================

type Escucha = (interaccionActiva: boolean) => void;

const punterosActivos = new Set<number>();
let toqueActivo = false;
let ultimaActiva = false;
const escuchas: Escucha[] = [];

/** ¿Hay un gesto de puntero/toque activo AHORA MISMO? */
export function hayInteraccionCanvasActiva(): boolean {
  return punterosActivos.size > 0 || toqueActivo;
}

/** Observa las transiciones del lock (`true` = empieza gesto, `false` = terminó). */
export function observarInteraccionCanvas(escucha: Escucha): () => void {
  escuchas.push(escucha);
  return (): void => {
    const i = escuchas.indexOf(escucha);
    if (i >= 0) escuchas.splice(i, 1);
  };
}

function notificar(): void {
  const activa = hayInteraccionCanvasActiva();
  if (activa === ultimaActiva) return;
  ultimaActiva = activa;
  // Copia defensiva: un escucha puede desuscribirse durante la notificación.
  escuchas.slice().forEach((escucha) => {
    try {
      escucha(activa);
    } catch {
      /* un consumidor roto nunca debe frenar a los demás */
    }
  });
}

function idValido(pointerId: number | undefined): number {
  return Number.isFinite(pointerId) ? Number(pointerId) : 0;
}

function bloquearPuntero(pointerId: number | undefined): void {
  punterosActivos.add(idValido(pointerId));
  notificar();
}

function liberarPuntero(pointerId: number | undefined): void {
  punterosActivos.delete(idValido(pointerId));
  notificar();
}

function liberarTodo(): void {
  punterosActivos.clear();
  toqueActivo = false;
  notificar();
}

if (typeof window !== 'undefined') {
  // `passive: true`: el lock sólo OBSERVA; nunca llama a preventDefault.
  const CAPTURA: AddEventListenerOptions = { capture: true, passive: true };

  window.addEventListener(
    'pointerdown',
    (ev) => bloquearPuntero((ev as PointerEvent).pointerId),
    CAPTURA,
  );

  // Fallback de «dibujado / toque activo»: un pointermove con botón apretado
  // mantiene el lock aunque el pointerdown haya ocurrido fuera del lienzo.
  window.addEventListener(
    'pointermove',
    (ev) => {
      const e = ev as PointerEvent;
      if (e.buttons === 0) return;
      bloquearPuntero(e.pointerId);
    },
    CAPTURA,
  );

  window.addEventListener('pointerup', (ev) => liberarPuntero((ev as PointerEvent).pointerId), CAPTURA);
  window.addEventListener('pointercancel', (ev) => liberarPuntero((ev as PointerEvent).pointerId), CAPTURA);

  const alTocar = (ev: Event): void => {
    if (((ev as TouchEvent).touches?.length ?? 0) > 0) toqueActivo = true;
    notificar();
  };
  const alSoltarToque = (ev: Event): void => {
    const restantes = (ev as TouchEvent).touches?.length ?? 0;
    toqueActivo = restantes > 0;
    // En táctiles, si el navegador no emitió pointerup, el último touchend
    // libera igualmente los punteros para no dejar el autoguardado en pausa.
    if (restantes === 0) punterosActivos.clear();
    notificar();
  };
  window.addEventListener('touchstart', alTocar, CAPTURA);
  window.addEventListener('touchmove', alTocar, CAPTURA);
  window.addEventListener('touchend', alSoltarToque, CAPTURA);
  window.addEventListener('touchcancel', alSoltarToque, CAPTURA);

  // Red de seguridad: si el navegador pierde el pointerup (cambio de app, blur
  // de ventana), el lock se libera para no congelar el autoguardado.
  window.addEventListener('blur', liberarTodo);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) liberarTodo();
  });
}
