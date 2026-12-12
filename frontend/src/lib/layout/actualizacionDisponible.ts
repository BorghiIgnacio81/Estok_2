// =============================================================================
// AVISO ÚNICO DE «NUEVA VERSIÓN DISPONIBLE» (SINGLETON)
// -----------------------------------------------------------------------------
// Un mismo redeploy dispara DOS detectores independientes dentro del layout:
//   · layout/serviceWorker.ts → el Service Worker nuevo queda en `waiting`;
//   · layout/redeploy.ts      → `/api/version/` cambia su `deploy_timestamp`.
// Antes cada detector creaba su propio cartel (azul + verde) y, además, el aviso
// del SW se recreaba en CADA `updatefound` / `statechange` / `registration.update()`
// (el guard por `id` dejaba de valer en cuanto el usuario tocaba «Ahora no»,
// porque el nodo se eliminaba del DOM y el siguiente chequeo lo volvía a crear).
// Resultado: 1 cartel azul del redeploy seguido de varios carteles verdes
// idénticos del Service Worker apilados sobre la interfaz.
//
// Este módulo es la ÚNICA fábrica del aviso. Garantiza:
//   1. un solo nodo en el DOM (`[data-estok-update-banner]`) como máximo;
//   2. estado compartido en `window`, así dos copias del bundle tampoco
//      duplican el cartel;
//   3. si el usuario elige «Ahora no», no se lo vuelve a interrumpir;
//   4. una sola recarga aunque la disparen el botón y `controllerchange`.
// =============================================================================

import { APP_BUILD_ID, etiquetaVersionBuild } from './buildInfo';

/** Clave del estado compartido (sobrevive a bundles duplicados). */
const CLAVE_ESTADO = '__estokActualizacionDisponible';

/** Selector estable del cartel: única fuente de verdad para el guard. */
const SELECTOR_BANNER = '[data-estok-update-banner]';

/** Id del nodo (documental/debug; el guard usa el selector de arriba). */
const ID_BANNER = 'estokUpdateBanner';

/** Milisegundos de espera al `controllerchange` antes de recargar igual. */
const MS_ESPERA_CONTROL_SW = 1500;

/** Datos del despliegue nuevo que anuncia el cartel. */
export interface DetalleActualizacion {
  /** Build del despliegue nuevo (`YYMMDD.HHMM-hash`). */
  build?: string;
  /** Versión funcional del despliegue nuevo (p. ej. `1.1.0`). */
  version?: string;
  /**
   * Acción a ejecutar antes de recargar. El módulo del Service Worker la usa
   * para pedir `SKIP_WAITING` y que el SW nuevo tome el control.
   */
  aplicar?: () => void;
}

/** Estado del aviso durante la vida de esta carga de página. */
interface EstadoAvisoActualizacion {
  /** Ya se mostró (o el usuario ya interactuó): no volver a crear el cartel. */
  notificado: boolean;
  /** El usuario eligió «Ahora no»: silencio hasta la próxima carga. */
  descartado: boolean;
  /** El usuario aceptó actualizar: habilita la recarga por `controllerchange`. */
  aceptada: boolean;
  /** Recarga ya disparada: evita recargas dobles. */
  recargando: boolean;
  /** Acción pendiente para aplicar la actualización (la última informada). */
  aplicar?: () => void;
}

/** Devuelve (creando si hace falta) el estado compartido del aviso. */
function estado(): EstadoAvisoActualizacion {
  const global = window as unknown as Record<string, EstadoAvisoActualizacion | undefined>;
  let actual = global[CLAVE_ESTADO];
  if (!actual) {
    actual = { notificado: false, descartado: false, aceptada: false, recargando: false };
    global[CLAVE_ESTADO] = actual;
  }
  return actual;
}

/** Identificador de recarga diferida (respaldo del `controllerchange`). */
let temporizadorRecarga: number | null = null;

/** Texto del detalle: «Versión 1.1.0 (Build 261204.1530-da8ef2f) — recargá…». */
function detalleHtml(detalle: DetalleActualizacion): string {
  const build = detalle.build || APP_BUILD_ID;
  return `${etiquetaVersionBuild(build, detalle.version)} — recargá para ver los cambios.`;
}

/** Refresca el subtítulo del cartel cuando llega un build/versión mejor. */
function pintarDetalle(banner: HTMLElement, detalle: DetalleActualizacion): void {
  const nodo = banner.querySelector<HTMLElement>('[data-estok-update-detalle]');
  if (nodo) nodo.textContent = detalleHtml(detalle);
}

/** Animación de salida + retiro del nodo. */
function quitarBanner(banner: HTMLElement): void {
  banner.classList.add('translate-y-full');
  window.setTimeout(() => banner.remove(), 500);
}

/**
 * Recarga la página UNA sola vez. La usan el botón «Actualizar ahora» y el
 * listener de `controllerchange`; el flag vive en `window` para que dos copias
 * del bundle no recarguen dos veces.
 */
export function recargarPagina(): void {
  const est = estado();
  if (est.recargando) return;
  est.recargando = true;
  if (temporizadorRecarga !== null) {
    window.clearTimeout(temporizadorRecarga);
    temporizadorRecarga = null;
  }
  window.location.reload();
}

/** ¿El usuario ya aceptó aplicar la actualización en esta página? */
export function actualizacionAceptada(): boolean {
  return estado().aceptada;
}

/** Aplica la actualización pendiente (si la hay) y recarga la página. */
function aplicarYRecargar(): void {
  const est = estado();
  if (est.recargando) return;
  est.aceptada = true;

  if (!est.aplicar) {
    // Sin Service Worker pendiente (p. ej. sólo cambió /api/version/).
    recargarPagina();
    return;
  }

  try {
    est.aplicar();
  } catch {
    // Si el SW ya no está disponible, la recarga de abajo igual actualiza.
  }

  // `controllerchange` debería recargar antes; este timeout es el respaldo
  // para navegadores que no emiten el evento al activar el nuevo SW.
  temporizadorRecarga = window.setTimeout(recargarPagina, MS_ESPERA_CONTROL_SW);
}

/**
 * Muestra el ÚNICO cartel de «nueva versión disponible».
 *
 * Devuelve `true` sólo cuando lo crea. Si ya hay uno visible se limita a
 * refrescar el detalle y la acción (así el aviso del redeploy y el del Service
 * Worker convergen en el mismo cartel en vez de apilarse).
 */
export function mostrarBannerActualizacion(detalle: DetalleActualizacion = {}): boolean {
  const est = estado();

  // La acción del SW es la más completa (además de recargar, activa el SW):
  // sólo se reemplaza cuando llega una nueva, nunca se borra con `undefined`.
  if (detalle.aplicar) est.aplicar = detalle.aplicar;

  // El usuario pidió que no se lo interrumpa más en esta página.
  if (est.descartado) return false;

  const existente = document.querySelector<HTMLElement>(SELECTOR_BANNER);
  if (existente) {
    pintarDetalle(existente, detalle);
    return false;
  }

  // Ya se mostró antes (lo retiró el usuario o el DOM): no se recrea.
  if (est.notificado || !document.body) return false;

  const banner = document.createElement('div');
  banner.id = ID_BANNER;
  banner.setAttribute('data-estok-update-banner', '');
  banner.setAttribute('role', 'status');
  banner.setAttribute('aria-live', 'polite');
  banner.className =
    'fixed bottom-0 left-0 right-0 z-[9999] bg-green-600 text-white px-4 py-3 shadow-2xl transform translate-y-full transition-transform duration-500 ease-out';
  banner.innerHTML = `
    <div class="max-w-7xl mx-auto flex items-center justify-between gap-4">
      <div class="flex items-center gap-3">
        <svg class="w-6 h-6 flex-shrink-0 animate-pulse" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
        </svg>
        <div>
          <p class="text-sm font-semibold">🆕 Nueva versión disponible</p>
          <p data-estok-update-detalle class="text-xs text-green-200">${detalleHtml(detalle)}</p>
        </div>
      </div>
      <div class="flex items-center gap-2 flex-shrink-0">
        <button type="button" data-estok-update-despues class="text-xs text-green-200 hover:text-white px-3 py-1.5 rounded-lg transition-base">
          Ahora no
        </button>
        <button type="button" data-estok-update-ahora class="text-xs font-semibold bg-white text-green-700 px-4 py-1.5 rounded-lg hover:bg-green-50 transition-base shadow-sm">
          🔄 Actualizar ahora
        </button>
      </div>
    </div>
  `;

  document.body.appendChild(banner);
  est.notificado = true;

  // Animar entrada (el nodo nace fuera de pantalla).
  requestAnimationFrame(() => banner.classList.remove('translate-y-full'));

  banner
    .querySelector<HTMLButtonElement>('[data-estok-update-ahora]')
    ?.addEventListener('click', aplicarYRecargar);

  banner
    .querySelector<HTMLButtonElement>('[data-estok-update-despues]')
    ?.addEventListener('click', () => {
      est.descartado = true;
      quitarBanner(banner);
    });

  return true;
}
