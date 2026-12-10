// =============================================================================
// VISOR CONTENEDOR GRANDE (Nivel 3 - Muebles / Archivadores)
// -----------------------------------------------------------------------------
// ESCENA 3 del flujo en cascada: al seleccionar una habitación, el panel
// derecho abre este Visor con los MUEBLES / ARCHIVADORES de esa habitación
// (contenedores con sub-contenedores o marcados como mueble inmueble fijo).
// Cada mueble expone su grilla interna de casilleros como Drop Zones: recibe
// Contenedores Pequeños y Objetos arrastrados desde la bandeja inferior o
// reacomodados entre casilleros. Las sub-divisiones internas (estantes/cajones)
// se editan 100% in-place (renombrar al clic, arrastrar para reacomodar y
// estirar con tirador elástico) y una celda VACÍA muestra "➕" para fundar un
// sub-contenedor en caliente bajo la misma regla relacional del Drop
// (parent_contenedor del mueble + coordenadas F·C). Persistencia multi-tenant
// estricta (JWT + X-Estok-Id) con PUTs/POSTs asincrónicos de coordenadas enteras.
// =============================================================================

import { getAuthHeaders, API_BASE_URL, normalizarUrlApi } from '../services/auth';
// Contrato ÚNICO del payload de arrastre: id REAL + tipo_entidad explícito.
import { publicarArrastre, tipoEntidadDeContenedor } from './arrastreEntidad';
import { toast, columnasDeFilaInterna, filasInternasDe } from './mapaJerarquico';
import type { UbicacionPlano } from './mapaJerarquico';
import { conectarLienzoElastico } from './plantaUnicaInteractivo';
import { adaptadorContenedores } from './lienzoElastico';
import type { ItemElastico, ItemNuevoEspacial } from './lienzoElastico';
// ASISTENTE VISUAL DE PLANTILLAS 2D (Nivel 3 · Mueble / Subdivisiones).
import { abrirGeneradorVisualEspacial } from '../components/GeneradorVisualEspacial';
import { itemNuevoDesdeElemento } from './generadorVisualEspacial/presetsEspaciales';
import { conectarLienzoHabitacionVacia } from './visorContenedorGrandeVacio';
import type { MuebleVisor, SubContVisor, SubObjVisor } from './visorContenedorGrandeHtml';
import { visorContenidoGrandeHtml } from './visorContenedorGrandeHtml';
import { esCajaMovil, esHabitacionLimbo } from './taxonomiaContenedor';
// UI OPTIMISTA DEL DROP: al guardar un bulto DENTRO de una división/estante se
// anota su padre en el overlay de la canasta y ésta repinta al instante (la caja
// sale de «Cajas sueltas» sin esperar la respuesta del PUT). Rollback si falla.
import {
  olvidarAsignacionLocal,
  registrarAsignacionLocal,
} from './bandejaAsignacionLocal';
// Freno ÚNICO de edición de espacio y viewport congelado (scroll + foco + caret):
// no repintar el interior mientras se edita un nombre, se arrastra/estira una
// pieza o hay un PUT diferido en vuelo.
import { conservarViewport, hayEdicionEspacioActiva } from './edicionEspacioActiva';
import {
  ADVERTENCIA_ELIMINAR_DIVISION,
  agregarDivisionEnFila,
  eliminarDivisionDeFilaEnGrid,
  fijarColumnasFila,
  liberarObjetoDeCasillero,
} from './visorContenedorGrandeAcciones';
import type { ItemADesplazar } from './visorContenedorGrandeAcciones';
// FILTRO POR DIVISIÓN del listado de objetos del mueble (columna + selector).
import { conectarFiltroDivision } from './visorMuebleDivisionFiltro';
// REGLA ANTI-DUPLICACIÓN DE MAPAS 2D: rol de ancla del cuadrante secundario.
import { enRolAncla } from './mapa/portales/antiDuplicadoMapas';

let roomActual: UbicacionPlano | null = null;
let muebles: MuebleVisor[] = [];
/**
 * Catálogo NAVEGABLE del Nivel 3: muebles raíz de la habitación MÁS las
 * estructuras anidadas con divisiones propias. Es el catálogo con el que se
 * resuelve el detalle activo, habilitando la recursión (estante dentro de
 * estante) sin alterar el listado general del Nivel 2.
 */
let piezas: MuebleVisor[] = [];
/** Contenedores RAÍZ de la habitación (alimentan el lienzo elástico vacío). */
let raices: ItemElastico[] = [];
let subContenedores: SubContVisor[] = [];
let subObjetos: SubObjVisor[] = [];
let rootEl: HTMLElement | null = null;
/** Mueble cuya ficha/distribución interna se inspecciona (ESCENA 3, en caliente). */
let muebleActivoId: string | null = null;
/**
 * NODO PADRE que dibuja el cuadrante IZQUIERDO cuando este visor oficia de ANCLA
 * (`#visorContenedorGrande` reubicado en `#contenidoPanelIzquierdo`).
 *
 * Es el ÚNICO id que la columna izquierda puede pintar: la navegación
 * (`estok:mueble-seleccionado`) y el latido de cambios JAMÁS lo reemplazan por
 * el nodo ACTIVO —ese plano vive únicamente en la columna central—. Sin esta
 * guarda el cuadrante izquierdo terminaba clonando el plano del contenedor
 * activo (los dos cuadrantes espejados). `null` = vista general del cuarto.
 */
let anclaId: string | null = null;
/** Throttle del aviso «casillero lleno» (el dragover dispara en ráfaga). */
let ultimoAvisoCasilleroLleno = 0;

// =============================================================================
// HELPERS
// =============================================================================

async function fetchTodos(url: string): Promise<Record<string, unknown>[]> {
  const todos: Record<string, unknown>[] = [];
  let nextUrl: string | null = url;
  while (nextUrl) {
    const res = await fetch(nextUrl, { headers: getAuthHeaders() });
    if (res.status === 401) {
      window.location.href = '/login';
      return todos;
    }
    if (!res.ok) return todos;
    const data = await res.json();
    todos.push(...(data.results || data));
    nextUrl = normalizarUrlApi(data.next);
  }
  return todos;
}

/** Aviso en pantalla (throttled) cuando se intenta soltar en un casillero lleno. */
function avisarCasilleroLleno(): void {
  const ahora = Date.now();
  if (ahora - ultimoAvisoCasilleroLleno < 1500) return;
  ultimoAvisoCasilleroLleno = ahora;
  toast('🔒 Este casillero está marcado como LLENO. Desmarcá «Lleno» en su esquina para liberar la capacidad.');
}

/**
 * ¿El visor está montado en el CUADRANTE IZQUIERDO (contexto del nivel padre)?
 *
 * Se resuelve por el ROL que declara la cascada (`data-rol-ancla`, escrito por
 * `pintarAncla`) y, como refuerzo, por la posición REAL del host: la física de
 * pantalla (`lib/mapa/portales/fisicaPantallaPortales.ts`) MUEVE este mismo host
 * entre columnas sin re-inicializarlo. En la izquierda el visor es el ANCLA y
 * dibuja el plano del nivel superior, NUNCA el del nodo activo.
 */
function enModoAncla(): boolean {
  return enRolAncla(rootEl);
}

/**
 * Id que corresponde pintar en este render:
 *   · cuadrante IZQUIERDO (ancla) → el PADRE recibido por `pintarAncla`;
 *   · resto (visor histórico)     → el mueble inspeccionado en caliente.
 */
function idARenderizar(): string | null {
  return enModoAncla() ? anclaId : muebleActivoId;
}

// =============================================================================
// CARGA DE LA HABITACIÓN ACTIVA
// =============================================================================

async function cargar(): Promise<void> {
  if (!rootEl) return;
  if (!roomActual) {
    muebles = [];
    piezas = [];
    subContenedores = [];
    subObjetos = [];
    raices = [];
    muebleActivoId = null;
    render();
    return;
  }
  const [contData, objData] = await Promise.all([
    fetchTodos(`${API_BASE_URL}/contenedores/?ubicacion=${roomActual.id}&page_size=1000`),
    fetchTodos(`${API_BASE_URL}/objetos/?ubicacion=${roomActual.id}&page_size=1000`),
  ]);

  const conts = (contData as Record<string, unknown>[]).filter(
    // FILTRO ESTRICTO DE LA VISTA DEL CONTENEDOR (equivale a
    // `perteneceAlContenedor` sobre el payload crudo): una pieza alojada en la
    // habitación VIRTUAL «En Tránsito» NO se dibuja dentro de ningún contenedor
    // ni como raíz del cuarto. Es la guarda que impide que una caja sacada a
    // «📦 En tránsito» siga apareciendo adentro de su estante de origen.
    (c) => !esHabitacionLimbo(c.ubicacion_nombre != null ? String(c.ubicacion_nombre) : null),
  );
  /** Raíz navegable: mueble/estructura de la habitación con divisiones o inmueble fijo. */
  const esNavegable = (c: Record<string, unknown>): boolean =>
    (Number(c.subcontenedores_count) || 0) > 0 || Boolean(c.es_inmueble);
  const mapearPieza = (c: Record<string, unknown>): MuebleVisor => ({
    id: String(c.id),
    nombre: String(c.nombre || 'Mueble'),
    parent_contenedor: c.parent_contenedor != null ? String(c.parent_contenedor) : null,
    es_inmueble: Boolean(c.es_inmueble),
    grid_filas: c.grid_filas != null ? Number(c.grid_filas) : null,
    grid_columnas: c.grid_columnas != null ? Number(c.grid_columnas) : null,
    grid_filas_config: Array.isArray(c.grid_filas_config) ? (c.grid_filas_config as number[]) : null,
    subcontenedores_count: Number(c.subcontenedores_count) || 0,
    objetos_count: Number(c.objetos_count) || 0,
  });

  // LISTADO GENERAL (Nivel 2): muebles/estructuras RAÍZ de la habitación.
  muebles = conts.filter((c) => !c.parent_contenedor && esNavegable(c)).map(mapearPieza);
  // CATÁLOGO NAVEGABLE (Nivel 3): + estructuras ANIDADAS con divisiones propias,
  // para poder descender de forma recursiva dentro de un estante/cajón interno.
  piezas = conts.filter(esNavegable).map(mapearPieza);

  subContenedores = conts
    .filter((c) => c.parent_contenedor)
    .map((c) => ({
      id: String(c.id),
      nombre: String(c.nombre || 'Contenedor'),
      parent_contenedor: c.parent_contenedor != null ? String(c.parent_contenedor) : null,
      parent_grid_row: c.parent_grid_row != null ? Number(c.parent_grid_row) : null,
      parent_grid_col: c.parent_grid_col != null ? Number(c.parent_grid_col) : null,
      tipo: c.tipo != null ? String(c.tipo) : null,
      es_inmueble: Boolean(c.es_inmueble),
      // Lote 25: declaración explícita de movilidad (icono del plano 2D).
      declarado_movible: c.declarado_movible === true,
      espacio_lleno: Boolean(c.espacio_lleno),
      en_transito_interno: Boolean(c.en_transito_interno),
      subcontenedores_count: Number(c.subcontenedores_count) || 0,
      ui_left: c.ui_left != null ? String(c.ui_left) : null,
      ui_top: c.ui_top != null ? String(c.ui_top) : null,
      ui_width: c.ui_width != null ? String(c.ui_width) : null,
      ui_height: c.ui_height != null ? String(c.ui_height) : null,
      fusion_grupo: c.fusion_grupo != null ? String(c.fusion_grupo) : null,
    }));

  subObjetos = (objData as Record<string, unknown>[])
    .filter(
      (o) =>
        !o.deleted_at &&
        o.contenedor &&
        // Mismo filtro estricto: un objeto en tránsito (limbo de mudanza) no se
        // dibuja dentro del mueble aunque conserve un `contenedor` residual.
        !esHabitacionLimbo(o.ubicacion_nombre != null ? String(o.ubicacion_nombre) : null),
    )
    .map((o) => ({
      id: String(o.id),
      nombre: String(o.nombre || 'Objeto'),
      contenedor: o.contenedor != null ? String(o.contenedor) : null,
      parent_grid_row: o.parent_grid_row != null ? Number(o.parent_grid_row) : null,
      parent_grid_col: o.parent_grid_col != null ? Number(o.parent_grid_col) : null,
      en_transito_interno: Boolean(o.en_transito_interno),
      // CATEGORÍA: resuelve el ícono cuando el objeto no tiene foto.
      categoria_nombre: o.categoria_nombre != null ? String(o.categoria_nombre) : null,
      categoria_slug: o.categoria_slug != null ? String(o.categoria_slug) : null,
      // MINIFOTO: foto real del objeto ('' = se dibuja el ícono de su categoría).
      foto: o.foto_principal != null
        ? String(o.foto_principal)
        : o.foto != null
          ? String(o.foto)
          : null,
    }));

  // RAÍCES de la habitación: TODOS los contenedores sin padre. Alimentan el
  // lienzo elástico del estado vacío (nunca deja el panel derecho en blanco).
  raices = conts
    .filter((c) => !c.parent_contenedor)
    .map((c) => ({
      id: String(c.id),
      nombre: String(c.nombre || 'Mueble'),
      ui_left: c.ui_left != null ? String(c.ui_left) : null,
      ui_top: c.ui_top != null ? String(c.ui_top) : null,
      ui_width: c.ui_width != null ? String(c.ui_width) : null,
      ui_height: c.ui_height != null ? String(c.ui_height) : null,
      // Lote 25: declaración explícita de movilidad (icono del plano 2D).
      declarado_movible: c.declarado_movible === true,
      fusion_grupo: c.fusion_grupo != null ? String(c.fusion_grupo) : null,
    }));

  // Si la pieza inspeccionada desapareció (borrada en otra vista), se vuelve
  // al listado general sin romper la ESCENA 3. Se valida contra el catálogo
  // navegable para que una estructura anidada (recursión) no se descarte.
  if (muebleActivoId && !piezas.some((m) => m.id === muebleActivoId)) {
    muebleActivoId = null;
  }
  // Misma validación para el ANCLA del cuadrante izquierdo: si el padre dejó de
  // existir en el padrón del cuarto, la izquierda cae a la vista general antes
  // que pintar un nodo fantasma.
  if (anclaId && !piezas.some((m) => m.id === anclaId)) {
    anclaId = null;
  }
  // VIEWPORT CONGELADO: el refresco asíncrono repinta por `innerHTML`; se
  // conservan scroll, foco y caret para que el editor no "salte" al terminar.
  conservarViewport(render);
}

// =============================================================================
// RENDER
// =============================================================================

function render(): void {
  if (!rootEl) return;
  // Purga en caliente del panel derecho: cada render (conmutación de mueble,
  // alta/baja de división, refresh externo) redibuja la ficha del mueble activo
  // o el listado general sin recargar la página.
  //
  // COLUMNA IZQUIERDA (ancla): se pinta SIEMPRE el nodo padre (`anclaId`) y
  // nunca el activo, para que el cuadrante izquierdo no espeje la columna
  // central. Sin padre asignado se dibuja la vista general del cuarto.
  rootEl.innerHTML = visorContenidoGrandeHtml({
    room: roomActual,
    muebles,
    piezas,
    subContenedores,
    subObjetos,
    muebleActivoId: idARenderizar(),
    raices,
  });
  enlazar();
}

// NOTA (Lote 21): se ELIMINÓ la auto-activación del Modo Edición al entrar en
// una habitación vacía. El lienzo arranca SIEMPRE en modo PASIVO de NAVEGACIÓN
// (el clic navega por portales); el modo edición sólo se conmuta si el operador
// pulsa «✏️ Editar» de forma voluntaria y explícita. La autoridad del reset por
// salto de nivel vive en portalesAlmacenamiento.transicionar().

// =============================================================================
// EVENTOS (DnD entre casilleros + fundación "➕" en celdas vacías)
// =============================================================================

function enlazar(): void {
  if (!rootEl) return;

  // Drop Zones de casillero de mueble. Desde la remoción de la ocupación
  // estricta, la celda acumula MÚLTIPLES cajas/objetos en el mismo F·C: el drop
  // ya NO pregunta si hay algo en la celda (no existe «casillero ocupado»).
  // La ÚNICA excepción es la clausura manual «🔒 Lleno» (data-mueble-celda-llena):
  // con el espacio lleno los eventos dragover/ondrop quedan deshabilitados y
  // cualquier intento de arrastre rebota con un aviso claro en pantalla.
  rootEl.querySelectorAll<HTMLElement>('[data-mueble-celda]').forEach((celda) => {
    const muebleId = celda.dataset.muebleId;
    const r = Number(celda.dataset.muebleRow);
    const c = Number(celda.dataset.muebleCol);
    if (!muebleId || !r || !c) return;
    celda.addEventListener('dragover', (e) => {
      const de = e as DragEvent;
      // REGLA DE CLAUSURA: celda «LLENA» → NO se previene el default, así el
      // navegador muestra el cursor de drop no permitido y el evento drop nunca
      // se dispara. Se avisa en pantalla con throttle para no spamear toasts.
      if (celda.dataset.muebleCeldaLlena === '1') {
        if (de.dataTransfer) de.dataTransfer.dropEffect = 'none';
        avisarCasilleroLleno();
        return;
      }
      e.preventDefault();
      if (de.dataTransfer) de.dataTransfer.dropEffect = 'move';
      celda.classList.add('mueble-celda-dnd-activo');
    });
    celda.addEventListener('dragleave', () => celda.classList.remove('mueble-celda-dnd-activo'));
    celda.addEventListener('drop', (e) => {
      const de = e as DragEvent;
      e.preventDefault();
      celda.classList.remove('mueble-celda-dnd-activo');
      if (celda.dataset.muebleCeldaLlena === '1') {
        toast('🔒 Este casillero está marcado como LLENO. Desmarcá «Lleno» en su esquina para liberar la capacidad.');
        return;
      }
      const contId = de.dataTransfer?.getData('application/x-estok-contenedor');
      const objId = de.dataTransfer?.getData('application/x-estok-objeto');
      if (contId) void asignarSubContenedor(contId, muebleId, r, c);
      else if (objId) void asignarObjetoAMueble(objId, muebleId, r, c);
    });
  });

  // Checkbox compacto «🔒 Lleno» de cada casillero/división del mueble: persiste
  // espacio_lleno vía PUT asíncrono hermético en los Contenedor(es) ocupante(s)
  // de la celda y re-renderiza la grilla con el estado real de la clausura.
  rootEl.querySelectorAll<HTMLInputElement>('[data-mueble-celda-lleno]').forEach((chk) => {
    chk.addEventListener('change', () => {
      const muebleId = chk.dataset.muebleId;
      const r = Number(chk.dataset.muebleRow);
      const c = Number(chk.dataset.muebleCol);
      if (!muebleId || !r || !c) return;
      chk.disabled = true;
      void persistirEspacioLleno(muebleId, r, c, chk.checked).then(() => {
        // Re-render con la fuente de verdad: si el PUT confirmó, la celda aparece
        // clausurada/liberada; si falló, la casilla vuelve a su estado anterior.
        render();
      });
    });
  });

  // Fundación en caliente de sub-divisiones: el "➕" de una celda VACÍA crea un
  // estante/cajón bajo la MISMA regla relacional del Drop (parent_contenedor del
  // mueble + coordenadas F·C exactas) sin pasar por la bandeja.
  rootEl.querySelectorAll<HTMLButtonElement>('[data-mueble-celda-crear]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (btn.dataset.creando === '1') return;
      const muebleId = btn.dataset.muebleId;
      const r = Number(btn.dataset.muebleRow);
      const c = Number(btn.dataset.muebleCol);
      if (!muebleId || !r || !c) return;
      btn.dataset.creando = '1';
      btn.textContent = '⏳';
      btn.disabled = true;
      void crearSubContenedorEnCelda(muebleId, r, c).then((ok) => {
        if (!ok) {
          delete btn.dataset.creando;
          btn.disabled = false;
          btn.textContent = '➕';
        }
      });
    });
  });

  // Conmutación EN CALIENTE del mueble inspeccionado (ESCENA 3): cada tarjeta
  // del listado ofrece «🔍 Abrir ficha», los chips del detalle conmutan de mueble
  // al instante (Ropero → Cama Cucheta, etc.) y «← Ver todos los muebles»
  // regresa al listado general. El clic sobre un mueble del Visor de Habitación
  // (panel izquierdo) llega por el evento estok:mueble-seleccionado.
  rootEl.querySelectorAll<HTMLElement>('[data-mueble-abrir], [data-mueble-chip]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      const id = btn.dataset.muebleAbrir ?? btn.dataset.muebleChip;
      if (id) activarMueble(id);
    });
  });
  rootEl.querySelector<HTMLElement>('[data-mueble-atras]')?.addEventListener('click', () => {
    activarMueble(null);
  });

  // FILTRO POR DIVISIÓN del listado «📦 Objetos guardados»: el selector de la
  // barra y el clic sobre una división del lienzo dejan a la vista sólo los
  // objetos de ese compartimento (incluidas sus sub-divisiones). El estado se
  // reinicia solo al conmutar de mueble.
  conectarFiltroDivision(rootEl, muebleActivoId ?? '');

  // Botón flotante verde «+» (extremo derecho de cada fila): suma una nueva
  // división/columna vacía a esa línea específica y la registra con POST.
  rootEl.querySelectorAll<HTMLButtonElement>('[data-mueble-fila-agregar]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (btn.dataset.creando === '1') return;
      const muebleId = btn.dataset.muebleId;
      const fila = Number(btn.dataset.muebleRow);
      if (!muebleId || !fila) return;
      btn.dataset.creando = '1';
      btn.disabled = true;
      void agregarDivisionAMueble(muebleId, fila).finally(() => {
        delete btn.dataset.creando;
        btn.disabled = false;
      });
    });
  });

  // Botón circular rojo «−» del extremo derecho de cada fila (solo visible cuando
  // la fila tiene más de 1 columna): actúa sobre la ÚLTIMA división/columna de esa
  // línea. Frena el flujo con la advertencia unificada y, tras confirmar, resta -1
  // al contador de columnas, remueve el rectángulo del DOM y persiste con PUT.
  rootEl.querySelectorAll<HTMLButtonElement>('[data-mueble-fila-quitar]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      const muebleId = btn.dataset.muebleId;
      const fila = Number(btn.dataset.muebleRow);
      if (!muebleId || !fila) return;
      void quitarUltimaColumnaDeFila(muebleId, fila);
    });
  });

  // Reacomodo/extracción de sub-contenedores dentro del mueble.
  rootEl.querySelectorAll<HTMLElement>('[data-mueble-sub-dnd]').forEach((el) => {
    el.addEventListener('dragstart', (e) => {
      const de = e as DragEvent;
      const id = el.dataset.muebleSubDnd;
      if (!id) {
        de.preventDefault();
        return;
      }
      const dato = subContenedores.find((x) => x.id === id);
      if (dato?.es_inmueble) {
        toast('📌 Este sub-contenedor es un mueble inmueble fijo.');
        de.preventDefault();
        return;
      }
      // PAYLOAD EXPLÍCITO: id real de la pieza + tipología (bulto móvil o
      // arquitectura). Sin burbujeo: la ficha vive dentro del mueble.
      publicarArrastre(de, {
        id,
        tipoEntidad: tipoEntidadDeContenedor(dato),
        origen: 'visor',
      });
      de.stopPropagation();
      el.classList.add('opacity-50');
    });
    el.addEventListener('dragend', () => el.classList.remove('opacity-50'));
  });

  // Reacomodo/extracción de objetos dentro del mueble.
  rootEl.querySelectorAll<HTMLElement>('[data-mueble-obj-dnd]').forEach((el) => {
    el.addEventListener('dragstart', (e) => {
      const de = e as DragEvent;
      const id = el.dataset.muebleObjDnd;
      if (!id) {
        de.preventDefault();
        return;
      }
      // PAYLOAD EXPLÍCITO: id real del objeto + `tipo_entidad: 'objeto'`.
      publicarArrastre(de, { id, tipoEntidad: 'objeto', origen: 'visor' });
      de.stopPropagation();
      el.classList.add('opacity-50');
    });
    el.addEventListener('dragend', () => el.classList.remove('opacity-50'));
  });

  // =========================================================================
  // LIENZO 2D ELÁSTICO UNIFICADO (Nivel 3/4): los estantes/cajones del mueble
  // son rectángulos libres fusionables (motor compartido con Planta Única).
  // =========================================================================
  conectarLienzosElasticos();
  // Habitación SIN muebles: el panel derecho monta el editor elástico vacío.
  conectarLienzoHabitacionVacia({ scope: rootEl, raices: () => raices, room: () => roomActual });
}

/** Conecta el motor 2D elástico a cada lienzo de mueble renderizado. */
function conectarLienzosElasticos(): void {
  if (!rootEl) return;
  rootEl.querySelectorAll<HTMLElement>('[data-lienzo-elastico]').forEach((scope) => {
    const card = scope.closest<HTMLElement>('[data-mueble-card]');
    const muebleId = card?.dataset.muebleCard ?? '';
    if (!muebleId) return;
    conectarLienzoElastico({
      scope,
      rooms: () =>
        subContenedores.map((x) => ({
          id: x.id,
          nombre: x.nombre,
          ui_left: x.ui_left,
          ui_top: x.ui_top,
          ui_width: x.ui_width,
          ui_height: x.ui_height,
          fusion_grupo: x.fusion_grupo,
        })),
      adaptador: adaptadorContenedores(),
      notificarCambios: () => window.dispatchEvent(new CustomEvent('estok:espacios-cambiados')),
      crearItem: (nuevo) => crearEstanteEnMueble(muebleId, nuevo),
      // ASISTENTE VISUAL (Nivel 3) — ACCIÓN SECUNDARIA «🗂️ Usar plantilla»: abre
      // las 4 estructuras de cajones/estantes/barrales/maleteros. El botón
      // principal «➕ Crear Espacio» crea el estante suelto de inmediato.
      abrirGenerador: () => {
        const mueble = muebles.find((m) => m.id === muebleId);
        const estantes = subContenedores.filter(
          (x) => x.parent_contenedor === muebleId,
        ).length;
        abrirGeneradorVisualEspacial({
          nivel: 3,
          contexto: {
            titulo: `Estructura de «${mueble?.nombre ?? 'el mueble'}»`,
            descripcion:
              'Probá 4 combinaciones de cajones, estantes, barrales y maleteros para este mueble.',
          },
          configuracionInicial: { estantes: Math.max(3, estantes) },
          crearElemento: (elemento) =>
            crearEstanteEnMueble(muebleId, itemNuevoDesdeElemento(elemento)),
          crearEnBlanco: () => crearEstanteEnMueble(muebleId),
          alInsertar: () => window.dispatchEvent(new CustomEvent('estok:espacios-cambiados')),
        });
      },
    });
    const lienzo = scope.querySelector<HTMLElement>('[data-lienzo-pu]');
    if (lienzo) enlazarDropPadre(lienzo, muebleId);
  });
}

/**
 * DIVISIÓN/ESTANTE RECEPTOR del Drop: si el puntero soltó sobre el rectángulo
 * elástico de una división (`data-inplace-card`), el destino es ESA división;
 * si soltó en el vacío del lienzo, el destino es el mueble completo. Así una
 * caja puede guardarse DENTRO del estante elegido sin crear ninguna división.
 */
function destinoDropDe(de: DragEvent, muebleId: string): string {
  const zona = (de.target as HTMLElement | null)?.closest<HTMLElement>('[data-inplace-card]');
  const id = zona?.dataset.id;
  return id && id !== muebleId ? id : muebleId;
}

/** Drop Zone del lienzo completo: anida el elemento soltado dentro del mueble. */
function enlazarDropPadre(lienzo: HTMLElement, muebleId: string): void {
  lienzo.addEventListener('dragover', (e) => {
    const de = e as DragEvent;
    e.preventDefault();
    if (de.dataTransfer) de.dataTransfer.dropEffect = 'move';
    lienzo.classList.add('lienzo-elastico-drop-activo');
  });
  lienzo.addEventListener('dragleave', () => lienzo.classList.remove('lienzo-elastico-drop-activo'));
  lienzo.addEventListener('drop', (e) => {
    const de = e as DragEvent;
    e.preventDefault();
    lienzo.classList.remove('lienzo-elastico-drop-activo');
    const contId = de.dataTransfer?.getData('application/x-estok-contenedor');
    const objId = de.dataTransfer?.getData('application/x-estok-objeto');
    // DESTINO FINO vs. CUERPO GENERAL DEL MUEBLE:
    //   · Sobre el rectángulo de una división/estante (data-inplace-card) el
    //     elemento se guarda DENTRO de esa división (estante explícito).
    //   · Sobre la zona gris perimetral del mueble (cuerpo general, sin estante
    //     elegido) se envía SIN coordenadas F·C: el backend lo marca
    //     «En Tránsito Interno» dentro del mueble raíz (regla del evento onDrop).
    const destino = destinoDropDe(de, muebleId);
    const enCuerpoGeneral = destino === muebleId;
    const fila = enCuerpoGeneral ? null : 1;
    const col = enCuerpoGeneral ? null : 1;
    if (contId) void asignarSubContenedor(contId, destino, fila, col);
    else if (objId) void asignarObjetoAMueble(objId, destino, fila, col);
  });
}

/** Crea un estante/cajón nuevo dentro del mueble (rectángulo libre, sin grilla). */
async function crearEstanteEnMueble(
  muebleId: string,
  nuevo?: ItemNuevoEspacial,
): Promise<boolean> {
  if (!roomActual) return false;
  const mueble = muebles.find((m) => m.id === muebleId);
  const n = subContenedores.filter((x) => x.parent_contenedor === muebleId).length;
  const nombre = nuevo?.nombre.trim() || `Estante ${n + 1}`;
  try {
    const res = await fetch(`${API_BASE_URL}/contenedores/`, {
      method: 'POST',
      headers: { ...getAuthHeaders(), 'Content-Type': 'application/json' },
      body: JSON.stringify({
        nombre,
        descripcion: '',
        ubicacion: roomActual.id,
        parent_contenedor: muebleId,
        ui_left: nuevo?.ui_left ?? `${6 + (n % 5) * 12}%`,
        ui_top: nuevo?.ui_top ?? `${8 + (n % 4) * 16}%`,
        ui_width: nuevo?.ui_width ?? '28%',
        ui_height: nuevo?.ui_height ?? '24%',
        es_inmueble: false,
      }),
    });
    if (res.status === 401) {
      window.location.href = '/login';
      return false;
    }
    if (res.ok) {
      // Las altas de una PLANTILLA se notifican UNA sola vez al terminar el lote
      // (Generador Visual → alInsertar); el alta manual avisa al instante.
      if (!nuevo) {
        toast(`✅ «${nombre}» fundado en «${mueble?.nombre || 'el mueble'}».`);
        window.dispatchEvent(new CustomEvent('estok:espacios-cambiados'));
      }
      return true;
    }
    const err = await res.json().catch(() => ({}));
    toast('❌ ' + (err?.detail || err?.error || 'No se pudo fundar el estante.'));
    return false;
  } catch {
    toast('❌ Error de conexión al fundar el estante.');
    return false;
  }
}

// =============================================================================
// FUNDACIÓN EN CALIENTE DE SUB-DIVISIONES (POST /api/contenedores/)
// Crea un estante/cajón dentro de una celda VACÍA del mueble bajo la MISMA
// regla relacional del Drop: parent_contenedor = mueble, ubicacion de la
// habitación y parent_grid_row/col = celda exacta. El sub-contenedor nace con
// es_inmueble=False (mudable con su mueble) y luego se renombra/dimensiona
// in-place con los motores de la recursión.
// =============================================================================

async function crearSubContenedorEnCelda(muebleId: string, r: number, c: number): Promise<boolean> {
  if (!roomActual) return false;
  const filaEntera = Math.floor(Number(r));
  const colEntera = Math.floor(Number(c));
  if (!filaEntera || !colEntera) return false;

  const mueble = muebles.find((m) => m.id === muebleId);
  const nombre = `Estante F${filaEntera}·C${colEntera}`;
  try {
    const res = await fetch(`${API_BASE_URL}/contenedores/`, {
      method: 'POST',
      headers: { ...getAuthHeaders(), 'Content-Type': 'application/json' },
      body: JSON.stringify({
        nombre,
        descripcion: '',
        ubicacion: roomActual.id,
        parent_contenedor: muebleId,
        parent_grid_row: filaEntera,
        parent_grid_col: colEntera,
        es_inmueble: false,
      }),
    });
    if (res.status === 401) {
      window.location.href = '/login';
      return false;
    }
    if (res.ok) {
      toast(`✅ «${nombre}» fundado en «${mueble?.nombre || 'el mueble'}». Clic en el nombre para renombrarlo en caliente.`);
      window.dispatchEvent(new CustomEvent('estok:espacios-cambiados'));
      return true;
    }
    const err = await res.json().catch(() => ({}));
    toast('❌ ' + (err?.detail || err?.error || 'No se pudo fundar la sub-división.'));
    return false;
  } catch {
    toast('❌ Error de conexión al fundar la sub-división.');
    return false;
  }
}

// =============================================================================
// PERSISTENCIA (PUT multi-tenant con coordenadas enteras)
// =============================================================================

async function asignarSubContenedor(
  id: string,
  padreId: string,
  r: number | null,
  c: number | null,
): Promise<void> {
  if (!roomActual) return;
  const dato = subContenedores.find((x) => x.id === id);
  if (dato && (dato.subcontenedores_count || 0) > 0) {
    toast('⚠️ Un mueble con sub-contenedores no puede anidarse dentro de otro mueble.');
    return;
  }
  // =====================================================================
  // EXCLUSIVIDAD DE DIVISIONES (contenido vs estructura) — espejo del
  // backend (ContenedorViewSet.perform_update):
  // una CAJA móvil que se suelta dentro de un mueble o de una de sus
  // divisiones/estantes es CONTENIDO guardado, jamás una división de la
  // cuadrícula del mueble. Se DESCARTAN taxativamente las coordenadas F·C
  // (el destino es la división/estante seleccionado) para no alterar la
  // estructura del mueble ni el resaltado del minimapa. La caja conserva
  // tipo='CAJA' y es_inmueble=False.
  // =====================================================================
  const esContenido = esCajaMovil(dato);
  // Una CAJA móvil es CONTENIDO (jamás coordenadas de casillero). Y un Drop en
  // el CUERPO GENERAL (r/c nulos) viaja SIN F·C para que el backend resuelva
  // «En Tránsito Interno» sobre el mueble anfitrión con divisiones.
  const filaEntera = esContenido || r == null ? null : Math.floor(Number(r));
  const colEntera = esContenido || c == null ? null : Math.floor(Number(c));
  // UI OPTIMISTA: la pieza ya tiene contenedor padre, así que la canasta la saca
  // de «Cajas sueltas» en el acto (con «Mostrar todas las cajas» tildado sigue
  // visible como parte del inventario). Se revierte si el PUT no confirma.
  registrarAsignacionLocal({ id, tipoEntidad: 'caja', destinoId: padreId });
  try {
    const res = await fetch(`${API_BASE_URL}/contenedores/${id}/`, {
      method: 'PUT',
      headers: { ...getAuthHeaders(), 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ubicacion: roomActual.id,
        parent_contenedor: padreId,
        parent_grid_row: filaEntera,
        parent_grid_col: colEntera,
        // La bandera «espacio_lleno» describe el ESPACIO físico de la celda, no
        // la caja: al reacomodar una caja en otra celda, la clausura no viaja con
        // ella (la celda de origen conserva el flag si quedan ocupantes marcados).
        espacio_lleno: false,
      }),
    });
    if (res.status === 401) {
      window.location.href = '/login';
      return;
    }
    if (res.ok) {
      toast(esContenido
        ? '✅ Caja móvil guardada como CONTENIDO dentro de la división: la cuadrícula del mueble no se alteró.'
        : '✅ Contenedor acomodado en el casillero del mueble.');
      window.dispatchEvent(new CustomEvent('estok:espacios-cambiados'));
    } else {
      const err = await res.json().catch(() => ({}));
      toast('❌ ' + (err?.detail || err?.error || 'No se pudo acomodar el contenedor.'));
      // ROLLBACK: sin persistencia la caja sigue suelta → vuelve a la columna.
      olvidarAsignacionLocal({ id, tipoEntidad: 'caja' });
    }
  } catch {
    toast('❌ Error de conexión al acomodar el contenedor.');
    olvidarAsignacionLocal({ id, tipoEntidad: 'caja' });
  }
}

async function asignarObjetoAMueble(
  id: string,
  muebleId: string,
  r: number | null,
  c: number | null,
): Promise<void> {
  if (!roomActual) return;
  // Drop en el CUERPO GENERAL del mueble (r/c nulos): el objeto entra al mueble
  // raíz SIN F·C → el backend lo marca «En Tránsito Interno» (pendiente de
  // ubicación fina en un estante concreto).
  const enTransito = r == null || c == null;
  const filaEntera = enTransito ? null : Math.floor(Number(r));
  const colEntera = enTransito ? null : Math.floor(Number(c));
  // UI OPTIMISTA: el objeto ya vive dentro del mueble/estante, así que la
  // columna «🧸 Objetos» (alcance sólo sueltos) lo saca en el acto.
  registrarAsignacionLocal({ id, tipoEntidad: 'objeto', destinoId: muebleId });
  try {
    const res = await fetch(`${API_BASE_URL}/objetos/${id}/`, {
      method: 'PUT',
      headers: { ...getAuthHeaders(), 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contenedor: muebleId,
        ubicacion: roomActual.id,
        parent_grid_row: filaEntera,
        parent_grid_col: colEntera,
        // LIMPIEZA EXPLICITA DEL ESTADO "EN TRANSITO": con un estante/casillero
        // concreto el operador ya confirmo la ubicacion, asi que el objeto sale
        // del limbo en la misma transaccion (ObjetoSerializer.validate respeta
        // este False explicito). En el cuerpo general se omite a proposito: ahi
        // el backend SI debe marcar "En Transito Interno" (pendiente de estante).
        ...(enTransito ? {} : { en_transito_interno: false }),
      }),
    });
    if (res.status === 401) {
      window.location.href = '/login';
      return;
    }
    if (res.ok) {
      toast(enTransito
        ? '🔴 «En Tránsito Interno»: el objeto quedó dentro del mueble sin estante concreto. Abrilo para ubicarlo fino en un estante.'
        : '✅ Objeto acomodado en el casillero del mueble.');
      window.dispatchEvent(new CustomEvent('estok:espacios-cambiados'));
    } else {
      const err = await res.json().catch(() => ({}));
      toast('❌ ' + (err?.detail || err?.error || 'No se pudo acomodar el objeto.'));
      // ROLLBACK: sin persistencia el objeto sigue suelto → vuelve a la columna.
      olvidarAsignacionLocal({ id, tipoEntidad: 'objeto' });
    }
  } catch {
    toast('❌ Error de conexión al acomodar el objeto.');
    olvidarAsignacionLocal({ id, tipoEntidad: 'objeto' });
  }
}

// =============================================================================
// CHECKBOX «🔒 LLENO» — CLAUSURA MANUAL DEL CASILLERO (PUT espacio_lleno)
// =============================================================================

/**
 * Persiste la clausura manual del casillero F·C del mueble: escribe
 * espacio_lleno (true/false) vía PUT asíncrono hermético (JWT + X-Estok-Id) en
 * TODOS los Contenedores (cajas/divisiones/estantes) que cohabitan la celda,
 * porque la bandera vive en el modelo Contenedor (sub-divisiones/estantes).
 * - Con espacio_lleno=true la celda se pinta con opacidad sutil (opacity 0.7 +
 *   borde rojo) y los eventos dragover/ondrop quedan deshabilitados.
 * - Con false se restablece la capacidad ilimitada multi-elemento.
 * Si la celda no tiene ningún Contenedor ancla (vacía o solo con objetos
 * sueltos) no hay fila que persistir y se informa en pantalla.
 */
async function persistirEspacioLleno(muebleId: string, r: number, c: number, lleno: boolean): Promise<boolean> {
  const ocupantes = subContenedores.filter(
    (x) => x.parent_contenedor === muebleId && x.parent_grid_row === r && x.parent_grid_col === c,
  );
  if (!ocupantes.length) {
    toast('🔒 Para marcar «Lleno», este casillero debe contener al menos una caja o división (Contenedor).');
    return false;
  }
  try {
    const resultados = await Promise.all(
      ocupantes.map(async (item) => {
        const res = await fetch(`${API_BASE_URL}/contenedores/${item.id}/`, {
          method: 'PUT',
          headers: { ...getAuthHeaders(), 'Content-Type': 'application/json' },
          body: JSON.stringify({ espacio_lleno: lleno }),
        });
        return { ok: res.ok, status: res.status };
      }),
    );
    if (resultados.some((x) => x.status === 401)) {
      window.location.href = '/login';
      return false;
    }
    if (resultados.some((x) => !x.ok)) {
      toast('❌ No se pudo actualizar el estado «Lleno» del casillero.');
      return false;
    }
    // Espejo local de la persistencia: la grilla re-renderiza con la clausura.
    for (const item of ocupantes) item.espacio_lleno = lleno;
    if (lleno) toast('🔒 Casillero marcado como LLENO: no acepta más elementos hasta desmarcarlo.');
    else toast('🔓 Casillero liberado: vuelve a aceptar elementos por arrastre.');
    return true;
  } catch {
    toast('❌ Error de conexión al actualizar el estado del casillero.');
    return false;
  }
}

// =============================================================================
// CONMUTACIÓN EN CALIENTE + CONTROLES +/− DE SUB-DIVISIONES (ESCENA 3)
// =============================================================================

/**
 * Activa el mueble a inspeccionar y sincroniza el resaltado del panel izquierdo.
 *
 * LA ACTIVACIÓN ES UN PORTAL DE NIVEL: se publica como `estok:mueble-seleccionado`
 * (único punto de entrada) para que la máquina de niveles
 * (portalesAlmacenamiento.ts) haga descender la cascada y el panel cambie
 * limpiamente de pantalla. El renderizado local corre en el listener de ese
 * mismo evento, de modo que nunca hay dos renders por una sola acción.
 */
function activarMueble(id: string | null): void {
  if (!roomActual) return;
  // 1) Resaltado del panel izquierdo (sincronización visual, sin render propio).
  window.dispatchEvent(new CustomEvent('estok:mueble-destacado', { detail: { id } }));
  // 2) PORTAL DE NIVEL: el visor re-renderiza su detalle en el listener de este
  // evento (un solo render) y la máquina de niveles desciende de pantalla.
  // `raices` aporta la geometría real (ui_*) de las piezas de la habitación, para
  // que el minimapa de orientación no deforme las proporciones.
  window.dispatchEvent(
    new CustomEvent('estok:mueble-seleccionado', { detail: { id, hermanos: raices } }),
  );
}

/** Reduce en el estado local la geometría de una fila (espejo del PUT servido). */
function colapsarFilaLocalmente(mueble: MuebleVisor, fila: number, columnasNuevas: number): void {
  const div = mueble as unknown as UbicacionPlano;
  const filas = filasInternasDe(div);
  const config: number[] = [];
  for (let i = 0; i < filas; i++) {
    config.push(i === fila - 1 ? columnasNuevas : columnasDeFilaInterna(div, i + 1));
  }
  const uniforme = config.every((v) => v === config[0]);
  mueble.grid_filas = filas;
  mueble.grid_columnas = uniforme ? columnasNuevas : Number(mueble.grid_columnas) || 3;
  mueble.grid_filas_config = uniforme ? null : config;
}

/** Borra la sub-división indicada: DELETE físico + contracción REAL de la columna.
 *  `yaAdvertido` evita repetir el cartel cuando el flujo proviene del botón «−»
 *  de fila (que ya mostró la advertencia una única vez). */
async function eliminarDivisionDeMueble(subId: string, yaAdvertido = false): Promise<void> {
  const sub = subContenedores.find((s) => s.id === subId);
  if (!sub) return;
  if (sub.es_inmueble) {
    toast('📌 Esta sub-división es un mueble inmueble fijo y no puede eliminarse.');
    return;
  }
  const fila = sub.parent_grid_row;
  const col = sub.parent_grid_col;
  const muebleId = sub.parent_contenedor;
  if (!fila || !col || !muebleId) return;
  const mueble = muebles.find((m) => m.id === muebleId);
  if (!mueble) return;
  if (!yaAdvertido && !window.confirm(ADVERTENCIA_ELIMINAR_DIVISION)) return;

  // Siblings (sub-divisiones u objetos directos) a la DERECHA de la columna
  // borrada: se desplazan una columna a la izquierda para que el layout se
  // re-acomode sin recuadros vacíos fantasma (la columna desaparece de verdad).
  const aDesplazar: ItemADesplazar[] = [
    ...subContenedores
      .filter(
        (s) =>
          s.id !== subId &&
          s.parent_contenedor === muebleId &&
          s.parent_grid_row === fila &&
          (s.parent_grid_col ?? 0) > col,
      )
      .map((s) => ({ tipo: 'contenedor' as const, id: s.id, col: s.parent_grid_col as number })),
    ...subObjetos
      .filter(
        (o) =>
          o.contenedor === muebleId &&
          o.parent_grid_row === fila &&
          (o.parent_grid_col ?? 0) > col,
      )
      .map((o) => ({ tipo: 'objeto' as const, id: o.id, col: o.parent_grid_col as number })),
  ];

  const columnasAnterior = columnasDeFilaInterna(mueble as unknown as UbicacionPlano, fila);
  const ok = await eliminarDivisionDeFilaEnGrid({
    subId: sub.id,
    nombre: sub.nombre,
    mueble,
    fila,
    col,
    columnasAnterior,
    aDesplazar,
  });
  if (!ok) return;

  // Remoción física EN CALIENTE del recuadro: se purga la sub-división del
  // estado, sus hermanos se corren una columna a la izquierda y la fila pierde
  // una columna real. render() redibuja el loop sin el rectángulo vacío y
  // re-acomoda el ancho del mueble de forma transparente (sin recargar).
  subContenedores = subContenedores.filter((s) => s.id !== sub.id);
  for (const s of subContenedores) {
    if (
      s.parent_contenedor === muebleId &&
      s.parent_grid_row === fila &&
      (s.parent_grid_col ?? 0) > col
    ) {
      s.parent_grid_col = (s.parent_grid_col ?? 0) - 1;
    }
  }
  for (const o of subObjetos) {
    if (o.contenedor === muebleId && o.parent_grid_row === fila && (o.parent_grid_col ?? 0) > col) {
      o.parent_grid_col = (o.parent_grid_col ?? 0) - 1;
    }
  }
  const columnasNuevas = Math.max(1, columnasAnterior - 1);
  colapsarFilaLocalmente(mueble, fila, columnasNuevas);
  render();
  window.dispatchEvent(new CustomEvent('estok:espacios-cambiados'));
}

/**
 * Botón «−» circular del extremo derecho de una fila del Visor Contenedor Grande:
 * elimina la ÚLTIMA división/columna de esa línea.
 *   1. Frena el flujo y despliega la advertencia destructiva unificada.
 *   2. Tras confirmar, si la última columna aloja una estantería/sub-división la
 *      borra con DELETE asincrónico (su contenido queda sin ubicación); los
 *      objetos sueltos de esa columna se liberan a la bandeja de «por ubicar».
 *   3. Resta -1 al contador de columnas de la fila y persiste el nuevo diseño con
 *      un PUT asincrónico de grid_filas_config hermético al Estok activo.
 *   4. render() remueve físicamente el rectángulo del DOM al instante (sin
 *      espacios vacíos fantasma ni recarga de página).
 */
async function quitarUltimaColumnaDeFila(muebleId: string, fila: number): Promise<void> {
  const mueble = muebles.find((m) => m.id === muebleId);
  if (!mueble) return;
  const columnasAnterior = columnasDeFilaInterna(mueble as unknown as UbicacionPlano, fila);
  if (columnasAnterior <= 1) return;

  const ultimaCol = columnasAnterior;
  const subEnUltimaCol = subContenedores.find(
    (s) =>
      s.parent_contenedor === muebleId &&
      s.parent_grid_row === fila &&
      (s.parent_grid_col ?? 0) === ultimaCol,
  );
  // Una estantería inmueble fija no puede borrarse (el backend lo bloquea): se
  // avisa sin pasar por el cartel destructivo.
  if (subEnUltimaCol?.es_inmueble) {
    toast('📌 Esta sub-división es un mueble inmueble fijo y no puede eliminarse.');
    return;
  }

  // 1) Advertencia antes de cualquier mutación destructiva.
  if (!window.confirm(ADVERTENCIA_ELIMINAR_DIVISION)) return;

  // 2a) Hay una estantería/sub-división en la última columna: se borra con DELETE
  //     y la fila se contrae una columna (el flow existente persiste la geometría).
  if (subEnUltimaCol) {
    await eliminarDivisionDeMueble(subEnUltimaCol.id, true);
    return;
  }

  // 2b) La última columna no tiene estantería: los objetos sueltos que viven en
  //     ella se liberan a la bandeja de «por ubicar» (NO se borran).
  const objetosEnUltimaCol = subObjetos.filter(
    (o) =>
      o.contenedor === muebleId &&
      o.parent_grid_row === fila &&
      (o.parent_grid_col ?? 0) === ultimaCol,
  );
  for (const o of objetosEnUltimaCol) {
    const liberado = await liberarObjetoDeCasillero(o.id);
    if (!liberado) return;
    subObjetos = subObjetos.filter((x) => x.id !== o.id);
  }

  // 3) Contracción geométrica real: la fila pierde una columna (PUT asincrónico).
  const columnasNuevas = Math.max(1, columnasAnterior - 1);
  const ok = await fijarColumnasFila(mueble, fila, columnasNuevas);
  if (!ok) return;

  // 4) Remoción física en caliente del rectángulo vacío (sin recargar la página).
  colapsarFilaLocalmente(mueble, fila, columnasNuevas);
  render();
  window.dispatchEvent(new CustomEvent('estok:espacios-cambiados'));
}

/** «+» del extremo derecho de una fila: suma una división/columna vacía. */
async function agregarDivisionAMueble(muebleId: string, fila: number): Promise<boolean> {
  if (!roomActual) return false;
  const mueble = muebles.find((m) => m.id === muebleId);
  if (!mueble) return false;

  const colsDeFila = columnasDeFilaInterna(mueble as unknown as UbicacionPlano, fila);
  if (colsDeFila >= 12) {
    toast('⚠️ Esta fila ya alcanzó el máximo de 12 casilleros.');
    return false;
  }

  // Casilleros ya ocupados de la fila (sub-contenedores u objetos).
  const ocupados = new Set<number>();
  for (const s of subContenedores) {
    if (s.parent_contenedor === muebleId && s.parent_grid_row === fila && s.parent_grid_col) {
      ocupados.add(s.parent_grid_col);
    }
  }
  for (const o of subObjetos) {
    if (o.contenedor === muebleId && o.parent_grid_row === fila && o.parent_grid_col) {
      ocupados.add(o.parent_grid_col);
    }
  }

  // El botón «+» (extremo derecho de la fila) suma una división vacía a esa
  // línea específica: ocupa el primer casillero libre en orden de lectura; si la
  // fila está llena, se ensancha la geometría con una columna nueva al final.
  let colNueva = 0;
  for (let c = 1; c <= colsDeFila; c++) {
    if (!ocupados.has(c)) {
      colNueva = c;
      break;
    }
  }
  const requiereEnsanche = colNueva === 0;
  if (requiereEnsanche) colNueva = colsDeFila + 1;

  const ok = await agregarDivisionEnFila({
    mueble,
    roomId: roomActual.id,
    fila,
    colNueva,
    requiereEnsanche,
  });
  if (ok) window.dispatchEvent(new CustomEvent('estok:espacios-cambiados'));
  return ok;
}

// =============================================================================
// ENTRADA
// =============================================================================

export function initVisorContenedorGrande(opts: { contenedor?: HTMLElement | null }): void {
  rootEl = opts.contenedor ?? null;
  if (!rootEl) return;
  window.addEventListener('estok:habitacion-seleccionada', (e) => {
    const room = (e as CustomEvent<{ room: UbicacionPlano | null }>).detail?.room ?? null;
    roomActual = room;
    muebleActivoId = null;
    // Cambió el cuarto de referencia: el ancla se re-asigna en el acto por
    // `pintarAncla` (evento `estok:mueble-destacado`). Se limpia para no
    // arrastrar el padre del cuarto anterior.
    anclaId = null;
    void cargar();
  });
  // Clic sobre un mueble del "Visor de Habitación" (panel izquierdo de la
  // ESCENA 3): el panel derecho limpia su contenido anterior y abre EN CALIENTE
  // la ficha y la distribución interna del mueble recién seleccionado. El id se
  // conserva aunque la lista local todavía esté cargando (race de arranque):
  // cuando cargar() reciba los muebles, render() abrirá el detalle solicitado.
  window.addEventListener('estok:mueble-seleccionado', (e) => {
    // CUADRANTE IZQUIERDO (ancla): la navegación NO re-renderiza este host. Si
    // lo hiciera, el plano del nodo ACTIVO (recién seleccionado) aparecería en
    // las DOS columnas: el cuadrante espejado/redundante que la Ley 1 prohíbe.
    // La izquierda sólo cambia cuando la cascada publica un nuevo PADRE por
    // `estok:mueble-destacado`.
    if (enModoAncla()) return;
    if (!roomActual) return;
    const detalle = (e as CustomEvent<{ id?: string | null; esContextoAncla?: boolean }>).detail ?? {};
    // Un PINTADO DEL ANCLA no re-renderiza por acá (lo hace el evento de
    // destaque de abajo): evita un doble render por la misma transición.
    if (detalle.esContextoAncla) return;
    muebleActivoId = detalle?.id ?? null;
    render();
  });
  // DESTAQUE DEL ANCLA IZQUIERDA (`pintarAncla` → cuadrante `grillaNodo`): la
  // cascada publica el ID REAL del mueble SUPERIOR que debe dibujar la sub-grilla
  // con el hijo activo en naranja. Es SÓLO un pintado: no navega ni desapila.
  window.addEventListener('estok:mueble-destacado', (e) => {
    const detalle = (e as CustomEvent<{ id?: string | null; esContextoAncla?: boolean }>).detail ?? {};
    if (!detalle.esContextoAncla) return;
    const idAncla = detalle.id ?? null;
    // El ancla es la ÚNICA fuente del plano del cuadrante izquierdo: se guarda
    // aunque el host esté oculto. En la columna izquierda sólo se REPINTA si
    // cambió el padre (o si el host todavía está vacío): así el latido de
    // cambios no destruye el DOM del plano del padre en cada refresco.
    if (enModoAncla()) {
      if (!roomActual) return;
      if (idAncla === anclaId && rootEl?.hasChildNodes()) return;
      anclaId = idAncla;
      render();
      return;
    }
    anclaId = idAncla;
    if (!roomActual) return;
    if (String(idAncla ?? '') === String(muebleActivoId ?? '')) return;
    muebleActivoId = idAncla;
    render();
  });
  window.addEventListener('estok:espacios-cambiados', () => {
    if (!roomActual) return;
    // FRENO DE EDICIÓN DE ESPACIO: `cargar()` repinta el interior por `innerHTML`.
    // Mientras el operador escribe el nombre de un estante/mueble in-place o hay
    // un gesto/PUT diferido en curso el refresco queda EN PAUSA y se reprograma
    // hasta que termine (el `<input>` no se destruye y la pantalla no salta).
    if (hayEdicionEspacioActiva()) {
      window.clearTimeout(temporizadorRefrescoVisor);
      temporizadorRefrescoVisor = window.setTimeout(refrescarContenedorDiferido, 250);
      return;
    }
    void cargar();
  });
}

/** Temporizador único del refresco diferido del Visor Contenedor Grande. */
let temporizadorRefrescoVisor = 0;

/** `cargar()` reprogramado hasta que el operador termine de editar el espacio. */
function refrescarContenedorDiferido(): void {
  if (hayEdicionEspacioActiva()) {
    temporizadorRefrescoVisor = window.setTimeout(refrescarContenedorDiferido, 250);
    return;
  }
  if (roomActual) void cargar();
}

