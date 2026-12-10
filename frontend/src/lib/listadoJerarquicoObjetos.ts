// =============================================================================
// LISTADO JERÁRQUICO DE OBJETOS (controlador)
// -----------------------------------------------------------------------------
// Consume GET /api/contenedores/arbol/ (payload optimizado sin N+1) y pinta la
// pantalla en CUATRO secciones jerárquicas descendentes:
//   1. SECCIÓN 1 · 📦 Cajas e Inventario Interno → cajas móviles (tipo='CAJA',
//      es_inmueble=false) MÁS los Objetos con `es_contenedor`, `esta_llena` (lote
//      en foto) o categoría de bultos; los inmuebles fijos quedan FUERA.
//   2. SECCIÓN 1bis · 📦 Objetos en Contenedor → lista PLANA de los ítems
//      guardados dentro de cajas/muebles/espacios, con la insignia de su
//      ubicación («📦 En Caja 02»). Garantiza que ningún objeto quede oculto.
//   3. SECCIÓN 2 · 🧸 Objetos Sueltos o sin Caja (bandeja de huérfanos).
//   4. SECCIÓN 3 · 🗄 Muebles y Estructuras Móviles (excluye `es_inmueble`).
//      Incluye `muebles_objetos`: Objetos de categoría «Muebles» que NO son
//      cajas (`es_contenedor=False`), separados por el backend de `sueltos`.
//   Los `tipo='ESTANTE'` quedan EXCLUIDOS de toda consulta y renderizado.
// La construcción de HTML vive en listadoObjetosRender.ts +
// listadoObjetosEnContenedor.ts (capas puras), el volcado en el DOM en
// listadoJerarquicoVista.ts y las acciones operativas de las tarjetas
// (Mover/Editar/Eliminar) en cajaOperativa.ts.
// Auth centralizada: getAuthHeaders() desde src/services/auth (no se duplica).
// =============================================================================

import { getAuthHeaders, API_BASE_URL } from '../services/auth';
// Reclasificación defensiva: mueve a la SECCIÓN 1 las cajas de lote que un
// backend desactualizado todavía devuelva en `sueltos`.
import { reclasificarCajasPayload } from './objetos/reclasificarCajasPayload';
// MODO DE VISTA activo (tabla · normal · grande · carrusel): viaja EXPLÍCITO en
// cada volcado del inventario para quedar DESACOPLADO del término del buscador.
import { leerModoVistaObjetos } from './objetos/vistaObjetosModo';
// Latido de inventario: evento local + marca cross-tab + vuelta por bfcache.
import { escucharObjetosCambiados, notificarObjetosCambiados } from './latidoInventario';
// ESTADO DEL BUSCADOR (equivalente a un `useBusquedaObjetos`): término vigente,
// debounce cancelable y GUARDIA ANTI-RACE de las respuestas del árbol.
import {
  busquedaObjetosActiva,
  crearDebounceBusqueda,
  crearGuardiaPeticiones,
  leerTerminoBusqueda,
  opcionesRenderBusqueda,
  reiniciarBusquedaCentralizada,
} from './objetos/busquedaObjetos';
import type { DebounceBusqueda } from './objetos/busquedaObjetos';
import { cargarContextoRutaCaja } from './rutaCajaMinimapas';
import { initRutaGeograficaDespliegue } from './rutaGeograficaDespliegue';
import { initCajaOperativa } from './cajaOperativa';
// TOGGLE RÁPIDO «CAJA LLENA»: el badge de cada tarjeta (SECCIÓN 1) alterna el
// estado con un PATCH parcial, sin abrir el modal de edición.
import { initCajaLlenaToggle } from './cajaLlenaToggle';
import type { PayloadArbol } from './listadoObjetosRender';
// CAPA DE VISTA (DOM) del inventario en cascada: refs, secciones y volcado del
// payload. Se extrajo para sostener el límite de 400 líneas por archivo de UI.
import {
  crearRefsInventario,
  initModosVistaObjetos,
  mostrar,
  ocultarSecciones,
  renderInventario,
} from './listadoJerarquicoVista';
import type { OpcionesRenderInventario, RefsInventario } from './listadoJerarquicoVista';
// FILTRO POR UBICACIÓN (combo + recorte en memoria del payload). El combo se
// puebla con el contexto geográfico ya cargado (cero consultas extra) y al
// cambiar la selección el listado se re-pinta en el acto.
import {
  aplicarFiltroUbicacion,
  initFiltroUbicacionListado,
  limpiarFiltroUbicacion,
  repintarFiltroUbicacion,
} from './filtroUbicacionListado';
import type { RecorteUbicacion } from './filtroUbicacionListado';
// FILTRO DE ESTADO DE CAJAS (Todas · Con espacio disponible · Llenas / Lotes):
// el tipo y la regla viven en la fuente única de badges (cajaEstadoBadge.ts).
import type { FiltroEstadoCaja } from './cajaEstadoBadge';
// VISTA MÓVIL (< md): barra de filtros en cascada, píldoras acumulables y
// lista compacta de detalles con minifoto. Se alimenta con el MISMO payload
// del árbol; en pantallas grandes queda oculta (md:hidden en su markup).
import {
  actualizarListaObjetosMovil,
  initListaObjetosMovil,
  limpiarFiltrosMovil,
} from './objetos/movil/listaObjetosMovil';

// Re-export del contrato del payload para consumidores externos.
export type { ObjetoArbol, NodoContenedor, GrupoEstructura, PayloadArbol } from './listadoObjetosRender';

/** Valor vigente del combo «Estado de cajas» ('con_espacio' · 'llenas' · ''). */
function leerFiltroEstadoCaja(): FiltroEstadoCaja {
  const valor = filtroEstadoCaja ? filtroEstadoCaja.value : '';
  return valor === 'con_espacio' || valor === 'llenas' ? valor : '';
}

interface Filtros {
  decision: string;
  categoria: string;
  publicado_ml: string;
}

// ---------------------------------------------------------------------------
// Estado y referencias DOM
// ---------------------------------------------------------------------------

let loadingEl: HTMLElement | null = null;
let errorEl: HTMLElement | null = null;
let errorMsgEl: HTMLElement | null = null;
let retryBtn: HTMLElement | null = null;
let emptyEl: HTMLElement | null = null;
let sinResultadosEl: HTMLElement | null = null;
// Secciones del inventario (refs que administra listadoJerarquicoVista.ts).
let refsInventario: RefsInventario | null = null;
let filtroDecision: HTMLSelectElement | null = null;
let filtroCategoria: HTMLSelectElement | null = null;
let filtroPublicado: HTMLSelectElement | null = null;
// Combo «Filtro por Ubicación» (habitaciones/espacios + contenedores padre).
let filtroUbicacion: HTMLSelectElement | null = null;
// Combo «Estado de cajas» (Todas · Con espacio disponible · Llenas / Lotes).
let filtroEstadoCaja: HTMLSelectElement | null = null;
let searchInput: HTMLInputElement | null = null;
let btnLimpiarFiltros: HTMLElement | null = null;
// Debounce vigente del input de búsqueda (se cancela al blanquear los filtros
// para que no quede un disparo huérfano re-consultando el árbol).
let debounceBusqueda: DebounceBusqueda | null = null;

const filtros: Filtros = { decision: '', categoria: '', publicado_ml: '' };

// ANTI-RACE: numera las consultas al árbol para que SÓLO la última escriba la
// vista. La carga inicial (disparada antes de escribir en el buscador) puede
// resolver después de la búsqueda: sin esta guardia su payload «por defecto»
// reemplazaba los resultados filtrados y devolvía el listado completo.
const guardiaPeticiones = crearGuardiaPeticiones();

// ---------------------------------------------------------------------------
// Opciones de volcado derivadas del BUSCADOR vigente
// ---------------------------------------------------------------------------

/**
 * Opciones de `renderInventario` del recorte actual. La traducción del buscador
 * (secciones con coincidencias desplegadas, primer plano y conservación del
 * scroll) vive en `objetos/busquedaObjetos`; `puedeCentralizar` es false en los
 * re-pintados de fondo (ubicación, estado de cajas, modo de vista).
 *
 * DESACOPLE VISTA ⟂ BÚSQUEDA: el MODO DE VISTA viaja acá EXPLÍCITO en cada
 * volcado (incluido el que dispara el buscador) y jamás se deriva del término:
 * la vista elegida conserva su segmento activo y su disposición del listado.
 */
function opcionesRender(recorte: RecorteUbicacion, puedeCentralizar: boolean): OpcionesRenderInventario {
  return opcionesRenderBusqueda(
    {
      filtroUbicacionActivo: recorte.activo,
      estadoCaja: leerFiltroEstadoCaja(),
      modoVista: leerModoVistaObjetos(),
    },
    leerTerminoBusqueda(searchInput),
    puedeCentralizar,
  );
}

// ---------------------------------------------------------------------------
// Carga del payload jerárquico (GET /api/contenedores/arbol/)
// ---------------------------------------------------------------------------

function construirUrlArbol(): string {
  const params = new URLSearchParams();
  if (filtros.decision) params.set('decision', filtros.decision);
  if (filtros.categoria) params.set('categoria', filtros.categoria);
  if (filtros.publicado_ml) params.set('publicado_ml', filtros.publicado_ml);
  // Mismo umbral que `busquedaObjetosActiva`: lo que se consulta es exactamente
  // lo que el buscador considera «búsqueda con texto».
  const texto = leerTerminoBusqueda(searchInput);
  if (busquedaObjetosActiva(texto)) params.set('search', texto);
  const qs = params.toString();
  return API_BASE_URL + '/contenedores/arbol/' + (qs ? '?' + qs : '');
}

async function cargar(): Promise<void> {
  if (!loadingEl || !errorEl) return;
  // TOKEN DE CONSULTA: supera a cualquier petición anterior. Si una respuesta
  // vieja llega después, se descarta (no se vuelca ni se guarda como «último
  // payload»), y así no puede resetear el filtro ni la sección activa.
  const token = guardiaPeticiones.iniciar();
  mostrar(errorEl, false);
  mostrar(emptyEl, false);
  mostrar(sinResultadosEl, false);
  mostrar(loadingEl, true);
  try {
    const res = await fetch(construirUrlArbol(), { headers: getAuthHeaders() });
    if (!guardiaPeticiones.vigente(token)) return;
    if (res.status === 401) {
      window.location.href = '/login';
      return;
    }
    if (!res.ok) {
      throw new Error('Error al consultar el árbol de inventario (' + res.status + ').');
    }
    const payload = reclasificarCajasPayload((await res.json()) as PayloadArbol);
    if (!guardiaPeticiones.vigente(token)) return;
    // FILTRO POR UBICACIÓN: el payload CRUDO queda guardado en el módulo de
    // filtro; acá se pinta ya recortado (sin filtro devuelve el payload intacto).
    const recorte = aplicarFiltroUbicacion(payload);
    if (refsInventario) {
      renderInventario(refsInventario, recorte.payload, opcionesRender(recorte, true));
    }
    // VISTA MÓVIL: el mismo payload alimenta la lista compacta con minifoto
    // (no-op si la pantalla no renderiza el bloque móvil).
    actualizarListaObjetosMovil(recorte.payload);
  } catch (err: any) {
    if (!guardiaPeticiones.vigente(token)) return;
    if (errorMsgEl) {
      errorMsgEl.textContent = err && err.message
        ? err.message
        : 'Error de conexión al cargar el inventario.';
    }
    mostrar(errorEl, true);
  } finally {
    if (guardiaPeticiones.vigente(token)) mostrar(loadingEl, false);
  }
}

// ---------------------------------------------------------------------------
// Render del árbol jerárquico
// ---------------------------------------------------------------------------
// El volcado del payload en el DOM vive en listadoJerarquicoVista.ts
// (`renderInventario`): esta capa sólo orquesta red, filtros y eventos.

// ---------------------------------------------------------------------------
// Filtros dinámicos y búsqueda
// ---------------------------------------------------------------------------

function aplicarFiltros(): void {
  filtros.decision = filtroDecision ? filtroDecision.value : '';
  filtros.categoria = filtroCategoria ? filtroCategoria.value : '';
  filtros.publicado_ml = filtroPublicado ? filtroPublicado.value : '';
  void cargar();
}

/**
 * Re-pinta el listado con la ubicación elegida SIN volver a consultar la API:
 * el módulo del filtro conserva el último payload crudo y devuelve el recorte.
 * Los badges de las secciones colapsables se recalculan en el acto.
 */
function repintarConFiltroUbicacion(): void {
  if (!refsInventario) return;
  const recorte = repintarFiltroUbicacion();
  if (!recorte) return;
  // Re-pintado de FONDO con el último payload: nunca centraliza (no mueve el
  // scroll) y, si hay búsqueda activa, conserva la posición y las secciones
  // desplegadas.
  renderInventario(refsInventario, recorte.payload, opcionesRender(recorte, false));
  actualizarListaObjetosMovil(recorte.payload);
}

/**
 * Blanqueo reactivo de la botonera: devuelve TODOS los controles de filtrado a su
 * valor inicial ('Todas' en los cuatro selects, búsqueda vacía), espeja ese estado en
 * el objeto `filtros` y reevalúa el listado en el acto para que vuelvan a verse las
 * Cajas, Objetos Sueltos y Muebles del Estok activo (barriendo el aviso de lista vacía).
 */
function limpiarFiltros(): void {
  if (filtroDecision) filtroDecision.value = '';
  if (filtroCategoria) filtroCategoria.value = '';
  if (filtroPublicado) filtroPublicado.value = '';
  if (filtroEstadoCaja) filtroEstadoCaja.value = '';
  limpiarFiltroUbicacion();
  // El disparo pendiente del buscador se descarta: la recarga de abajo ya
  // consulta el árbol sin `search` (evita una petición duplicada en vuelo).
  if (debounceBusqueda) debounceBusqueda.cancelar();
  reiniciarBusquedaCentralizada();
  if (searchInput) searchInput.value = '';
  // La vista móvil (oculta en ≥ md) comparte el mismo inventario: su barra en
  // cascada se blanquea junto con la botonera del escritorio.
  limpiarFiltrosMovil();
  filtros.decision = '';
  filtros.categoria = '';
  filtros.publicado_ml = '';
  void cargar();
}

// COMBOBOX DE CATEGORÍAS (poblado + refresco en caliente desde el modal
// «Nueva Categoría»): capa propia para no engordar este controlador.
import {
  agregarCategoriaFiltro,
  cargarCategoriasFiltro,
} from './categoriasFiltroObjetos';

// ---------------------------------------------------------------------------
// Eliminación de objetos sueltos (soft delete vía API)
// ---------------------------------------------------------------------------

async function eliminarObjeto(id: string): Promise<void> {
  try {
    const res = await fetch(API_BASE_URL + '/objetos/' + encodeURIComponent(id) + '/', {
      method: 'DELETE',
      headers: getAuthHeaders(),
    });
    if (res.status === 401) {
      window.location.href = '/login';
      return;
    }
    if (!res.ok) {
      const win = window as any;
      if (win.showError) win.showError('Error al eliminar el objeto.');
      return;
    }
    const win = window as any;
    if (win.showSuccess) win.showSuccess('✅ Objeto eliminado correctamente');
    // Aviso global: además de repintar este listado (listener del evento), las
    // demás pantallas abiertas (Almacenamiento y su barra lateral) se enteran
    // del borrado sin F5. `notificarObjetosCambiados` es la ÚNICA puerta: emite
    // el evento local y publica la marca cross-tab.
    notificarObjetosCambiados({ id });
  } catch {
    const win = window as any;
    if (win.showError) win.showError('Error de conexión al eliminar el objeto.');
  }
}

// ---------------------------------------------------------------------------
// Enlace de eventos con delegación (auth centralizada en src/services/auth)
// ---------------------------------------------------------------------------

function enlazarEventos(): void {
  if (filtroDecision) filtroDecision.addEventListener('change', aplicarFiltros);
  if (filtroCategoria) filtroCategoria.addEventListener('change', aplicarFiltros);
  if (filtroPublicado) filtroPublicado.addEventListener('change', aplicarFiltros);
  // ESTADO DE CAJAS: recorte en memoria sobre el último payload (sin refetch),
  // igual que el filtro por ubicación. Recalcula el badge del acordeón.
  if (filtroEstadoCaja) filtroEstadoCaja.addEventListener('change', repintarConFiltroUbicacion);

  // BUSCADOR: una sola consulta por ráfaga de teclas (debounce del módulo de
  // búsqueda, cancelable desde «Limpiar Filtros»). El término SÓLO recorta el
  // payload: NUNCA escribe el modo de vista (`pref_vista_objetos`).
  debounceBusqueda = crearDebounceBusqueda(() => void cargar());
  if (searchInput) searchInput.addEventListener('input', debounceBusqueda.programar);
  if (retryBtn) retryBtn.addEventListener('click', () => void cargar());
  if (btnLimpiarFiltros) btnLimpiarFiltros.addEventListener('click', limpiarFiltros);

  // REFRESCO EN CALIENTE DEL INVENTARIO: cualquier mutación de objetos (alta en
  // /objetos/nuevo o en el tutorial, edición, movimiento o borrado) emite
  // `estok:objetos-cambiados`. La tarjeta se re-pinta sola, sin F5 y sin
  // depender del latido espacial (`estok:espacios-cambiados`).
  // La MISMA puerta cubre la mutación desde OTRA pestaña (marca en
  // localStorage) y la vuelta por historial (bfcache): así una reclasificación
  // `es_contenedor` true ⇄ false mueve la tarjeta de sección al instante.
  escucharObjetosCambiados(() => {
    // REFRESCO INMEDIATO CON LA BÚSQUEDA VIGENTE: si llega el latido mientras el
    // operador escribe, se descarta el disparo pendiente del debounce (evita una
    // segunda consulta en vuelo) porque la recarga de abajo ya viaja con el
    // término ACTUAL del buscador y trae el objeto recién creado o editado.
    debounceBusqueda?.cancelar();
    void cargar();
  });

  // Delegación global para botones "Eliminar" dentro de viñetas y tarjetas.
  document.addEventListener('click', (event) => {
    const target = event.target as HTMLElement | null;
    const btn = target && target.closest ? target.closest('.js-eliminar-objeto') as HTMLElement | null : null;
    if (!btn) return;
    const id = btn.getAttribute('data-id');
    const nombre = btn.getAttribute('data-nombre') || 'este objeto';
    if (!id) return;
    event.preventDefault();
    event.stopPropagation();
    const ok = window.confirm('¿Eliminar "' + nombre + '"?\nSe marcará como eliminado (soft delete).');
    if (!ok) return;
    void eliminarObjeto(id);
  });
}

// ---------------------------------------------------------------------------
// Entrada pública
// ---------------------------------------------------------------------------

export function initListadoJerarquicoObjetos(): void {
  // Delegación global del toggle «Caja llena» de las tarjetas: sobrevive a los
  // re-render del listado (filtros, ubicación, latido de inventario).
  initCajaLlenaToggle();

  // Delegación del widget de ruta geográfica: clic sobre el TEXTO de la ruta →
  // despliegue suave de la fila de minimapas. Idempotente y global, sobrevive a
  // las tarjetas que el listado re-inyecta en caliente con cada filtro/recarga.
  initRutaGeograficaDespliegue();

  // VISTA MÓVIL (< md): barra de filtros en cascada + píldoras acumulables +
  // lista compacta de detalles con minifoto. Su «Limpiar filtros» también
  // blanquea los filtros del escritorio y recarga el árbol, así ambas vistas
  // quedan siempre consistentes (una sola consulta).
  initListaObjetosMovil({ alLimpiarFiltros: limpiarFiltros });

  // SELECTOR DE 3 MODOS DE VISTA: restaura la preferencia guardada y re-pinta el
  // inventario (último payload, sin refetch) cuando el operador cambia de modo.
  initModosVistaObjetos(repintarConFiltroUbicacion);

  loadingEl = document.getElementById('loadingState');
  errorEl = document.getElementById('errorState');
  errorMsgEl = document.getElementById('errorMessage');
  retryBtn = document.getElementById('retryBtn');
  emptyEl = document.getElementById('emptyState');
  sinResultadosEl = document.getElementById('sinResultados');
  // Secciones del inventario: las refs las resuelve la capa de vista.
  refsInventario = crearRefsInventario();
  filtroDecision = document.getElementById('filtroDecision') as HTMLSelectElement | null;
  filtroCategoria = document.getElementById('filtroCategoria') as HTMLSelectElement | null;
  filtroPublicado = document.getElementById('filtroPublicado') as HTMLSelectElement | null;
  filtroUbicacion = document.getElementById('filtroUbicacion') as HTMLSelectElement | null;
  filtroEstadoCaja = document.getElementById('filtroEstadoCaja') as HTMLSelectElement | null;
  searchInput = document.getElementById('searchInput') as HTMLInputElement | null;
  btnLimpiarFiltros = document.getElementById('btnLimpiarFiltros');

  mostrar(sinResultadosEl, false);
  if (refsInventario) ocultarSecciones(refsInventario);
  enlazarEventos();

  // FILTRO POR UBICACIÓN: el combo se puebla con el contexto geográfico del
  // Estok (habitaciones/espacios + contenedores padre) y cada cambio re-pinta
  // el listado en el acto, recalculando los badges de los acordeones.
  void initFiltroUbicacionListado(filtroUbicacion, repintarConFiltroUbicacion);

  // REFRESCO REACTIVO DEL COMBOBOX DE CATEGORÍAS: al crear una categoría desde
  // el modal «Nueva Categoría» (CategoriaCreator.astro), su evento de éxito
  // `categoriaCreada` inyecta la opción en caliente en el <select> de filtros,
  // sin recargar la página ni exigir un F5 manual.
  window.addEventListener('categoriaCreada', (event) => {
    agregarCategoriaFiltro(filtroCategoria, (event as CustomEvent).detail);
  });

  // BAJA REACTIVA: al eliminar una categoría desde el gestor del modal
  // «Nueva Categoría», su opción desaparece del combobox de filtros. Si era el
  // filtro activo se limpia y se re-pinta el listado (sus objetos quedaron
  // «Sin categoría»). Sin recargar la página.
  window.addEventListener('categoriaEliminada', (event) => {
    const id = String((event as CustomEvent).detail?.id || '');
    if (!id || !filtroCategoria) return;
    Array.from(filtroCategoria.options).find((opt) => opt.value === id)?.remove();
    if (filtroCategoria.value === id) {
      filtroCategoria.value = '';
      filtros.categoria = '';
      void cargar();
    }
  });

  // Capacidades operacionales de las tarjetas de contenedor: los botones
  // Mover/Editar/Eliminar abren micro-modales que persisten en la API y, al
  // guardar/eliminar, re-pintan el árbol en caliente.
  initCajaOperativa(() => void cargar());

  // La red de minimapas en cadena de cada caja necesita el plano de ubicaciones,
  // TODOS los contenedores del Estok (incluidas las cajas anidadas) y la grilla
  // del macro-Estok: se cargan una sola vez y la primera carga del árbol espera
  // ese contexto para poder pintar la ruta (Piso → Habitación → Mueble).
  const contextoRuta = cargarContextoRutaCaja();

  // Navegación cruzada desde el Dashboard: /objetos?categoria_id=XX (en caliente).
  const params = new URLSearchParams(window.location.search);
  const catId = params.get('categoria_id');

  if (catId) {
    Promise.all([contextoRuta, cargarCategoriasFiltro(filtroCategoria)]).then(() => {
      const existe = filtroCategoria ? Array.from(filtroCategoria.options).some((opt) => opt.value === catId) : false;
      if (existe && filtroCategoria) {
        filtroCategoria.value = catId;
        filtroCategoria.dispatchEvent(new Event('change'));
      } else {
        void cargar();
      }
    });
  } else {
    Promise.all([contextoRuta, cargarCategoriasFiltro(filtroCategoria)]).then(() => void cargar());
  }
}

