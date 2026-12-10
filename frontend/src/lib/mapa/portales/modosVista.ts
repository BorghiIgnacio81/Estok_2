// =============================================================================
// MODOS DE VISTA DE ALMACENAMIENTO · «Diseño de Espacios» ⇄ «Inventario»
// -----------------------------------------------------------------------------
// La pantalla de /almacenamiento trabaja con DOS modos EXCLUYENTES, decididos por
// el nodo ACTIVO de la cascada de portales (`estadoPortales.nodoActual()`):
//
//   · 'diseno'      → MODO DISEÑO DE ESPACIOS.
//                     El nodo todavía se está DIVIDIENDO: mueble o estante con
//                     sub-espacios arquitectónicos (estantes, cajones, muebles
//                     fijos). La pantalla muestra los DOS cuadrantes del editor:
//                     izquierda = plano del nivel superior (contexto, con el hijo
//                     en naranja) y derecha = lienzo elástico 2D de divisiones.
//
//   · 'inventario'  → MODO INVENTARIO / ORGANIZACIÓN.
//                     El nodo es HOJA: no tiene NINGUNA sub-división interna
//                     (estante final, cajón, caja, «Espacio Único»). No hay nada
//                     que modelar, así que el lienzo elástico de DISEÑO se retira
//                     PERO SE CONSERVAN LOS DOS CUADRANTES: la IZQUIERDA aloja el
//                     LIENZO DE CONTENIDO —los objetos guardados en el
//                     compartimento + las cajas que aloja, con Drag & Drop para
//                     soltar un objeto sobre una caja y reasignarle así su
//                     contenedor padre— y la DERECHA la canasta «🧺 Elementos por
//                     ubicar», desde donde se arrastran los bultos al lienzo
//                     (ver fisicaPantallaPortales.ts).
//
// AUTORIDAD ÚNICA: `esEspacioFinal` (estadoPortales.ts). Es REVERSIBLE: el botón
// «🧩 Modelar divisiones» del Panel de Contenido devuelve el modo diseño en el
// acto (mismo mecanismo de siempre: `forzarModelador`).
//
// Módulo 100% PURO: no toca el DOM, no hace fetch y no conoce la física de
// columnas (la aplica lib/mapa/portales/fisicaPantallaPortales.ts).
// =============================================================================

import { esEspacioFinal } from './estadoPortales';
import type { NodoPortal } from './estadoPortales';

/** Los dos modos conceptuales de la pantalla de Almacenamiento. */
export type ModoVista = 'diseno' | 'inventario';

/** Rótulo visible del modo diseño (lienzos 2D de muebles/espacios). */
export const ETIQUETA_MODO_DISENO = '🎨 Modo Diseño de Espacios';

/** Rótulo visible del modo inventario (contenido de un compartimento final). */
export const ETIQUETA_MODO_INVENTARIO = '🧺 Modo Inventario / Organización';

/** Ayuda emergente del modo diseño (sin comillas dobles: viaja en `title`). */
export const AYUDA_MODO_DISENO =
  'Estás dividiendo un espacio: usá el lienzo 2D para crear, arrastrar y estirar sus estantes o cajones.';

/** Ayuda emergente del modo inventario (sin comillas dobles: viaja en `title`). */
export const AYUDA_MODO_INVENTARIO =
  'Este compartimento no se subdivide: ves sus objetos y sus cajas. Arrastrá un objeto sobre una caja para guardarlo adentro.';

/**
 * ¿El nodo activo está en MODO INVENTARIO?
 *
 * Sí cuando es un nivel HOJA: Espacio Final declarado (`espacioUnico`) o
 * contenedor sin sub-espacios arquitectónicos. Es exactamente la misma decisión
 * que monta el Panel de Contenido, así que jamás puede desincronizarse.
 */
export function esModoInventario(nodo: NodoPortal | null): boolean {
  return esEspacioFinal(nodo);
}

/** Modo vigente del nodo (por defecto, el modo diseño). */
export function modoVistaDe(nodo: NodoPortal | null): ModoVista {
  return esModoInventario(nodo) ? 'inventario' : 'diseno';
}

/** Rótulo del modo vigente (píldora de cabecera de panel). */
export function etiquetaModoDe(nodo: NodoPortal | null): string {
  return esModoInventario(nodo) ? ETIQUETA_MODO_INVENTARIO : ETIQUETA_MODO_DISENO;
}

/**
 * Píldora HTML del modo vigente.
 *
 * FUENTE ÚNICA del markup: la pintan el Panel de Contenido
 * (panelEspacioFinal.ts) y el editor elástico de divisiones
 * (editorDivisionesPortales.ts) para que el operador sepa SIEMPRE en qué modo
 * está parado. Estilos: styles/almacenamiento-espacio-final.css §4.
 */
export function pillModoHtml(nodo: NodoPortal | null): string {
  const inventario = esModoInventario(nodo);
  const modo: ModoVista = inventario ? 'inventario' : 'diseno';
  const etiqueta = inventario ? ETIQUETA_MODO_INVENTARIO : ETIQUETA_MODO_DISENO;
  const ayuda = inventario ? AYUDA_MODO_INVENTARIO : AYUDA_MODO_DISENO;
  return `<p class="portales-modo-pill portales-modo-pill--${modo}" title="${ayuda}">${etiqueta}</p>`;
}
