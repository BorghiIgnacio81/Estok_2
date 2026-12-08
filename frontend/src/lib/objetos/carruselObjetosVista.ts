// =============================================================================
// VISTA CARRUSEL XL · MONTAJE EN EL DOM
// -----------------------------------------------------------------------------
// Vuelca el slider horizontal del 4º modo de vista de /objetos a partir del
// payload de GET /api/contenedores/arbol/ YA recortado por los filtros:
//
//   · Con objetos  → resumen de inventario + slider + contador «1 de N».
//   · Sin objetos  → el aviso de «sin resultados» (filtros activos) o el estado
//                    vacío del inventario, sin dejar un carrusel huérfano.
//
// La construcción del HTML es de capa pura (carruselObjetosRender.ts) y la
// interacción —flechas, contador, teclado, swipe— de carruselObjetos.ts.
// El ocultamiento del lienzo de secciones lo hace la capa de vista del listado
// antes de llamar acá (`ocultarSecciones`), así esta capa sólo enciende el
// slider.
// =============================================================================

import type { PayloadArbol } from '../listadoObjetosPiezas';
import { resumenInventarioHtml } from '../listadoObjetosRender';
// Primitiva mostrar/ocultar por la clase `hidden` (fuente única del frontend).
import { mostrar } from '../mostrarElemento';
import { carruselObjetosHtml, listaObjetosCarrusel } from './carruselObjetosRender';
import { reiniciarCarruselObjetos } from './carruselObjetos';
// MINIMAPAS de cada tarjeta: rellena el hueco que deja la capa pura con el
// croquis real de la habitación/contenedor (motor ÚNICO de minimapas).
import { rellenarMinimapasCarrusel } from './carruselObjetosMinimapas';

/**
 * Nodos del slider. Es un SUBCONJUNTO ESTRUCTURAL de `RefsInventario`
 * (listadoJerarquicoVista.ts): el objeto completo de refs se pasa tal cual, sin
 * importar la capa de vista entera desde acá (evita un ciclo de imports).
 */
export interface RefsCarrusel {
  resumen: HTMLElement | null;
  carruselHost: HTMLElement | null;
  carrusel: HTMLElement | null;
  empty: HTMLElement | null;
  sinResultados: HTMLElement | null;
}

/** Datos de la pantalla que el slider necesita para decidir qué mostrar. */
export interface OpcionesMontajeCarrusel {
  /** Resumen del inventario (estructuras · guardados · sueltos). */
  resumen: { contenedores: number; objetos_ubicados: number; objetos_sueltos: number };
  /** Filtro «Estado de Cajas» activo: define el aviso de «sin resultados». */
  filtroCajasActivo: boolean;
  /** Re-render de fondo: conserva la posición del scroll del operador. */
  preservarScroll?: boolean;
  /** Scroll capturado antes de tocar el DOM (ver renderInventario). */
  scrollPrevio?: number;
}

/**
 * Monta el slider con TODOS los objetos del Estok (sueltos + en contenedor +
 * muebles-objeto) o deja el estado vacío/sin resultados cuando no hay ninguno.
 */
export function montarCarruselObjetos(
  refs: RefsCarrusel,
  payload: PayloadArbol,
  opciones: OpcionesMontajeCarrusel,
): void {
  const objetos = listaObjetosCarrusel(payload);

  if (objetos.length === 0) {
    const hayFiltro = Boolean(payload.filtros_activos || opciones.filtroCajasActivo);
    mostrar(refs.sinResultados, hayFiltro);
    mostrar(refs.empty, !hayFiltro);
    mostrar(refs.resumen, false);
    return;
  }

  if (refs.resumen) {
    refs.resumen.innerHTML = resumenInventarioHtml(opciones.resumen, payload.filtros_activos);
    mostrar(refs.resumen, true);
  }
  if (refs.carrusel) refs.carrusel.innerHTML = carruselObjetosHtml(objetos);
  mostrar(refs.carruselHost, true);
  // MINIMAPAS de posición: el croquis de la habitación/contenedor de cada
  // objeto se resuelve con el contexto geográfico ya cargado por el arranque
  // del listado (fuente única, sin fetch propio y sin bloquear el render).
  rellenarMinimapasCarrusel(refs.carrusel);
  // Cada render reescribe el slider: vuelve al primer objeto y sincroniza el
  // contador «1 de N» con el estado de las flechas.
  reiniciarCarruselObjetos();
  if (opciones.preservarScroll) window.scrollTo({ top: opciones.scrollPrevio ?? 0 });
}
