// =============================================================================
// GUARD DE RENDERIZADO DEL PLANO IZQUIERDO (anti-espejo del NIVEL RAÍZ)
// -----------------------------------------------------------------------------
// REGLA ESTRICTA (Ignacio): el operador NUNCA puede ver el MISMO mapa 2D dos
// veces, una en cada columna. En el nivel RAÍZ de un Estok de PLANTA ÚNICA no
// existe jerarquía superior: la «silueta general» de la izquierda y los
// «mini-mapas independientes» de la columna central resolvían el MISMO mapa
// (`mapaIzquierdaId === mapaCentroId`) y el departamento se dibujaba duplicado,
// con dos cuadrículas idénticas —y sus dos juegos de botones— lado a lado.
//
//   const mostrarMapaIzquierda = mapaIzquierdaId && mapaIzquierdaId !== mapaCentroId;
//
// Si `mostrarMapaIzquierda` es false, la columna izquierda NO dibuja NINGÚN
// canvas 2D: monta únicamente la TARJETA COMPACTA de la propiedad
// («Propiedad: Departamento • 5 habitaciones») y la columna central se queda con
// el ancho principal (`html.plano-izquierda-informativo`, estilos en
// styles/portales-recursivos.css §6-quater).
//
// Identidades comparadas (SIEMPRE por UUID real, nunca por nombre ni posición):
//   · IZQUIERDA → la división raíz (planta) que dibuja el plano de la izquierda.
//     En Modo Casa la izquierda dibuja el MACRO-PLANO del inmueble —no el mapa
//     de una planta concreta—, por eso viaja el centinela MAPA_MACRO_ESTOK:
//     así el guard NUNCA confunde el macro-plano con el mini-mapa de una planta.
//   · CENTRO   → la planta cuyo mini-mapa / editor dibuja la columna central.
//
// Módulo de DECISIÓN PURA + helpers de DOM acotados (marcador del host y la
// tarjeta): no hace fetch, no lee estado global y no conoce Tailwind.
// =============================================================================

import { escapeHtml } from '../../mapaJerarquico';

/**
 * Centinela del MACRO-PLANO del inmueble (Modo Casa). No es el mapa de una
 * planta: la izquierda dibuja la silueta con sus N plantas y la central los
 * mini-mapas de las habitaciones de cada planta, así que jamás coinciden.
 */
export const MAPA_MACRO_ESTOK = '@macro-plano-estok';

/** Marca del host del plano izquierdo: `1` = está mostrando la TARJETA, no el mapa. */
export const ATRIBUTO_PLANO_INFORMATIVO = 'data-plano-informativo';

/** Clase en `<html>` que ensancha la columna central (styles/portales-recursivos.css). */
export const CLASE_PLANO_INFORMATIVO = 'plano-izquierda-informativo';

/** Identidad de los DOS mapas 2D que conviven en pantalla. */
export interface MapasEnfrentados {
  /** Id del mapa/planta que dibujaría la columna IZQUIERDA (ancla). */
  mapaIzquierdaId: string | null;
  /** Id del mapa/planta que dibuja la columna CENTRAL (explorador). */
  mapaCentroId: string | null;
}

/** Id normalizado ('' → null) para comparar siempre por UUID real. */
function idDe(valor: string | null | undefined): string | null {
  const limpio = String(valor ?? '').trim();
  return limpio ? limpio : null;
}

/**
 * REGLA DE GUARD (única fuente): ¿la columna izquierda puede dibujar su plano?
 *
 *   · Sin id propio          → no hay plano que dibujar (tarjeta informativa).
 *   · Mismo id que el CENTRO → el mapa ya está en la columna central: prohibido
 *     repetirlo acá (es el caso del nivel raíz de Planta Única).
 */
export function mostrarMapaIzquierda({
  mapaIzquierdaId,
  mapaCentroId,
}: MapasEnfrentados): boolean {
  const izquierda = idDe(mapaIzquierdaId);
  if (!izquierda) return false;
  return izquierda !== idDe(mapaCentroId);
}

/** Datos del nivel raíz para resolver las dos identidades. */
export interface ContextoPlanos {
  /** Estok de PLANTA ÚNICA (una sola planta registrada). */
  plantaUnica: boolean;
  /** Id de la división raíz del departamento (null si todavía no existe). */
  idDepartamento: string | null;
  /** Id de la división (planta) fijada en la columna central, si hay alguna. */
  idPlantaFijada: string | null;
  /** Id de la única planta del Estok (null con 2+ plantas o sin estructura). */
  idPlantaUnica: string | null;
}

/**
 * Resuelve los DOS ids enfrentados del nivel raíz.
 *
 * Planta Única con su división raíz creada → la izquierda dibuja EL MISMO mapa
 * del departamento que la central (una sola planta, sin jerarquía superior).
 * Cualquier otro caso → la izquierda dibuja el macro-plano (centinela) y nunca
 * coincide con el mini-mapa de una planta concreta.
 */
export function mapasEnfrentadosDe(ctx: ContextoPlanos): MapasEnfrentados {
  return {
    mapaIzquierdaId:
      ctx.plantaUnica && idDe(ctx.idDepartamento) ? idDe(ctx.idDepartamento) : MAPA_MACRO_ESTOK,
    mapaCentroId: idDe(ctx.idPlantaFijada) ?? idDe(ctx.idPlantaUnica),
  };
}

// -----------------------------------------------------------------------------
// TARJETA COMPACTA DE LA PROPIEDAD (reemplaza al canvas 2D en la izquierda)
// -----------------------------------------------------------------------------

/** Datos mínimos del rótulo compacto de la propiedad. */
export interface ResumenPropiedad {
  nombre: string;
  habitaciones: number;
}

/** Rótulo del contador: «5 habitaciones» / «1 habitación» / estado vacío. */
function contadorHabitaciones(total: number): string {
  const n = Number.isFinite(total) && total > 0 ? Math.floor(total) : 0;
  if (!n) return 'sin habitaciones todavía';
  return n === 1 ? '1 habitación' : `${n} habitaciones`;
}

/**
 * HTML de la tarjeta informativa: «Propiedad: Departamento • 5 habitaciones».
 * Nunca dibuja cuadrícula, tarjetas arrastrables ni botones de un plano.
 */
export function tarjetaPropiedadHtml({ nombre, habitaciones }: ResumenPropiedad): string {
  const seguro = escapeHtml(nombre || 'Propiedad');
  const meta = escapeHtml(contadorHabitaciones(habitaciones));
  return `<div class="ancla-propiedad" data-ancla-propiedad>
      <p class="ancla-propiedad-tit">🏠 Propiedad: <strong>${seguro}</strong> <span class="ancla-propiedad-punto" aria-hidden="true">•</span> <span class="ancla-propiedad-meta">${meta}</span></p>
      <p class="ancla-propiedad-sub">El plano 2D se dibuja una sola vez, en la columna central.</p>
    </div>`;
}

/** Pinta la tarjeta compacta en el host del plano izquierdo. */
export function pintarTarjetaPropiedad(
  host: HTMLElement | null,
  resumen: ResumenPropiedad,
): void {
  if (!host) return;
  host.innerHTML = tarjetaPropiedadHtml(resumen);
}

// -----------------------------------------------------------------------------
// MARCADOR DEL HOST Y FÍSICA DE PANTALLA (la central toma el ancho principal)
// -----------------------------------------------------------------------------

/** ¿El host del plano izquierdo está mostrando la tarjeta informativa? */
export function planoEsInformativo(host: HTMLElement | null): boolean {
  return host?.getAttribute(ATRIBUTO_PLANO_INFORMATIVO) === '1';
}

/**
 * FÍSICA DE PANTALLA: con la izquierda informativa, la columna central toma el
 * ancho principal (la izquierda queda como barra de contexto). Se apaga sola en
 * cualquier nivel interno (`paneles.izquierdo !== 'planoPlanta'`), donde la
 * izquierda vuelve a dibujar el minimapa del padre en dos columnas simétricas.
 */
export function sincronizarLayoutPlano(informativo: boolean): void {
  document.documentElement.classList.toggle(CLASE_PLANO_INFORMATIVO, informativo);
}

/**
 * Declara en el HOST que está mostrando la tarjeta informativa (y no el mapa).
 * El atributo es PERSISTENTE (describe qué hay pintado en el host); la clase de
 * layout NO se toca acá: la recalcula la física de paneles en cada transición
 * (`sincronizarLayoutPlano`), porque sólo el nivel raíz puede ensanchar la
 * columna central y el render puede llegar con un nivel de portales abierto.
 */
export function marcarPlanoInformativo(host: HTMLElement | null, informativo: boolean): void {
  if (informativo) {
    host?.setAttribute(ATRIBUTO_PLANO_INFORMATIVO, '1');
  } else {
    host?.removeAttribute(ATRIBUTO_PLANO_INFORMATIVO);
  }
}

/**
 * CABECERA DEL CUADRANTE IZQUIERDO cuando NO dibuja plano: los textos del nivel
 * raíz describen una «silueta general» que acá ya no existe. Se reemplazan por
 * el rótulo de la PROPIEDAD para que la columna no anuncie un mapa inexistente.
 */
export function cabeceraIzquierdaInformativa(
  tituloIzq: string,
  descIzq: string,
  informativo: boolean,
): { tituloIzq: string; descIzq: string } {
  if (!informativo) return { tituloIzq, descIzq };
  return {
    tituloIzq: '🏠 Propiedad',
    descIzq:
      'Esta columna resume la propiedad; su plano 2D se dibuja una sola vez, en la columna central.',
  };
}
