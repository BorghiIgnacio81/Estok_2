// =============================================================================
// INDICADOR DE GUARDADO FLOTANTE (cero layout shift)
// -----------------------------------------------------------------------------
// Única capa de estado «Guardando… / Guardado ✓» del módulo de Almacenamiento.
//
// CONTRATO ESTRICTO (mismo criterio que lib/toastFijo.ts):
//   · `position: fixed` abajo a la derecha (`bottom-4 right-4`) con `z-index: 60`;
//   · `pointer-events: none` y `contain: layout style`: NO captura clics y sus
//     cambios internos jamás invalidan el layout de la página;
//   · el nodo vive en <body>, FUERA de cualquier flex/grid: mostrarlo, cambiarlo
//     o quitarlo no modifica el alto del contenedor principal ni mueve el scroll
//     (el mapa 2D queda montado e intacto mientras la petición viaja);
//   · sin foco, sin `tabindex`, sin `scrollIntoView`: nunca roba el foco del
//     campo que se acaba de editar ni desplaza el viewport.
//
// `guardarSilencioso()` envuelve una promesa de guardado: pinta «Guardando…»,
// espera la respuesta en segundo plano y confirma con «Guardado ✓» (o avisa el
// fallo) SIN tocar ningún estado de carga global.
// =============================================================================

/** Estado visible del indicador. */
export type EstadoGuardado = 'guardando' | 'guardado' | 'error';

/** id del contenedor fijo (uno solo por documento). */
const ID_CONTENEDOR = 'estokGuardadoFlotante';

/** Tiempo que el «Guardado ✓» queda visible antes del fundido (ms). */
const MS_EXITO = 1500;

/** Duración del fundido de salida (ms). */
const MS_FUNDIDO = 260;

/** Guardados simultáneos en vuelo: el indicador se apaga con el ÚLTIMO. */
let pendientes = 0;

/** Reloj del ocultado diferido del estado final. */
let temporizador: number | null = null;

/** Píldora vigente (se reutiliza mientras siga conectada al documento). */
let pildora: HTMLElement | null = null;

/** Devuelve (o crea) el contenedor fijo. Vive en <body>, fuera del flujo. */
function contenedor(): HTMLElement {
  let cont = document.getElementById(ID_CONTENEDOR);
  if (!cont) {
    cont = document.createElement('div');
    cont.id = ID_CONTENEDOR;
    cont.setAttribute('aria-live', 'polite');
    document.body.appendChild(cont);
  }
  cont.style.position = 'fixed';
  cont.style.zIndex = '60';
  cont.style.right = '16px';
  cont.style.bottom = 'calc(16px + env(safe-area-inset-bottom, 0px))';
  cont.style.display = 'flex';
  cont.style.justifyContent = 'flex-end';
  cont.style.margin = '0';
  cont.style.padding = '0';
  cont.style.pointerEvents = 'none';
  cont.style.maxWidth = 'min(320px, calc(100vw - 32px))';
  // Aísla el subárbol: sus cambios internos no invalidan el layout externo.
  cont.style.contain = 'layout style';
  return cont;
}

/** Crea (o reutiliza) la píldora de estado. */
function pildoras(): HTMLElement {
  if (pildora && pildora.isConnected) return pildora;
  const el = document.createElement('div');
  el.style.display = 'inline-flex';
  el.style.alignItems = 'center';
  el.style.gap = '6px';
  el.style.padding = '8px 14px';
  el.style.borderRadius = '999px';
  el.style.fontSize = '13px';
  el.style.fontWeight = '600';
  el.style.lineHeight = '1';
  el.style.color = '#ffffff';
  el.style.boxShadow = '0 8px 20px rgba(15, 23, 42, 0.24)';
  el.style.pointerEvents = 'none';
  el.style.whiteSpace = 'nowrap';
  el.style.transition = `opacity ${MS_FUNDIDO}ms ease, transform ${MS_FUNDIDO}ms ease`;
  contenedor().appendChild(el);
  pildora = el;
  return el;
}

/** Cancela el ocultado programado (un guardado nuevo reabre el indicador). */
function cancelarOcultado(): void {
  if (temporizador !== null) {
    window.clearTimeout(temporizador);
    temporizador = null;
  }
}

/**
 * Pinta el estado del guardado en la capa flotante.
 * `duracionMs` = 0 deja el mensaje visible hasta el próximo cambio.
 */
export function mostrarEstadoGuardado(
  estado: EstadoGuardado,
  mensaje?: string,
  duracionMs: number = MS_EXITO,
): void {
  if (typeof document === 'undefined') return;
  cancelarOcultado();
  const el = pildoras();
  const textos: Record<EstadoGuardado, string> = {
    guardando: '⏳ Guardando…',
    guardado: '✔ Guardado',
    error: '⚠ No se pudo guardar',
  };
  const colores: Record<EstadoGuardado, string> = {
    guardando: 'rgba(17, 24, 39, 0.92)',
    guardado: 'rgba(22, 101, 52, 0.95)',
    error: 'rgba(153, 27, 27, 0.95)',
  };
  el.textContent = mensaje ?? textos[estado];
  el.style.background = colores[estado];
  el.style.opacity = '1';
  el.style.transform = 'translateY(0)';
  if (estado === 'guardando' || duracionMs <= 0) return;
  temporizador = window.setTimeout(() => {
    temporizador = null;
    el.style.opacity = '0';
    el.style.transform = 'translateY(4px)';
  }, duracionMs);
}

/**
 * Ejecuta un guardado EN SEGUNDO PLANO mostrando «Guardando… → Guardado ✓».
 *
 * Devuelve el MISMO valor de la tarea y propaga su error (los consumidores ya
 * tienen su propio manejo de fallos): lo único que agrega es la señal visual
 * flotante, sin estados de carga globales ni repintados del lienzo.
 *
 * `esExito` cubre a los adaptadores que reportan el fallo devolviendo `false`
 * en vez de lanzar: en ese caso la capa muestra «No se pudo guardar».
 */
export async function guardarSilencioso<T>(
  tarea: () => Promise<T>,
  mensajeExito = 'Guardado',
  esExito: (resultado: T) => boolean = () => true,
): Promise<T> {
  pendientes += 1;
  mostrarEstadoGuardado('guardando', undefined, 0);
  try {
    const resultado = await tarea();
    pendientes = Math.max(0, pendientes - 1);
    if (pendientes === 0) {
      if (esExito(resultado)) mostrarEstadoGuardado('guardado', `✔ ${mensajeExito}`);
      else mostrarEstadoGuardado('error');
    }
    return resultado;
  } catch (error) {
    pendientes = Math.max(0, pendientes - 1);
    if (pendientes === 0) mostrarEstadoGuardado('error');
    throw error;
  }
}
