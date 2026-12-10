// =============================================================================
// «EN TRÁNSITO» DENTRO DE LA CANASTA · OVERLAY LOCAL (UI OPTIMISTA)
// -----------------------------------------------------------------------------
// El carrito «📦 En tránsito» (lib/transitoMudanza.ts) retiene bultos mientras el
// operador navega entre habitaciones, muebles y estantes. Por diseño ese módulo
// NO muta la base: la reubicación se persiste recién cuando el chip se suelta en
// un receptor real.
//
// CONSECUENCIA QUE ESTE MÓDULO CORRIGE: un bulto retenido conserva en PostgreSQL
// su `parent_contenedor` / `contenedor` anterior, así que el filtro de «cajas
// sueltas» (checkbox «Mostrar todas las cajas» DESMARCADO) lo ocultaba y el
// operador no lo encontraba hasta recargar la página.
//
// OVERLAY: todo bulto retenido en el carrito se presenta como RAÍZ SUELTA
// (`parent_contenedor = null`) en la habitación VIRTUAL «En Tránsito». Con eso:
//
//   1. FILTRO · entra en la columna «📦 Cajas y Muebles» con el alcance
//      DESMARCADO, porque la condición vigente pasa a ser exactamente
//      `parent_contenedor === null` (incluye «En tránsito» y recién
//      desvinculadas). La purga de arquitectura modelada sigue aplicándose, pero
//      el limbo la rescata (`esCajaSueltaDeBandeja`).
//   2. RÓTULO · el chip muestra «· En tránsito» (mismo predicado
//      `esCajaEnLimbo` / `esObjetoEnLimbo` que usa el resto de la app).
//   3. REACTIVIDAD INMEDIATA · el overlay se recalcula en CADA `render()` y el
//      repintado lo dispara el latido del carrito (`escucharTransito`), así el
//      cambio de alcance refleja la caja suelta al instante, sin F5.
//
// QUÉ NO HACE
//   · No muta la base ni reemplaza al servidor: PostgreSQL sigue siendo la
//     autoridad del inventario.
//   · No escribe sobre el padrón: `aplicarTransitoLocal` devuelve una COPIA con
//     el overlay aplicado, de modo que al sacar el bulto del carrito (o después
//     de soltarlo en un receptor) la pieza recupera su jerarquía REAL.
//   · No inventa registros: sólo superpone el estado del carrito sobre los
//     bultos que el padrón ya trajo (`?bandeja=todos`).
// =============================================================================

// Estado GLOBAL y PERSISTENTE del carrito (localStorage por Estok activo).
import { listarTransito } from './transitoMudanza';
// Nombre canónico del limbo de mudanza: fuente ÚNICA del concepto en el cliente.
import { NOMBRES_LIMBO } from './taxonomiaContenedor';
import type {
  ContenedorBandeja,
  DatosBandeja,
  ObjetoBandeja,
} from './bandejaSinUbicarDatos';

/** Rótulo de la habitación virtual donde esperan los bultos apartados. */
export const NOMBRE_TRANSITO_LOCAL: string = NOMBRES_LIMBO[0];

/** Bultos retenidos en el carrito, separados por la naturaleza del recurso. */
export interface IdsEnTransitoLocal {
  /** ids de `Contenedor` (cajas / muebles móviles) retenidos. */
  cajas: Set<string>;
  /** ids de `Objeto` retenidos. */
  objetos: Set<string>;
}

/**
 * Lee el carrito vigente y devuelve sus ids por naturaleza.
 *
 * `tipoEntidad` es el discriminante explícito del contrato de arrastre
 * (`lib/arrastreEntidad.ts`): 'caja' → `Contenedor`, 'objeto' → `Objeto`.
 */
export function idsEnTransitoLocal(): IdsEnTransitoLocal {
  const cajas = new Set<string>();
  const objetos = new Set<string>();
  for (const item of listarTransito()) {
    if (item.tipoEntidad === 'caja') cajas.add(item.id);
    else objetos.add(item.id);
  }
  return { cajas, objetos };
}

/**
 * CAJA / MUEBLE retenido: RAÍZ SUELTA en el limbo virtual.
 *
 * `parent_contenedor = null` es lo que la vuelve a listar entre las cajas
 * sueltas; `ubicacion_nombre` = limbo la rescata de la purga de arquitectura
 * modelada (una caja desvinculada puede conservar `ui_*` residual del lienzo).
 */
function cajaEnTransito(caja: ContenedorBandeja): ContenedorBandeja {
  return {
    ...caja,
    parent_contenedor: null,
    ubicacion_nombre: NOMBRE_TRANSITO_LOCAL,
  };
}

/** OBJETO retenido: fuera de toda caja/mueble y sin espacio físico fijo. */
function objetoEnTransito(objeto: ObjetoBandeja): ObjetoBandeja {
  return {
    ...objeto,
    contenedor: null,
    ubicacion_nombre: NOMBRE_TRANSITO_LOCAL,
  };
}

/**
 * Aplica el estado del carrito «📦 En tránsito» sobre el padrón ya cargado.
 *
 * Devuelve COPIAS: el padrón original (`contenedores` / `objetos` del módulo de
 * estado de la canasta) nunca se muta, así sacar un bulto del carrito restituye
 * su jerarquía real sin volver a consultar la API.
 */
export function aplicarTransitoLocal(datos: DatosBandeja): DatosBandeja {
  const { cajas, objetos } = idsEnTransitoLocal();
  // Camino rápido: sin bultos retenidos el overlay es una operación nula.
  if (!cajas.size && !objetos.size) return datos;
  return {
    contenedores: datos.contenedores.map((caja) =>
      cajas.has(caja.id) ? cajaEnTransito(caja) : caja,
    ),
    objetos: datos.objetos.map((objeto) =>
      objetos.has(objeto.id) ? objetoEnTransito(objeto) : objeto,
    ),
  };
}
