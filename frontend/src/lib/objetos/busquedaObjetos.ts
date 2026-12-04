// =============================================================================
// ESTADO DEL BUSCADOR DEL LISTADO DE OBJETOS (/objetos)
// -----------------------------------------------------------------------------
// Capa equivalente al «hook» de búsqueda del listado jerárquico: concentra en
// UN único módulo las tres reglas que sostienen la estabilidad del filtro.
//
//   1. TÉRMINO VIGENTE · `leerTerminoBusqueda` normaliza el texto del input y
//      `busquedaObjetosActiva` aplica el MISMO umbral que la URL de la API
//      (`search` sólo viaja con 2+ caracteres): lo que se consulta y lo que se
//      pinta no pueden desincronizarse.
//   2. DEBOUNCE · `crearDebounceBusqueda` reprograma UNA sola petición por
//      ráfaga de teclas y permite cancelarla (`cancelar`) al blanquear filtros,
//      para que no quede un disparo huérfano re-consultando el árbol.
//   3. GUARDIA ANTI-RACE · `crearGuardiaPeticiones` numera las consultas: la
//      resolución de una petición VIEJA (por ejemplo la carga inicial del árbol,
//      disparada antes de escribir en el buscador) ya NO puede sobrescribir los
//      resultados filtrados que se acaban de pintar. Sólo la última escribe.
//
// También recuerda el último término ya «centralizado» en pantalla: el listado
// lleva la sección con coincidencias al primer plano UNA vez por búsqueda nueva
// y los re-render de fondo (latido de inventario, cambio de modo de vista)
// conservan la posición del scroll en vez de devolver al operador al principio.
// =============================================================================

// Contrato de las opciones de volcado del listado (import de TIPO: se borra al
// compilar, no crea ciclo en runtime con la capa de vista).
import type { OpcionesRenderInventario } from '../listadoJerarquicoVista';

/** Caracteres mínimos para que el buscador consulte la API (parámetro `search`). */
const MINIMO_CARACTERES_BUSQUEDA = 2;

/** Retardo del debounce del input de búsqueda (ms). */
const RETARDO_BUSQUEDA_MS = 300;

/** Término vigente del buscador, normalizado con trim ('' si no hay input). */
export function leerTerminoBusqueda(input: HTMLInputElement | null): string {
  const texto = input && typeof input.value === 'string' ? input.value : '';
  return texto.trim();
}

/** ¿El término alcanza para filtrar el listado? (mismo umbral que la API). */
export function busquedaObjetosActiva(termino: string): boolean {
  return termino.length >= MINIMO_CARACTERES_BUSQUEDA;
}

// ---------------------------------------------------------------------------
// Guardia anti-race de las consultas al árbol de inventario
// ---------------------------------------------------------------------------

/** Numeración de consultas asíncronas: sólo la ÚLTIMA puede escribir la vista. */
export interface GuardiaPeticiones {
  /** Abre una consulta nueva y devuelve su token. */
  iniciar(): number;
  /** True si el token pertenece a la consulta vigente (no fue superada). */
  vigente(token: number): boolean;
}

/**
 * Crea la guardia anti-race del listado.
 *
 * Cada llamada a `iniciar()` invalida las anteriores: cuando una respuesta
 * lenta (carga inicial del árbol, latido de inventario, recarga por filtro)
 * llega tarde, `vigente(token)` devuelve false y el controlador descarta el
 * payload en lugar de pisar los resultados filtrados ya visibles.
 */
export function crearGuardiaPeticiones(): GuardiaPeticiones {
  let ultima = 0;
  return {
    iniciar: () => {
      ultima += 1;
      return ultima;
    },
    vigente: (token) => token === ultima,
  };
}

// ---------------------------------------------------------------------------
// Debounce del input de búsqueda
// ---------------------------------------------------------------------------

/** Temporizador reprogramable con cancelación explícita. */
export interface DebounceBusqueda {
  /** (Re)programa el disparo: cada tecla reinicia el reloj. */
  programar(): void;
  /** Cancela un disparo pendiente (p. ej. al blanquear los filtros). */
  cancelar(): void;
}

/** Crea el debounce del buscador (una sola consulta por ráfaga de teclas). */
export function crearDebounceBusqueda(
  alDisparar: () => void,
  ms: number = RETARDO_BUSQUEDA_MS,
): DebounceBusqueda {
  let timeout: number | null = null;
  const cancelar = (): void => {
    if (timeout !== null) window.clearTimeout(timeout);
    timeout = null;
  };
  return {
    programar: () => {
      cancelar();
      timeout = window.setTimeout(() => {
        timeout = null;
        alDisparar();
      }, ms);
    },
    cancelar,
  };
}

// ---------------------------------------------------------------------------
// Memoria del término ya centralizado (anti-salto de scroll)
// ---------------------------------------------------------------------------

let terminoCentralizado = '';

/**
 * ¿Hay que llevar la sección con coincidencias al primer plano?
 *
 * Sólo cuando la búsqueda está activa y el término CAMBIÓ respecto del último
 * ya centralizado: los re-render del mismo término no mueven el scroll.
 */
export function debeCentralizarBusqueda(termino: string): boolean {
  return busquedaObjetosActiva(termino) && termino !== terminoCentralizado;
}

/** Registra el término cuyo resultado ya quedó en primer plano. */
export function marcarBusquedaCentralizada(termino: string): void {
  terminoCentralizado = termino;
}

/** Olvida el término centralizado (al vaciar la casilla de búsqueda). */
export function reiniciarBusquedaCentralizada(): void {
  terminoCentralizado = '';
}

// ---------------------------------------------------------------------------
// Puente buscador → opciones de volcado del listado
// ---------------------------------------------------------------------------

/**
 * Completa las opciones de `renderInventario` con el estado del buscador:
 *
 *   · `busquedaActiva`      → las secciones con coincidencias se despliegan y
 *     se mantienen abiertas mientras haya término (no se colapsan en los
 *     re-render de fondo).
 *   · `centralizarBusqueda` → el PRIMER render de cada término nuevo lleva la
 *     sección con coincidencias al primer plano («📦 Cajas e Inventario
 *     Interno» primero).
 *   · `preservarScroll`     → los re-render del MISMO término conservan la
 *     posición del scroll (latido de inventario, cambio de modo) en lugar de
 *     devolver al operador al principio del listado.
 *
 * `puedeCentralizar` llega en false en los re-pintados de fondo (filtro de
 * ubicación, estado de cajas, modo de vista): esos NUNCA mueven el scroll.
 */
export function opcionesRenderBusqueda(
  base: OpcionesRenderInventario,
  termino: string,
  puedeCentralizar: boolean,
): OpcionesRenderInventario {
  const busquedaActiva = busquedaObjetosActiva(termino);
  if (!busquedaActiva) reiniciarBusquedaCentralizada();
  const centralizar = busquedaActiva && puedeCentralizar && debeCentralizarBusqueda(termino);
  if (centralizar) marcarBusquedaCentralizada(termino);
  return {
    ...base,
    busquedaActiva,
    centralizarBusqueda: centralizar,
    preservarScroll: busquedaActiva && !centralizar,
  };
}
