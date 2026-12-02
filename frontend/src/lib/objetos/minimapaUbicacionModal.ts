// =============================================================================
// MODAL «MINIMAPA 2D DE UBICACIÓN» · capa de pantalla de /objetos (modo tabla)
// -----------------------------------------------------------------------------
// Abre el popover/modal flotante con el plano 2D de la habitación/mueble donde
// vive un objeto cuando el operador toca la celda «Ubicación» de la tabla
// compacta (el HTML lo emite lib/objetos/tablaObjetosRender.ts con los
// `data-minimapa-ubicacion`).
//
// CONTRATO:
//   · Delegación GLOBAL de clic (una sola vez por documento): sobrevive a los
//     re-render del listado (filtros, cambio de modo, latido de inventario).
//   · El contenido lo arma la capa PURA lib/objetos/minimapaUbicacionVista.ts:
//     acá no se dibuja ningún plano ni se duplica geometría.
//   · El contexto geográfico (ubicaciones + contenedores + grilla del Estok)
//     se pide a la fuente ÚNICA (rutaCajaMinimapas.cargarContextoRutaCaja,
//     idempotente). Sin contexto el modal muestra su aviso, nunca un plano falso.
//   · MÓVIL: hoja inferior a pantalla completa, objetivos táctiles de 44px,
//     cierre por toque en el fondo / botón / tecla Escape y bloqueo del scroll
//     del documento mientras está abierto.
// Auth: no hace fetch propio ni define headers (regla del proyecto).
// =============================================================================

import {
  construirVistaMinimapaUbicacion,
  panelMinimapaUbicacionHtml,
} from './minimapaUbicacionVista';
import type { DatosMinimapaUbicacion } from './minimapaUbicacionVista';
import { cargarContextoRutaCaja } from '../rutaCajaMinimapas';

/** id del overlay (único en el documento). */
const ID_MODAL = 'modalMinimapaUbicacion';
/** Atributo que marca la celda/botón disparador en la tabla. */
const ATRIBUTO_DISPARADOR = 'data-minimapa-ubicacion';

/** La delegación de clics se instala una sola vez por página. */
let inicializado = false;
/** Elemento que tenía el foco antes de abrir (se restaura al cerrar). */
let focoPrevio: HTMLElement | null = null;
/** Scroll del documento previo al bloqueo (se restaura al cerrar). */
let overflowPrevio = '';

/** Lee el payload de la celda «Ubicación» desde los `data-*` del disparador. */
function datosDeDisparador(disparador: HTMLElement): DatosMinimapaUbicacion {
  const dato = (nombre: string): string => (disparador.getAttribute(nombre) || '').trim();
  return {
    objetoId: dato('data-objeto-id') || null,
    objetoNombre: dato('data-objeto-nombre') || null,
    ubicacionId: dato('data-ubicacion-id') || null,
    contenedorId: dato('data-contenedor-id') || null,
    gridFila: dato('data-grid-fila') ? Number(dato('data-grid-fila')) : null,
    gridColumna: dato('data-grid-columna') ? Number(dato('data-grid-columna')) : null,
    ubicacionTexto: dato('data-ubicacion-texto') || null,
  };
}

/** Bloquea el scroll del documento (evita el «fondo movedizo» en móvil). */
function bloquearScroll(): void {
  if (typeof document === 'undefined') return;
  overflowPrevio = document.body.style.overflow;
  document.body.style.overflow = 'hidden';
}

/** Restaura el scroll tal como estaba antes de abrir el modal. */
function restaurarScroll(): void {
  if (typeof document === 'undefined') return;
  document.body.style.overflow = overflowPrevio;
  overflowPrevio = '';
}

/** Escape cierra el modal (accesibilidad de teclado). */
function alPresionarEscape(evento: KeyboardEvent): void {
  if (evento.key === 'Escape') {
    evento.preventDefault();
    cerrarModalMinimapaUbicacion();
  }
}

/** Cierra el modal y devuelve el foco (y el scroll) al estado anterior. */
export function cerrarModalMinimapaUbicacion(): void {
  const overlay = document.getElementById(ID_MODAL);
  if (!overlay) return;
  overlay.remove();
  document.removeEventListener('keydown', alPresionarEscape);
  restaurarScroll();
  focoPrevio?.focus?.();
  focoPrevio = null;
}

/** Enlaza los cierres del overlay: fondo, botones ✕ / Cerrar. */
function enlazarCierres(overlay: HTMLElement): void {
  overlay.addEventListener('click', (evento) => {
    const objetivo = evento.target as HTMLElement | null;
    if (!objetivo) return;
    // Toque/click sobre el fondo (fuera del panel) o sobre cualquier control ✕.
    if (objetivo === overlay || objetivo.closest('[data-mm-cerrar]')) {
      evento.preventDefault();
      cerrarModalMinimapaUbicacion();
    }
  });
}

/**
 * Abre el modal con los datos de la fila. Espera el contexto geográfico (ya
 * cargado en el arranque del listado, así que normalmente resuelve al instante)
 * y monta el panel resuelto por la capa pura.
 */
export async function abrirModalMinimapaUbicacion(
  datos: DatosMinimapaUbicacion,
): Promise<void> {
  if (typeof document === 'undefined') return;
  cerrarModalMinimapaUbicacion();
  try {
    await cargarContextoRutaCaja();
  } catch {
    // Sin contexto se abre igual: la vista cae al texto de la API y avisa que
    // no hay plano dibujable (mejor eso que un modal que no responde).
  }

  focoPrevio = document.activeElement instanceof HTMLElement ? document.activeElement : null;

  const overlay = document.createElement('div');
  overlay.id = ID_MODAL;
  overlay.className = 'modal-minimapa-ubicacion';
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-modal', 'true');
  overlay.setAttribute('aria-labelledby', 'modalMinimapaUbicacionTitulo');
  // Identidad del elemento abierto (trazabilidad de la fila de origen).
  if (datos.objetoId) overlay.setAttribute('data-objeto-id', String(datos.objetoId));
  overlay.innerHTML =
    '<div class="modal-minimapa-ubicacion__fondo" aria-hidden="true"></div>'
    + panelMinimapaUbicacionHtml(construirVistaMinimapaUbicacion(datos));

  document.body.appendChild(overlay);
  bloquearScroll();
  enlazarCierres(overlay);
  document.addEventListener('keydown', alPresionarEscape);

  // Foco inicial en el botón de cierre: en móvil el panel queda operable por
  // teclado/lector de pantalla y el scroll de fondo ya está bloqueado.
  overlay.querySelector<HTMLElement>('[data-mm-cerrar]')?.focus();
}

/**
 * Instala (una sola vez) la delegación de clics de la celda «Ubicación».
 * Idempotente: se llama en el arranque del listado de /objetos.
 */
export function initMinimapaUbicacion(): void {
  if (inicializado || typeof document === 'undefined') return;
  inicializado = true;

  document.addEventListener('click', (evento) => {
    const objetivo = evento.target as HTMLElement | null;
    if (!objetivo || typeof objetivo.closest !== 'function') return;
    const disparador = objetivo.closest<HTMLElement>('[' + ATRIBUTO_DISPARADOR + ']');
    if (!disparador) return;
    // El botón vive dentro de la tabla: se cancela la propagación para que el
    // clic no dispare otras delegaciones de la fila (eliminar, orden, etc.).
    evento.preventDefault();
    evento.stopPropagation();
    void abrirModalMinimapaUbicacion(datosDeDisparador(disparador));
  });
}
