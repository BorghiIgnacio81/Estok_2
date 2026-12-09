// =============================================================================
// CLASIFICACIÓN Y PORTADA DE LOS NODOS DE CONTENEDOR (/objetos)
// -----------------------------------------------------------------------------
// Extraído de listadoObjetosRender.ts (disciplina de modularidad: ningún archivo
// de UI supera las 400 líneas). Concentra las decisiones PURAS sobre un nodo de
// contenedor que la tarjeta comparte con las secciones del listado:
//
//   · `esCajaMovilEnBloqueCajas` → SECCIÓN 1 · SOLO `tipo='CAJA'` y
//     `es_inmueble=false` (el Armario Empotrado / Setup PC quedan fuera).
//   · `esMuebleMovil`            → SECCIÓN 3 · SOLO `tipo='MUEBLE'` mudable.
//   · `imagenContenedor`         → foto física del operador o ícono canónico.
//
// Es defensa en profundidad sobre el filtro ORM del backend: la API ya aplica
// la taxonomía estricta, y estas reglas re-verifican en el cliente.
// =============================================================================

import { esInmueble, esc, numerico } from '../listadoObjetosPiezas';
import type { NodoContenedor } from '../listadoObjetosPiezas';
// Limbo de mudanza (Lote 28): única fuente del concepto en el cliente.
import { esCajaEnLimbo } from '../taxonomiaContenedor';
// Iconografía de interfaz: rutas canónicas (WebP optimizados) en UN solo módulo.
import { ASSET_CAJA, ASSET_MUEBLE } from '../assetsUi';

// ---------------------------------------------------------------------------
// Constantes visuales
// ---------------------------------------------------------------------------

const IMG_ARMARIO = ASSET_MUEBLE;
const IMG_CAJA = ASSET_CAJA;

// ---------------------------------------------------------------------------
// Helpers puros
// ---------------------------------------------------------------------------

export function tieneSubContenedores(nodo: NodoContenedor): boolean {
  // La API aplica la TAXONOMÍA ESTRICTA de la pestaña de Objetos y YA NO anida
  // sub-contenedores (estanterías) en `contenido`. El conteo real de
  // sub-divisiones internas del mueble viaja como metadato en
  // `subcontenedores_count`, para conservar el icono/etiqueta correctos.
  if ((nodo.contenido || []).some((x) => x && x.tipo === 'contenedor')) return true;
  return numerico(nodo.subcontenedores_count) > 0;
}

export function imagenContenedor(nodo: NodoContenedor): string {
  // La foto física subida por el operador (modal «Editar») tiene prioridad.
  if (nodo.foto) return esc(nodo.foto);
  return esInmueble(nodo) || tieneSubContenedores(nodo) ? IMG_ARMARIO : IMG_CAJA;
}

/**
 * DECLARACIÓN EXPLÍCITA DE MOVILIDAD (Lotes 22/25): SOLO `declarado_movible
 * === true` habilita la pieza. Cualquier otro valor (`false`/null/undefined)
 * marca la pieza como ARQUITECTURA del espacio (ej. «Ropero Empotrado», «PC
 * Setup», «Escritorio Pintura») y la expulsa DE RAÍZ de la pantalla de
 * objetos, aunque su tipo sea CAJA o MUEBLE_MOVIL. Espejo del filtro ORM del
 * backend (inventario/services/arbol_inventario_datos.py).
 */
export function declaradoNoMovible(nodo: NodoContenedor): boolean {
  return nodo.declarado_movible !== true;
}

/**
 * SECCIÓN 1 · Caja móvil menor admisible en la cima del inventario.
 * Regla de descarte ABSOLUTA: SOLO `tipo_contenedor === 'CAJA'` con
 * `es_inmueble = false` y SIN sub-divisiones propias (una caja con hijos es una
 * ESTRUCTURA y vive en la SECCIÓN 3, no acá).
 *
 * MOVILIDAD: la sección lista TODAS las cajas del Estok
 * (`arbol_inventario_datos.cajas_del_estok`), que ya descarta en el ORM la
 * ARQUITECTURA del espacio (raíz no declarada movible). Por eso una caja
 * ANIDADA (dentro de un espacio, un mueble o un estante) se muestra SIEMPRE,
 * esté o no declarada movible: es el stock interno del Estok (ej. «Caja 01» …
 * «Caja 05» guardadas dentro de un estante) y antes desaparecía de la sección
 * porque el flag de la pieza viajaba en `false`. La re-verificación en el
 * cliente queda reservada para las cajas RAÍZ, donde el flag sí decide si la
 * pieza es mobiliario del cuarto o un bulto del inventario.
 */
export function esCajaMovilEnBloqueCajas(nodo: NodoContenedor): boolean {
  const cajaMovil = nodo.tipo_contenedor === 'CAJA' && !esInmueble(nodo);
  if (!cajaMovil) return false;
  // 🔓 RESCATE DE EMERGENCIA (Lote 28): una caja RAÍZ suelta y TERMINAL en el
  // limbo de mudanza se lista SIEMPRE, aunque el flag `declarado_movible` haya
  // quedado en False por una mudanza vieja. Es la ÚNICA vía para que el operador
  // la vea, abra su modal de edición y le devuelva el flag de forma voluntaria.
  // Espejo del canal de rescate del backend (`cajas_del_estok`); las piezas CON
  // sub-divisiones se rescatan en la SECCIÓN 3 (`esMuebleMovil`), así que las
  // dos secciones nunca muestran la misma pieza dos veces.
  if (!nodo.parent_contenedor && esCajaEnLimbo(nodo)) {
    return numerico(nodo.subcontenedores_count) === 0;
  }
  // CAJA ANIDADA (espacio/mueble/estante): stock interno, siempre listada.
  if (nodo.parent_contenedor) return numerico(nodo.subcontenedores_count) === 0;
  // CAJA RAÍZ: sólo si el operador la declaró movible (el ORM ya la filtró).
  return !declaradoNoMovible(nodo) && numerico(nodo.subcontenedores_count) === 0;
}

/**
 * Mueble móvil de la SECCIÓN 3 (defensa en profundidad sobre el filtro ORM del
 * backend): `tipo_contenedor === 'MUEBLE_MOVIL'` O ESPACIO CONTENEDOR
 * INTERMEDIO que actúa como mueble (pieza RAÍZ con sub-divisiones propias, ej.
 * «Baúl»/«Cama Cucheta») y NUNCA un mueble inmueble fijo (`es_inmueble = true`)
 * ni una pieza con el checkbox «Declarar como Mueble Móvil / Objeto» destildado.
 * Los `tipo='CONJUNTO'` (estructura interna) jamás entran acá.
 */
export function esMuebleMovil(nodo: NodoContenedor): boolean {
  const esTipoMueble = String(nodo.tipo_contenedor || '').toUpperCase() === 'MUEBLE_MOVIL';
  const esEstructuraIntermedia = numerico(nodo.subcontenedores_count) > 0;
  if ((!esTipoMueble && !esEstructuraIntermedia) || esInmueble(nodo)) return false;
  // 🔓 RESCATE DE EMERGENCIA (Lote 28): estructura RAÍZ suelta en el limbo de
  // mudanza —la contraparte NO terminal del rescate de la SECCIÓN 1— se lista
  // aunque no esté declarada movible, para que el operador pueda verla,
  // editarla y devolverle el flag. Espejo de `muebles_raiz_del_estok`.
  if (!nodo.parent_contenedor && esCajaEnLimbo(nodo)) return true;
  return !declaradoNoMovible(nodo);
}
