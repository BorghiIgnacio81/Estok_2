// =============================================================================
// VISTA DEL LISTADO JERÁRQUICO DE OBJETOS (capa de DOM pura)
// -----------------------------------------------------------------------------
// Extraído de listadoJerarquicoObjetos.ts (disciplina de modularidad: ningún
// archivo de UI supera las 400 líneas). Recibe el payload de
// GET /api/contenedores/arbol/ y vuelca las CUATRO secciones del inventario en
// el DOM:
//   1. 🧸 Objetos Sueltos o sin Caja
//   2. 📦 Cajas e Inventario Interno
//   3. 📦 Objetos en Contenedor (lista plana con insignia «📦 En Caja 02»)
//   4. 🗄 Muebles y Estructuras Móviles (+ `muebles_objetos`: Objetos de
//      categoría «Muebles» que no son cajas)
// La construcción del HTML no vive acá: se delega en listadoObjetosRender.ts y
// listadoObjetosEnContenedor.ts (capas 100% puras).
// MODOS DE VISTA: el mismo payload se pinta en uno de los tres modos del
// selector de /objetos (📄 Tabla / 🎴 Normal / 🖼️ Tarjetas Grandes). La tabla
// compacta y su ordenamiento por columna viven en lib/objetos/tablaObjetos*.
// =============================================================================

import {
  resumenInventarioHtml,
  seccionCajasHtml,
  seccionMueblesHtml,
  seccionSueltosHtml,
} from './listadoObjetosRender';
import type { PayloadArbol } from './listadoObjetosRender';
// FILTRO DE ESTADO DE CAJAS (barra de /objetos): «Todas» · «Con espacio
// disponible» · «Llenas / Lotes». Lógica pura en cajaEstadoBadge.ts.
import { cumpleFiltroEstadoCaja } from './cajaEstadoBadge';
import type { FiltroEstadoCaja } from './cajaEstadoBadge';
// OBJETOS de categoría «Muebles» sin caja: bloque propio dentro de la sección
// de muebles (capa pura separada para sostener el límite de 400 líneas).
import { seccionMueblesObjetosHtml } from './listadoMueblesObjetosRender';
import { seccionObjetosEnContenedorHtml } from './listadoObjetosEnContenedor';
// MODO DE VISTA (📄 Tabla / 🎴 Normal / 🖼️ Tarjetas Grandes): emplea la tabla de
// información ordenable del modo compacto, su ordenamiento por columna y la
// clase CSS del modo activo. La preferencia vive en lib/objetos/vistaObjetosModo.
import { tablaObjetosHtml } from './objetos/tablaObjetosRender';
import { initTablaObjetosOrden, reaplicarOrdenTablasObjetos } from './objetos/tablaObjetosOrden';
// MODAL «MINIMAPA 2D DE UBICACIÓN»: la celda 🗺️ de la columna Ubicación abre el
// plano de la habitación/mueble con la subdivisión/casillero exacto resaltado.
// Delegación global (idempotente): sobrevive a cada re-render de la tabla.
import { initMinimapaUbicacion } from './objetos/minimapaUbicacionModal';
import {
  aplicarClaseModoVista,
  initSelectorModoVistaObjetos,
  leerModoVistaObjetos,
} from './objetos/vistaObjetosModo';
import type { ModoVistaObjetos } from './objetos/vistaObjetosModo';
// MODO 🎠 CARRUSEL XL: montaje en objetos/carruselObjetosVista, interacción
// (flechas/contador/teclado) en objetos/carruselObjetos y HTML en
// objetos/carruselObjetosRender.
import { montarCarruselObjetos } from './objetos/carruselObjetosVista';
import { activarVistaCarruselObjetos, initCarruselObjetos } from './objetos/carruselObjetos';
// Primitiva mostrar/ocultar por la clase `hidden` (fuente única compartida).
import { mostrar } from './mostrarElemento';
// Resúmenes de las barras desplegables (badge + valor estimado / sub-ítems).
import {
  resumenSeccionCajas,
  resumenSeccionMuebles,
  resumenSeccionObjetosEnContenedor,
  resumenSeccionSueltos,
} from './resumenSeccionesAcordeon';

/** Referencias DOM de las secciones del inventario. */
export interface RefsInventario {
  resumen: HTMLElement | null;
  secciones: HTMLElement | null;
  seccionCajas: HTMLElement | null;
  cajasContainer: HTMLElement | null;
  badgeCajas: HTMLElement | null;
  detalleCajas: HTMLElement | null;
  seccionObjetosEnContenedor: HTMLElement | null;
  objetosEnContenedorGrid: HTMLElement | null;
  badgeObjetosEnContenedor: HTMLElement | null;
  detalleObjetosEnContenedor: HTMLElement | null;
  seccionMuebles: HTMLElement | null;
  mueblesContainer: HTMLElement | null;
  badgeMuebles: HTMLElement | null;
  detalleMuebles: HTMLElement | null;
  seccionSueltos: HTMLElement | null;
  gridSueltos: HTMLElement | null;
  badgeSueltos: HTMLElement | null;
  detalleSueltos: HTMLElement | null;
  empty: HTMLElement | null;
  sinResultados: HTMLElement | null;
  /** Alojamiento (#carruselObjetosHost) e interior (#carruselObjetos) del slider. */
  carruselHost: HTMLElement | null;
  carrusel: HTMLElement | null;
}

/** Opciones del volcado en el DOM. */
export interface OpcionesRenderInventario {
  /**
   * Filtro por ubicación activo: despliega las secciones con resultados para
   * que el recorte se vea en el acto (por defecto todo queda colapsado).
   */
  filtroUbicacionActivo?: boolean;
  /** Filtro de estado de cajas: '' (todas) · 'con_espacio' · 'llenas'. */
  estadoCaja?: FiltroEstadoCaja;
  /**
   * Modo de vista elegido en el selector de 3 posiciones:
   * 'tabla' (compacta + ordenable) · 'normal' (tarjetas medianas) ·
   * 'grande' (galería visual con foto protagonista).
   */
  modoVista?: ModoVistaObjetos;
  /**
   * BUSCADOR CON TEXTO ACTIVO: las secciones que contienen coincidencias se
   * despliegan solas y se mantienen abiertas mientras el operador escriba (un
   * re-render de fondo no las vuelve a colapsar).
   */
  busquedaActiva?: boolean;
  /**
   * Lleva la sección con coincidencias al primer plano («📦 Cajas e Inventario
   * Interno» primero). El controlador lo pide UNA sola vez por término nuevo.
   */
  centralizarBusqueda?: boolean;
  /**
   * Conserva la posición del scroll tras el volcado: re-render en segundo plano
   * (latido de inventario, cambio de modo de vista) con el MISMO término.
   */
  preservarScroll?: boolean;
}

/** Primitiva mostrar/ocultar por la clase `hidden` (lib/mostrarElemento.ts):
 * se re-exporta con el nombre histórico que consume el controlador. */
export { mostrar };

/** Vuelca un texto en un nodo (no-op si el nodo no existe). */
function setTexto(el: HTMLElement | null, texto: string): void {
  if (el) el.textContent = texto;
}

/**
 * Despliega/colapsa el acordeón de una sección. El controlador decide CUÁNDO:
 * con un filtro de ubicación, con el modo «📄 Tabla» o con una BÚSQUEDA activa
 * (para que las coincidencias queden a la vista). Sin ninguno de esos estados el
 * abierto/cerrado lo decide siempre el operador.
 */
function abrirAcordeon(seccion: HTMLElement | null, abrir: boolean): void {
  const details = seccion
    ? seccion.querySelector<HTMLDetailsElement>('details.acordeon-seccion')
    : null;
  if (details) details.open = abrir;
}

/**
 * BUSCADOR CON COINCIDENCIAS → primer plano.
 *
 * Con un término de búsqueda activo la sección que importa es la que CONTIENE
 * las coincidencias, no la primera del documento. El orden de prioridad es el
 * del inventario físico: «📦 Cajas e Inventario Interno» → «📦 Objetos en
 * Contenedor» → «🗄 Muebles y Estructuras Móviles» → «🧸 Objetos Sueltos».
 * Se ignoran las secciones ocultas (sin coincidencias) y, si ninguna quedó
 * visible, el scroll no se mueve.
 */
function centralizarSeccionCoincidencias(refs: RefsInventario): void {
  const candidatas = [
    refs.seccionCajas,
    refs.seccionObjetosEnContenedor,
    refs.seccionMuebles,
    refs.seccionSueltos,
  ];
  const destino = candidatas.find(
    (seccion) => seccion !== null && !seccion.classList.contains('hidden'),
  );
  if (!destino) return;
  destino.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

/** Recolecta las referencias DOM del markup de /objetos.astro. */
export function crearRefsInventario(): RefsInventario {
  return {
    resumen: document.getElementById('resumenInventario'),
    secciones: document.getElementById('seccionesInventario'),
    seccionCajas: document.getElementById('seccionCajas'),
    cajasContainer: document.getElementById('cajasContainer'),
    badgeCajas: document.getElementById('badgeCajas'),
    detalleCajas: document.getElementById('detalleCajas'),
    seccionObjetosEnContenedor: document.getElementById('seccionObjetosEnContenedor'),
    objetosEnContenedorGrid: document.getElementById('objetosEnContenedorGrid'),
    badgeObjetosEnContenedor: document.getElementById('badgeObjetosEnContenedor'),
    detalleObjetosEnContenedor: document.getElementById('detalleObjetosEnContenedor'),
    seccionMuebles: document.getElementById('seccionMuebles'),
    mueblesContainer: document.getElementById('mueblesContainer'),
    badgeMuebles: document.getElementById('badgeMuebles'),
    detalleMuebles: document.getElementById('detalleMuebles'),
    seccionSueltos: document.getElementById('seccionSueltos'),
    gridSueltos: document.getElementById('objetosGrid'),
    badgeSueltos: document.getElementById('badgeSueltos'),
    detalleSueltos: document.getElementById('detalleSueltos'),
    empty: document.getElementById('emptyState'),
    sinResultados: document.getElementById('sinResultados'),
    carruselHost: document.getElementById('carruselObjetosHost'),
    carrusel: document.getElementById('carruselObjetos'),
  };
}

/**
 * Pinta el inventario completo del Estok activo.
 *
 * `objetos_en_contenedor` es la LISTA PLANA que garantiza que ningún ítem quede
 * oculto detrás del acordeón de su caja: con filtros activos muestra sólo los
 * que coinciden; sin filtros, todo el inventario interno.
 *
 * Cada sección es un ACORDEÓN colapsado por defecto: esta capa vuelca en su
 * barra el badge («12 objetos») y el resumen secundario (sub-ítems + valor
 * estimado acumulado). Con `filtroUbicacionActivo` o con una BÚSQUEDA activa las
 * secciones con resultados se despliegan solas para que el recorte se vea en el
 * acto y no se vuelvan a colapsar en los re-render de fondo.
 */
export function renderInventario(
  refs: RefsInventario,
  payload: PayloadArbol,
  opciones: OpcionesRenderInventario = {},
): void {
  // SCROLL: se captura ANTES de tocar el DOM. Con la búsqueda activa el
  // re-render de fondo restaura esta posición en vez de devolver al operador al
  // principio del listado («Objetos Sueltos o sin Caja»).
  const scrollPrevio = opciones.preservarScroll ? window.scrollY : 0;
  const estructuras = payload.estructuras || [];
  const cajas = payload.cajas || [];
  // MODO DE VISTA: la clase en el lienzo de secciones la consume el CSS
  // (styles/vista-objetos-modos.css) para agrandar las tarjetas o ensanchar la
  // grilla; los hosts de cada sección se rellenan con tabla o tarjetas abajo.
  const modoVista: ModoVistaObjetos = opciones.modoVista || leerModoVistaObjetos();
  aplicarClaseModoVista(refs.secciones, modoVista);
  // El carrusel sólo vive en su modo: se apaga el slider y la lista móvil al salir.
  activarVistaCarruselObjetos(modoVista === 'carrusel');
  mostrar(refs.carruselHost, modoVista === 'carrusel');
  // FILTRO «Con espacio disponible» / «Llenas / Lotes» de la barra superior:
  // recorta SÓLO la SECCIÓN 1 (el resto del inventario no se toca).
  const cajasVisibles = cajas.filter((caja) => cumpleFiltroEstadoCaja(caja, opciones.estadoCaja || ''));
  const filtroCajasActivo = Boolean(opciones.estadoCaja);
  const sueltos = payload.sueltos || [];
  const objetosDentro = payload.objetos_en_contenedor || [];
  // OBJETOS de categoría «Muebles» sin caja: el backend los separa de
  // `sueltos` para que se pinten en la sección de muebles, no en la bandeja
  // de huérfanos.
  const mueblesObjetos = payload.muebles_objetos || [];
  const resumen = payload.resumen
    || { contenedores: 0, objetos_ubicados: 0, objetos_sueltos: 0 };

  // MODO 🎠 CARRUSEL XL: un ÚNICO slider horizontal con TODOS los objetos del
  // Estok; la jerarquía la aporta cada tarjeta con su cadena de ubicación.
  if (modoVista === 'carrusel') {
    ocultarSecciones(refs);
    montarCarruselObjetos(refs, payload, {
      resumen,
      filtroCajasActivo,
      preservarScroll: opciones.preservarScroll,
      scrollPrevio,
    });
    return;
  }

  // AUTO-EXPANSIÓN EN BÚSQUEDA: con el buscador con texto, las tarjetas de los
  // contenedores padres nacen desplegadas para dejar a la vista las minifotos y
  // los nombres de los objetos internos que coinciden con el término (sin clics
  // adicionales). Sin búsqueda se respeta el acordeón cerrado de siempre.
  const opcionesContenedores = { expandirContenedores: opciones.busquedaActiva === true };

  // SECCIÓN 2 · 📦 Cajas e Inventario Interno (sólo cajas móviles).
  const cajasHtml = seccionCajasHtml(cajasVisibles, opcionesContenedores);
  // SECCIÓN 3 · 📦 Objetos en Contenedor: lista plana con insignia (tarjetas) o
  // tabla de información ordenable con minifoto en el modo «📄 Tabla».
  const objetosEnContenedorHtml = modoVista === 'tabla'
    ? tablaObjetosHtml(objetosDentro, {
      tablaId: 'tablaObjetosEnContenedor',
      titulo: 'Objetos guardados en un contenedor',
    })
    : seccionObjetosEnContenedorHtml(objetosDentro);
  // SECCIÓN 4 · 🗄 Muebles y Estructuras Móviles (excluye inmuebles fijos) +
  // los Objetos de categoría «Muebles» que no son cajas.
  const mueblesHtml = seccionMueblesHtml(estructuras, opcionesContenedores)
    + seccionMueblesObjetosHtml(mueblesObjetos, modoVista);
  // SECCIÓN 1 · 🧸 Objetos Sueltos o sin Caja (bandeja de huérfanos): tarjetas o
  // tabla compacta, según el modo elegido.
  const sueltosHtml = modoVista === 'tabla'
    ? tablaObjetosHtml(sueltos, {
      tablaId: 'tablaObjetosSueltos',
      titulo: 'Objetos sueltos o sin caja',
    })
    : seccionSueltosHtml(sueltos);

  const haySecciones = cajasHtml.length > 0
    || objetosEnContenedorHtml.length > 0
    || mueblesHtml.length > 0
    || sueltosHtml.length > 0;

  if (refs.resumen && haySecciones) {
    refs.resumen.innerHTML = resumenInventarioHtml(resumen, payload.filtros_activos);
    mostrar(refs.resumen, true);
  }

  // Caso borde: si TODOS los contenedores del Estok son inmuebles fijos
  // (descartados de forma absoluta) y no hay objetos sueltos ni contenido
  // interno, no queda nada que listar → estado vacío en vez de pantalla muda.
  if (!haySecciones) {
    ocultarSecciones(refs);
    mostrar(refs.resumen, false);
    if (payload.filtros_activos || filtroCajasActivo) {
      mostrar(refs.sinResultados, true);
    } else {
      mostrar(refs.empty, true);
    }
    return;
  }

  mostrar(refs.sinResultados, false);
  mostrar(refs.empty, false);

  if (refs.cajasContainer) refs.cajasContainer.innerHTML = cajasHtml;
  if (refs.objetosEnContenedorGrid) {
    refs.objetosEnContenedorGrid.innerHTML = objetosEnContenedorHtml;
  }
  if (refs.mueblesContainer) refs.mueblesContainer.innerHTML = mueblesHtml;
  if (refs.gridSueltos) refs.gridSueltos.innerHTML = sueltosHtml;

  // ORDEN DE LAS TABLAS: el HTML se reconstruye desde el payload en cada render;
  // acá se re-aplica la columna/dirección que el operador eligió con un clic en
  // los encabezados (no-op si el modo activo no es «📄 Tabla»).
  reaplicarOrdenTablasObjetos();

  // RESUMEN DE LAS BARRAS DESPLEGABLES: badge con el total de objetos de la
  // sección + detalle secundario (sub-ítems y valor estimado acumulado). Se
  // recalcula con CADA render, así el filtro por ubicación actualiza los
  // contadores en tiempo real.
  const resumenCajas = resumenSeccionCajas(cajasVisibles);
  const resumenContenedor = resumenSeccionObjetosEnContenedor(objetosDentro);
  const resumenMuebles = resumenSeccionMuebles(estructuras, mueblesObjetos);
  const resumenSueltos = resumenSeccionSueltos(sueltos);

  setTexto(refs.badgeCajas, resumenCajas.badge);
  setTexto(refs.detalleCajas, resumenCajas.detalle);
  setTexto(refs.badgeObjetosEnContenedor, resumenContenedor.badge);
  setTexto(refs.detalleObjetosEnContenedor, resumenContenedor.detalle);
  setTexto(refs.badgeMuebles, resumenMuebles.badge);
  setTexto(refs.detalleMuebles, resumenMuebles.detalle);
  setTexto(refs.badgeSueltos, resumenSueltos.badge);
  setTexto(refs.detalleSueltos, resumenSueltos.detalle);

  mostrar(refs.seccionCajas, cajasHtml.length > 0);
  mostrar(refs.seccionObjetosEnContenedor, objetosEnContenedorHtml.length > 0);
  mostrar(refs.seccionSueltos, sueltosHtml.length > 0);
  mostrar(refs.seccionMuebles, mueblesHtml.length > 0);
  // El lienzo de textura corporativa solo se muestra si hay alguna sección.
  mostrar(refs.secciones, true);

  // Con el filtro por ubicación activo, el modo «📄 Tabla» o una BÚSQUEDA con
  // texto se despliegan las secciones que tienen resultados (las vacías quedan
  // colapsadas y ocultas) y se MANTIENEN abiertas mientras el buscador tenga
  // texto: la coincidencia queda a la vista y un re-render de fondo (latido de
  // inventario, cambio de modo) no la vuelve a esconder. Sin filtro ni búsqueda
  // se respeta el estado que eligió el operador: nunca se cierra una sección a
  // la fuerza.
  if (opciones.filtroUbicacionActivo || modoVista === 'tabla' || opciones.busquedaActiva) {
    abrirAcordeon(refs.seccionSueltos, sueltosHtml.length > 0);
    abrirAcordeon(refs.seccionCajas, cajasHtml.length > 0);
    abrirAcordeon(refs.seccionObjetosEnContenedor, objetosEnContenedorHtml.length > 0);
    abrirAcordeon(refs.seccionMuebles, mueblesHtml.length > 0);
  }

  // SCROLL: re-render en segundo plano con el MISMO término de búsqueda → se
  // restaura la posición previa (el volcado no debe mover al operador).
  if (opciones.preservarScroll) window.scrollTo({ top: scrollPrevio });

  // TÉRMINO NUEVO: la sección con coincidencias pasa al primer plano.
  if (opciones.centralizarBusqueda) centralizarSeccionCoincidencias(refs);
}

/** Deja todas las secciones ocultas (estado vacío / sin resultados). */
export function ocultarSecciones(refs: RefsInventario): void {
  mostrar(refs.sinResultados, false);
  mostrar(refs.secciones, false);
  mostrar(refs.seccionCajas, false);
  mostrar(refs.seccionObjetosEnContenedor, false);
  mostrar(refs.seccionSueltos, false);
  mostrar(refs.seccionMuebles, false);
  // El slider del carrusel también: cada render decide si lo vuelve a mostrar.
  mostrar(refs.carruselHost, false);
}

/**
 * Conecta el SELECTOR DE 4 MODOS DE VISTA, el ordenamiento por columna, el
 * MODAL «MINIMAPA 2D DE UBICACIÓN» de la tabla compacta y el comportamiento del
 * slider «🎠 Carrusel XL» (flechas, contador y teclado). Se llama UNA vez al
 * inicializar la pantalla de objetos (idempotente): al elegir otro modo,
 * `alCambiarModo` re-pinta el inventario con el último payload (sin refetch)
 * desde el controlador.
 */
export function initModosVistaObjetos(alCambiarModo: () => void): void {
  initTablaObjetosOrden();
  // Celda 🗺️ de la columna Ubicación → minimapa 2D de la habitación/mueble.
  initMinimapaUbicacion();
  // Delegaciones globales del carrusel: sobreviven a cada re-render del slider.
  initCarruselObjetos();
  initSelectorModoVistaObjetos(alCambiarModo);
}
