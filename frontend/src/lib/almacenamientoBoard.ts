// =============================================================================
// TABLERO DE ALMACENAMIENTO - Drag & Drop nativo (HTML5 API)
// -----------------------------------------------------------------------------
// Unifica "Ubicaciones" y "Contenedores" en una única vista de dos columnas:
//   - Columna izquierda : Ubicaciones raíz como zonas de caída (drop zones)
//     que listan internamente sus contenedores y sub-contenedores.
//   - Columna derecha   : Paleta de contenedores raíz (draggable="true").
//
// Lienzo de Mapeo Espacial Jerárquico:
//   - Iconografía estricta por imágenes locales (rutas canónicas en assetsUi.ts,
//     ya optimizadas a WebP de 128 px):
//       Contenedor grande (contiene contenedores): /contenedor-grande.webp
//       Contenedor pequeño (solo objetos)        : /nuevo-contenedor.webp
//       Objeto individual                        : /mueble.webp
//   - Grilla asimétrica: cada contenedor define la cantidad de Filas globales
//     (NumericUp/Down) y CADA fila define su propia cantidad de Columnas.
//   - Al soltar en un casillero se persisten parent_grid_row / parent_grid_col
//     como enteros y el minimapa superior del elemento se ilumina en NARANJA
//     (#f97316) en vivo.
//
// Persistencia: PUT /api/contenedores/{id}/ y PUT /api/ubicaciones/{id}/ con
// payloads parciales (el backend soporta update() con partial=True).
// =============================================================================

import { getAuthHeaders, getEstokActivoId, API_BASE_URL, normalizarUrlApi, enviarFormData } from '../services/auth';
import { minimapaPlantaHtml, minimapaInternoHtml, toast as toastFijo } from './mapaJerarquico';
// Contrato ÚNICO del payload de arrastre: id REAL + tipo_entidad explícito. Es
// lo que impide que un ancestro arrastrable reemplace el id del elemento tomado.
import { publicarArrastre, tipoEntidadDeContenedor } from './arrastreEntidad';
// FILTRO CENTRAL DEL PLANO: el limbo «En Tránsito» es un espacio VIRTUAL de
// sistema: nunca se lista como habitación ni se dibuja en los minimapas.
import { esEspacioVirtual } from './ubicacionesVirtuales';
// FILTRO ESTRICTO DE LA VISTA DEL CONTENEDOR: una pieza se anida SÓLO si su
// padre REAL es ese contenedor y NO está en tránsito (limbo de mudanza).
import { perteneceAlContenedor } from './taxonomiaContenedor';
// FRENO ÚNICO DE EDICIÓN DE ESPACIO (gesto + texto + redimensión + PUT diferido)
// y viewport congelado (scroll + foco + caret) para el re-render del tablero.
import { conservarViewportAsync, hayEdicionEspacioActiva } from './edicionEspacioActiva';
// 🧾 OBJETO DEL ESPACIO: el modal de un mueble declarado integra los campos
// del Objeto espejo y los envía en el MISMO PUT (prefijados `objeto_*`).
import { prepararSeccionObjeto, recolectarSeccionObjeto } from './objetoEspacioModal';
// Iconografía de interfaz: rutas canónicas (WebP optimizados) en UN solo módulo.
import { ASSET_CAJA, ASSET_CONTENEDOR_GRANDE } from './assetsUi';
// MINIFOTO DEL OBJETO (foto real o ícono canónico de su categoría): fuente
// ÚNICA compartida con las tarjetas, la tabla y los visores de Almacenamiento.
import { minifotoObjetoHtml } from './objetos/minifotoObjeto';
// ESCAPADO HTML: helper ÚNICO del frontend (lib/escapeHtml).
import { escapeHtml } from './escapeHtml';
// GEOMETRÍA GUARDADA EN SILENCIO: evento liviano para parchear las copias en
// memoria (minimapas y drag&drop) sin re-lectura ni re-render del tablero.
import { aplicarGeometriaEnObjeto, type DetalleGeometriaGuardada } from './geometriaGuardada';
// BADGE DE ESTADO de la caja (llena / con espacio / vacío): fuente ÚNICA
// compartida con el listado de /objetos (lib/cajaEstadoBadge.ts).
import { badgeEstadoCajaHtml } from './cajaEstadoBadge';
// 📷 FOTO DE PORTADA del contenedor/mueble: MISMO bloque que usa el editor
// in-situ del escáner QR (lib/escanerQrEditor.ts). Sin duplicar markup.
import { crearSeccionFotoPortada, type SeccionFotoPortada } from './fotoPortadaContenedor';
// LATIDO ÚNICO DEL INVENTARIO: `notificarObjetosCambiados` emite el evento local
// Y publica la marca cross-tab (localStorage) para que /objetos —buscador
// incluido— y las demás pestañas refresquen sin F5.
import { notificarObjetosCambiados } from './latidoInventario';
// UI OPTIMISTA DEL DROP en la canasta: al soltar una caja dentro de un
// contenedor/estante se anota su `parent_contenedor` en el overlay y la columna
// de «Cajas sueltas» la descarta en el acto (rollback si el PUT falla).
import {
  olvidarAsignacionLocal,
  registrarAsignacionLocal,
} from './bandejaAsignacionLocal';

// =============================================================================
// ICONOGRAFÍA LOCAL (especificación estricta del Lienzo de Mapeo)
// =============================================================================

/** Contenedor que contiene OTROS contenedores (nivel superior). */
const IMG_CONTENEDOR_GRANDE = ASSET_CONTENEDOR_GRANDE;
/** Contenedor que solo contiene objetos (casillero simple). */
const IMG_CONTENEDOR_PEQUENO = ASSET_CAJA;

// =============================================================================
// TIPOS
// =============================================================================

export interface ContenedorDnD {
  id: string;
  nombre: string;
  descripcion: string;
  ubicacion: string;
  ubicacion_nombre: string;
  parent_contenedor: string | null;
  parent_contenedor_nombre: string | null;
  /** Coordenadas relativas del casillero dentro de la grilla del contenedor padre. */
  parent_grid_row?: number | null;
  parent_grid_col?: number | null;
  /** Filas globales de la grilla interna del contenedor. */
  grid_filas?: number | null;
  /** Columnas por defecto (fallback si grid_filas_config es null). */
  grid_columnas?: number | null;
  /** Columnas por fila para grillas asimétricas (ej: [3,2,2]). */
  grid_filas_config?: number[] | null;
  /** Mueble inmueble fijo: no se arrastra ni elimina desde la pantalla. */
  es_inmueble?: boolean;
  /** Declaración explícita de movilidad (canasta de «Elementos por ubicar»). */
  declarado_movible?: boolean | null;
  /** Caja llena: contenido fotografiado como lote, no admite más objetos. */
  esta_llena?: boolean | null;
  /** Cantidad estimada de piezas del lote (opcional, sólo si está llena). */
  cantidad_objetos_lote?: number | null;
  objetos_count: number;
  qr_code_url: string | null;
  largo?: string | number | null;
  ancho?: string | number | null;
  alto?: string | number | null;
  foto?: string | null;
  hijos: ContenedorDnD[];
}

export interface UbicacionDnD {
  id: string;
  nombre: string;
  descripcion: string;
  /** Piso de la casa (PRIMER_PISO | PLANTA_BAJA) + cuadrante en el plano. */
  piso?: string;
  /** División padre del Mapa Estok donde está encastrada esta habitación. */
  parent_ubicacion?: string | null;
  parent_ubicacion_nombre?: string | null;
  parent_grid_row?: number | null;
  parent_grid_col?: number | null;
  /** Espacio VIRTUAL de sistema (limbo «En Tránsito»): fuera del plano. */
  es_espacio_virtual?: boolean;
  /** Sub-grilla interna de la división (Filas Internas / Columnas / asimétrica). */
  grid_filas?: number | null;
  grid_columnas?: number | null;
  grid_filas_config?: number[] | null;
  grid_colspan?: number | null;
  grid_rowspan?: number | null;
  objetos_count: number;
  contenedores_count: number;
  largo?: string | number | null;
  ancho?: string | number | null;
  alto?: string | number | null;
  foto?: string | null;
  raices: ContenedorDnD[];
}

/** Ítem individual representado por su MINIFOTO (foto real o ícono) en el lienzo. */
export interface ObjetoDnD {
  id: string;
  nombre: string;
  contenedor?: string | null;
  parent_grid_row?: number | null;
  parent_grid_col?: number | null;
  foto_principal?: string | null;
  /** Categoría visible: resuelve el ícono de respaldo cuando no hay foto. */
  categoria_nombre?: string | null;
  /** Categoría normalizada por el backend («muebles y estructuras moviles»). */
  categoria_slug?: string | null;
}

/** Campos comunes editables desde el modal (nombre + medidas + foto + grilla). */
export interface EntidadEditable {
  id: string;
  nombre: string;
  descripcion: string;
  largo?: string | number | null;
  ancho?: string | number | null;
  alto?: string | number | null;
  foto?: string | null;
  grid_filas?: string | number | null;
  grid_columnas?: string | number | null;
  grid_filas_config?: number[] | null;
  /** Mueble inmueble fijo: no se arrastra ni elimina desde la pantalla. */
  es_inmueble?: boolean;
  /** Declaración explícita de movilidad (checkbox del modal de edición). */
  declarado_movible?: boolean | null;
}

// =============================================================================
// HELPERS
// =============================================================================

/** Formatea las medidas "Alto × Ancho × Largo" (solo si al menos una existe). */
function formatearMedidas(e: EntidadEditable): string | null {
  const valores = [e.alto, e.ancho, e.largo].filter(
    (v) => v !== null && v !== undefined && v !== '',
  ) as Array<string | number>;
  if (!valores.length) return null;
  return valores.map((v) => String(Number(v))).join(' × ');
}

/** Acota un número entero entre min y max (para los NumericUp/Down). */
function acotar(v: number, min: number, max: number): number {
  const n = Math.floor(Number.isFinite(v) ? v : min);
  return Math.min(max, Math.max(min, n));
}

const ICONO_OJO =
  '<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z"/><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z"/>';

const ICONO_PAPELERA =
  '<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"/>';

const ICONO_UBICACION =
  '<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M17.657 16.657L13.414 20.9a1.998 1.998 0 01-2.827 0l-4.244-4.243a8 8 0 1111.314 0z"/><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M15 11a3 3 0 11-6 0 3 3 0 016 0z"/>';

const ICONO_LAPIZ =
  '<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z"/>';

/** Imagen local que representa un contenedor según su nivel jerárquico. */
function imagenContenedor(c: ContenedorDnD): string {
  return c.hijos.length ? IMG_CONTENEDOR_GRANDE : IMG_CONTENEDOR_PEQUENO;
}

// =============================================================================
// CLASE PRINCIPAL DEL TABLERO
// =============================================================================

export class AlmacenamientoBoard {
  private ubicaciones: UbicacionDnD[] = [];
  private contenedores: ContenedorDnD[] = [];
  private contenedoresPorId = new Map<string, ContenedorDnD>();
  /** Ítems agrupados por contenedor (representados con /mueble.webp). */
  private objetosPorContenedor = new Map<string, ObjetoDnD[]>();
  private dragTipo: 'contenedor' | 'objeto' | null = null;
  private dragId: string | null = null;
  /**
   * Foto elegida en el modal técnico (contendor/ubicación). Puede venir de la
   * CÁMARA DIRECTA (`capture="environment"`) o de la GALERÍA; el bloque
   * compartido lib/fotoPortadaContenedor.ts escribe acá el MISMO File.
   */
  private fotoSeleccionada: File | null = null;
  /** Bloque «📷 Foto del Contenedor / Mueble» montado en #editarFotoHost. */
  private seccionFoto: SeccionFotoPortada | null = null;
  /** El operador pulsó «🗑️ Eliminar foto» y todavía no guardó el formulario. */
  private fotoEliminada = false;
  private cargarPromise: Promise<void> | null = null;
  /** Grilla (filas×columnas) del macro-Estok, usada para los minimapas de planta. */
  private estokFilas = 3;
  private estokColumnas = 3;
  /** Fila/división seleccionada en el Mapa Estok (Nivel 1). null = todas. */
  private filaFiltro: number | null = null;
  /** Nombre de la división seleccionada (para el badge de la cascada). */
  private filaFiltroNombre: string | null = null;
  /** Divisiones del Mapa Estok por id (para resolver sub-grillas y filtros). */
  private divisionesPorId = new Map<string, UbicacionDnD>();
  /** Contexto de creación técnica pedida desde una celda vacía del Visor. */
  private celdaCreacionPendiente: { ubicacionId: string; fila: number; col: number; habitacionNombre?: string } | null = null;

  // ---------------------------------------------------------------------------
  // INICIO
  // ---------------------------------------------------------------------------

  async init(): Promise<void> {
    this.enlazarBotonesHeader();
    this.enlazarModales();
    document.getElementById('retryBtn')?.addEventListener('click', () => { void this.cargar(); });
    // Si el Mapa Jerárquico cambió ubicaciones/grillas, el tablero se refresca.
    // El refresco pesado (re-lectura + re-render) se DIFIERE: nunca cae en medio
    // de un arrastre/resizing, no reemplaza el nodo bajo el dedo y conserva el
    // scroll (anti-salto en iOS Safari).
    window.addEventListener('estok:espacios-cambiados', () => { this.programarRecarga(); });
    // Autoguardado silencioso del plano: NO re-renderiza el canvas. El tablero
    // sólo parchea sus copias en memoria para que sus minimapas no queden
    // desactualizados en el próximo repintado.
    window.addEventListener('estok:geometria-guardada', (e) => {
      this.aplicarGeometriaGuardada(e);
    });
    // Edición en caliente pedida desde el Visor (✏️ junto a cada mueble).
    window.addEventListener('estok:editar-contenedor', (e) => {
      const id = (e as CustomEvent<{ id: string }>).detail?.id;
      if (!id) return;
      const c = this.contenedoresPorId.get(id);
      if (c) this.abrirModalEditar('contenedor', c);
    });
    // Creación dual en celdas vacías del Visor de Habitación: abre el modal
    // técnico en modo CREACIÓN heredando las coordenadas exactas de la celda.
    window.addEventListener('estok:crear-mueble-en-celda', (e) => {
      const detalle = (e as CustomEvent<{ ubicacionId: string; fila: number; col: number; habitacionNombre?: string }>).detail;
      if (!detalle?.ubicacionId || !detalle?.fila || !detalle?.col) return;
      this.abrirModalCrearMuebleEnCelda(detalle);
    });
    await this.cargar();
  }

  // ---------------------------------------------------------------------------
  // RECARGA DIFERIDA (anti-salto)
  // ---------------------------------------------------------------------------
  private recargaTimer: number | null = null;

  /**
   * Agenda la recarga completa del tablero sin interrumpir una edición en curso.
   * Mientras haya un gesto, un nombre a medio escribir o un PUT diferido
   * pendiente, el aviso se reprograma; el re-render final se envuelve en
   * `conservarViewportAsync` para que scroll, foco y caret queden exactamente
   * donde estaban.
   */
  private programarRecarga(): void {
    if (this.recargaTimer !== null) window.clearTimeout(this.recargaTimer);
    const espera = hayEdicionEspacioActiva() ? 1000 : 250;
    this.recargaTimer = window.setTimeout(() => {
      this.recargaTimer = null;
      if (hayEdicionEspacioActiva()) {
        this.programarRecarga();
        return;
      }
      void conservarViewportAsync(() => this.cargar({ silencioso: true }));
    }, espera);
  }

  /** Aplica una geometría guardada en silencio sobre las copias en memoria. */
  private aplicarGeometriaGuardada(ev: Event): void {
    const detalle = (ev as CustomEvent<DetalleGeometriaGuardada>).detail;
    if (!detalle?.items?.length) return;
    const comoRecord = (obj: unknown): Record<string, unknown> | undefined =>
      obj ? (obj as Record<string, unknown>) : undefined;
    if (detalle.recurso === 'ubicaciones') {
      const porId = new Map<string, unknown>();
      this.ubicaciones.forEach((u) => porId.set(String(u.id), u));
      this.divisionesPorId.forEach((u, id) => porId.set(String(id), u));
      for (const { id, valores } of detalle.items) {
        aplicarGeometriaEnObjeto(comoRecord(porId.get(String(id))), valores);
      }
      return;
    }
    for (const { id, valores } of detalle.items) {
      aplicarGeometriaEnObjeto(comoRecord(this.contenedoresPorId.get(String(id))), valores);
      const directo = this.contenedores.find((c) => String(c.id) === String(id));
      if (directo) aplicarGeometriaEnObjeto(comoRecord(directo), valores);
    }
  }

  // ---------------------------------------------------------------------------
  // CARGA DE DATOS (con paginación robusta)
  // ---------------------------------------------------------------------------

  private async fetchTodos(url: string): Promise<any[]> {
    const todos: any[] = [];
    let nextUrl: string | null = url;
    while (nextUrl) {
      const res = await fetch(nextUrl, { headers: getAuthHeaders() });
      if (res.status === 401) {
        window.location.href = '/login';
        throw new Error('Sesión expirada');
      }
      if (!res.ok) throw new Error(`Error del servidor (${res.status})`);
      const data = await res.json();
      todos.push(...(data.results || data));
      nextUrl = normalizarUrlApi(data.next);
    }
    return todos;
  }

  private async fetchJson(url: string): Promise<any | null> {
    try {
      const res = await fetch(url, { headers: getAuthHeaders() });
      if (res.status === 401) {
        window.location.href = '/login';
        return null;
      }
      if (!res.ok) return null;
      return await res.json();
    } catch {
      return null;
    }
  }

  /**
   * Re-lectura del padrón + re-render del tablero.
   *
   * `silencioso` = refresco de FONDO (post-guardado, latido `estok:espacios-cambiados`):
   * NO toca `#loadingState` ni desmonta el mapa 2D —el panel sigue visible y con
   * el scroll intacto mientras llega la respuesta—. El estado de carga global
   * queda reservado al arranque y al botón «Reintentar».
   */
  async cargar(opciones: { silencioso?: boolean } = {}): Promise<void> {
    if (this.cargarPromise) return this.cargarPromise;
    const silencioso = opciones.silencioso === true;
    this.cargarPromise = (async () => {
      if (!silencioso) this.mostrarCargando();
      this.objetosPorContenedor.clear();
      try {
        const estokId = getEstokActivoId();
        const [ubiData, contData, estokData] = await Promise.all([
          this.fetchTodos(`${API_BASE_URL}/ubicaciones/?page_size=1000`),
          this.fetchTodos(`${API_BASE_URL}/contenedores/?page_size=1000`),
          estokId ? this.fetchJson(`${API_BASE_URL}/estoks/${estokId}/`) : Promise.resolve(null),
        ]);

        this.estokFilas = Number(estokData?.grid_filas) || 3;
        this.estokColumnas = Number(estokData?.grid_columnas) || 3;

        // Las divisiones del macro-plano (parent_grid_row sin parent_ubicacion)
        // NO son habitaciones: se excluyen de la cascada Nivel 2 y se indexan
        // por id. Cubre el modelo legacy (fila sin columna) y el del wizard
        // (celda fila × columna).
        this.divisionesPorId.clear();
        for (const u of ubiData as UbicacionDnD[]) {
          if (esEspacioVirtual(u)) continue;
          if (u.parent_grid_row && !u.parent_ubicacion) {
            this.divisionesPorId.set(u.id, { ...u, raices: [] });
          }
        }
        this.ubicaciones = (ubiData as UbicacionDnD[])
          .filter((u) => !esEspacioVirtual(u) && !(u.parent_grid_row && !u.parent_ubicacion))
          .map((u) => ({ ...u, raices: [] }));
        this.contenedores = contData.map((c) => ({
          ...c,
          hijos: [],
          grid_filas_config: Array.isArray(c.grid_filas_config) ? c.grid_filas_config : null,
        }));

        await this.cargarObjetos();
        this.construirArbol();

        if (!silencioso) this.ocultarCargando();
        this.ocultarError();
        this.render();
      } catch (e: any) {
        if (!silencioso) this.ocultarCargando();
        this.mostrarError(e?.message || 'Error de conexión. Verificá que el servidor esté corriendo.');
      } finally {
        this.cargarPromise = null;
      }
    })();
    return this.cargarPromise;
  }

  /** Carga los objetos de cada contenedor que tiene ítems (para el lienzo). */
  private async cargarObjetos(): Promise<void> {
    const conObjetos = this.contenedores.filter((c) => (c.objetos_count || 0) > 0);
    await Promise.all(
      conObjetos.map(async (c) => {
        try {
          const data = await this.fetchTodos(`${API_BASE_URL}/objetos/?contenedor=${c.id}&page_size=1000`);
          this.objetosPorContenedor.set(
            c.id,
            data.filter((o) => !o.deleted_at).map((o) => ({
              id: o.id,
              nombre: o.nombre,
              contenedor: o.contenedor ?? null,
              parent_grid_row: o.parent_grid_row ?? null,
              parent_grid_col: o.parent_grid_col ?? null,
              foto_principal: o.foto_principal ?? null,
              // MINIFOTO: la categoría resuelve el ícono cuando no hay foto real.
              categoria_nombre: o.categoria_nombre ?? null,
              categoria_slug: o.categoria_slug ?? null,
            })),
          );
        } catch {
          this.objetosPorContenedor.set(c.id, []);
        }
      }),
    );
  }

  /** Construye la jerarquía in-memory y agrupa raíces por ubicación. */
  private construirArbol(): void {
    this.contenedoresPorId = new Map(this.contenedores.map((c) => [c.id, c]));
    for (const c of this.contenedores) c.hijos = [];
    for (const c of this.contenedores) {
      if (!c.parent_contenedor) continue;
      // FILTRO ESTRICTO DE LA VISTA DEL CONTENEDOR: sólo se anida la pieza cuyo
      // padre REAL es ese contenedor Y que no está en tránsito. Una caja sacada
      // a «📦 En tránsito» (sin padre + limbo de mudanza) jamás sigue dibujada
      // dentro del estante del que se la acaba de sacar.
      if (!perteneceAlContenedor(c, c.parent_contenedor)) continue;
      const padre = this.contenedoresPorId.get(c.parent_contenedor);
      if (padre) padre.hijos.push(c);
    }
    const raices = this.contenedores.filter(
      (c) => !c.parent_contenedor || !this.contenedoresPorId.has(c.parent_contenedor),
    );
    for (const u of this.ubicaciones) {
      u.raices = raices.filter((c) => c.ubicacion === u.id);
    }
  }

  /** Filtra la columna de Habitaciones (Nivel 2) por la división (fila) activa. */
  setFilaActiva(fila: number | null, nombre?: string | null): void {
    this.filaFiltro = fila ?? null;
    this.filaFiltroNombre = nombre ?? null;
    this.render();
  }

  // ---------------------------------------------------------------------------
  // RENDER
  // ---------------------------------------------------------------------------

  private render(): void {
    const colUbicaciones = document.getElementById('columnaUbicaciones');
    const colContenedores = document.getElementById('columnaContenedores');
    if (!colUbicaciones || !colContenedores) return;

    const contUbi = document.getElementById('contadorUbicaciones');
    const contCon = document.getElementById('contadorContenedores');
    if (contCon) contCon.textContent = `${this.contenedores.length}`;

    this.construirArbol();
    const raices = this.contenedores.filter(
      (c) => !c.parent_contenedor || !this.contenedoresPorId.has(c.parent_contenedor),
    );

    // Nivel 2 filtrado en caliente: solo las habitaciones encastradas en la
    // división activa (o las sueltas heredadas con fila coincidente).
    const visibles = this.filaFiltro
      ? this.ubicaciones.filter((u) => {
          if (u.parent_ubicacion) {
            const d = this.divisionesPorId.get(u.parent_ubicacion);
            return d ? d.parent_grid_row === this.filaFiltro : false;
          }
          return (u.parent_grid_row || 1) === this.filaFiltro;
        })
      : this.ubicaciones;
    if (contUbi) contUbi.textContent = `${visibles.length}`;
    const badge = document.getElementById('cascadaUbicacionesTitulo');
    if (badge) {
      badge.textContent = this.filaFiltro
        ? (this.filaFiltroNombre || `Fila ${this.filaFiltro}`)
        : 'Todas las divisiones';
    }

    if (visibles.length === 0) {
      colUbicaciones.innerHTML = `<div class="bg-white rounded-2xl border-2 border-dashed border-gray-300 p-10 text-center">
        <div class="text-5xl mb-3">🏠</div>
        <p class="text-gray-400 font-medium mb-4">${this.ubicaciones.length === 0 ? 'No hay ubicaciones todavía' : 'No hay habitaciones en la planta seleccionada'}</p>
        <button id="emptyUbicacionBtn" class="inline-flex items-center px-4 py-2 bg-blue-700 text-white text-sm font-medium rounded-lg hover:bg-blue-800 transition-base">+ Crear Ubicación</button>
      </div>`;
      document.getElementById('emptyUbicacionBtn')?.addEventListener('click', () => this.abrirModal('ubicacion'));
    } else {
      colUbicaciones.innerHTML = visibles.map((u) => this.ubicacionHtml(u)).join('');
    }

    if (raices.length === 0) {
      colContenedores.innerHTML = `<div class="bg-white rounded-2xl border-2 border-dashed border-gray-300 p-10 text-center">
        <div class="text-5xl mb-3">📦</div>
        <p class="text-gray-400 font-medium mb-4">No hay contenedores disponibles</p>
        <button id="emptyContenedorBtn" class="inline-flex items-center px-4 py-2 bg-blue-700 text-white text-sm font-medium rounded-lg hover:bg-blue-800 transition-base">+ Crear Contenedor</button>
      </div>`;
      document.getElementById('emptyContenedorBtn')?.addEventListener('click', () => this.abrirModal('contenedor'));
    } else {
      colContenedores.innerHTML = raices.map((c) => this.contenedorPaletaHtml(c)).join('');
    }

    this.enlazarDnD();
    this.enlazarEliminar();
    this.enlazarEditar();
    this.enlazarCasilleros();
    this.enlazarEscalaUbicacion();
  }

  // -- Tarjeta de Ubicación (drop zone) -------------------------------------

  private ubicacionHtml(u: UbicacionDnD): string {
    const raicesHtml = u.raices.map((c) => this.contenedorHtml(c, 0)).join('');
    // Sub-grilla de la división donde está encastrada (para el minimapa).
    const divPadre = u.parent_ubicacion ? this.divisionesPorId.get(u.parent_ubicacion) : null;
    const grillaMinimapa = divPadre
      ? {
          filas: Math.max(1, Number(divPadre.grid_filas) || 3),
          columnas: Math.max(1, Number(divPadre.grid_columnas) || 3),
          colsPorFila: divPadre.grid_filas_config,
        }
      : { filas: this.estokFilas, columnas: this.estokColumnas, colsPorFila: null };
    return `
    <article class="dnd-ubicacion bg-white/90 backdrop-blur-sm rounded-2xl shadow-sm border-2 border-dashed border-gray-300 transition-base p-5" data-id="${u.id}" draggable="true" title="Arrastrala sobre una celda del Mapa Estok para encastrarla">
      <div class="flex items-start gap-3 mb-3">
        <div class="w-10 h-10 bg-blue-100 rounded-xl flex items-center justify-center flex-shrink-0">
          <svg class="w-5 h-5 text-blue-700" fill="none" stroke="currentColor" viewBox="0 0 24 24">${ICONO_UBICACION}</svg>
        </div>
        <div class="flex-1 min-w-0">
          <div class="flex items-center gap-2 flex-wrap">
            <h3 class="font-semibold text-gray-900" data-nombre-ubicacion="${u.id}">${escapeHtml(u.nombre)}</h3>
            <span class="text-[11px] px-2 py-0.5 rounded-full bg-blue-50 text-blue-700 font-medium">${u.contenedores_count || 0} contenedores</span>
          </div>
          <div data-desc-ubicacion-slot="${u.id}">
            ${u.descripcion ? `<p class="text-sm text-gray-500 mt-0.5 line-clamp-2">${escapeHtml(u.descripcion)}</p>` : ''}
          </div>
          <p class="text-xs text-gray-400 mt-0.5">📦 ${u.objetos_count || 0} objetos</p>
          ${this.medidasHtml(u, 'ubicacion')}
        </div>
        <div class="flex items-center gap-0.5 flex-shrink-0">
          <button type="button" class="dnd-editar-ubicacion text-slate-400 hover:text-blue-600 transition-colors cursor-pointer p-1" data-id="${u.id}" title="Editar ubicación">
            <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">${ICONO_LAPIZ}</svg>
          </button>
          <a href="/ubicaciones/${u.id}" draggable="false" class="text-gray-400 hover:text-blue-700 p-1 transition-base" title="Ver ubicación">
            <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">${ICONO_OJO}</svg>
          </a>
          <button type="button" class="dnd-eliminar-ubicacion text-red-300 hover:text-red-600 p-1 transition-base" data-id="${u.id}" data-nombre="${escapeHtml(u.nombre)}" title="Eliminar ubicación">
            <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">${ICONO_PAPELERA}</svg>
          </button>
        </div>
      </div>
      <div class="casillero-nivel2">
        ${minimapaPlantaHtml(grillaMinimapa.filas, grillaMinimapa.columnas, u, grillaMinimapa.colsPorFila)}
        <div class="casillero-fila-control">
          <span class="casillero-fila-etiqueta">Filas (alto del cuadrante)</span>
          <div class="num-control">
            <button type="button" class="num-btn" data-ubi-escala="menos" data-eje="rowspan" data-ubicacion="${u.id}" title="Reducir alto del cuadrante">−</button>
            <input type="number" class="num-input" min="1" max="12" value="${u.grid_rowspan || 1}" readonly aria-label="Filas (alto) de la habitación" />
            <button type="button" class="num-btn" data-ubi-escala="mas" data-eje="rowspan" data-ubicacion="${u.id}" title="Ampliar alto del cuadrante">+</button>
          </div>
        </div>
        <div class="casillero-fila-control">
          <span class="casillero-fila-etiqueta">Columnas (ancho del cuadrante)</span>
          <div class="num-control">
            <button type="button" class="num-btn" data-ubi-escala="menos" data-eje="colspan" data-ubicacion="${u.id}" title="Reducir ancho del cuadrante">−</button>
            <input type="number" class="num-input" min="1" max="12" value="${u.grid_colspan || 1}" readonly aria-label="Columnas (ancho) de la habitación" />
            <button type="button" class="num-btn" data-ubi-escala="mas" data-eje="colspan" data-ubicacion="${u.id}" title="Ampliar ancho del cuadrante">+</button>
          </div>
        </div>
      </div>
      <div class="dnd-hijos space-y-2 min-h-[44px]">
        ${raicesHtml || `<p class="text-xs text-center text-gray-400 border border-dashed border-gray-200 rounded-lg py-3">📥 Soltá contenedores acá</p>`}
      </div>
    </article>`;
  }

  // -- Tarjeta de Contenedor (recursiva: muestra sub-contenedores) ----------

  private contenedorHtml(c: ContenedorDnD, profundidad: number, padreGrid?: { filas: number; columnas: number; columnasPorFila?: number[] | null }): string {
    const inmueble = Boolean(c.es_inmueble);
    const subHtml = c.hijos.length
      ? `<div class="mt-2.5 pl-3 border-l-2 border-orange-100 space-y-2">${c.hijos.map((h) => this.contenedorHtml(h, profundidad + 1, { filas: this.filasDe(c), columnas: Math.max(1, Number(c.grid_columnas) || 3), columnasPorFila: c.grid_filas_config })).join('')}</div>`
      : '';
    return `
    <div class="dnd-contenedor bg-white rounded-xl border border-gray-200 shadow-sm p-3.5 transition-base${inmueble ? ' dnd-contenedor-inmueble cursor-not-allowed' : ' cursor-grab active:cursor-grabbing'} hover:shadow-md hover:border-blue-200" data-id="${c.id}" draggable="${inmueble ? 'false' : 'true'}" title="${inmueble ? '📌 Espacio fijo (no mudable)' : 'Arrastrá para mover'}">
      ${inmueble ? '<span class="dnd-inmueble-badge">📌 Fijo · No mudable</span>' : ''}
      ${this.minimapasContenedorHtml(c, padreGrid)}
      <div class="flex items-start gap-2.5">
        <img src="${imagenContenedor(c)}" alt="${escapeHtml(c.nombre)}" class="h-16 w-auto draggable" draggable="false" />
        <div class="flex-1 min-w-0">
          <h4 class="font-semibold text-gray-900 text-sm truncate" data-nombre-contenedor="${c.id}">${escapeHtml(c.nombre)}</h4>
          <div data-desc-contenedor-slot="${c.id}">
            ${c.descripcion ? `<p class="text-xs text-gray-500 line-clamp-1">${escapeHtml(c.descripcion)}</p>` : ''}
          </div>
          <p class="text-[11px] text-gray-400 mt-0.5">📦 ${c.objetos_count || 0} objetos${c.hijos.length ? ` · 🗂 ${c.hijos.length} sub-contenedor${c.hijos.length > 1 ? 'es' : ''}` : ''}</p>
          <div class="mt-1">${c.hijos.length === 0 || c.esta_llena ? badgeEstadoCajaHtml(c) : ''}</div>
          ${this.medidasHtml(c, 'contenedor')}
        </div>
        <div class="flex items-center gap-0.5 flex-shrink-0">
          <button type="button" class="dnd-editar-contenedor text-slate-400 hover:text-blue-600 transition-colors cursor-pointer p-1" data-id="${c.id}" title="Editar contenedor">
            <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">${ICONO_LAPIZ}</svg>
          </button>
          <a href="/contenedores/${c.id}" draggable="false" class="text-gray-400 hover:text-blue-700 p-1 transition-base" title="Ver contenedor">
            <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">${ICONO_OJO}</svg>
          </a>
          ${inmueble ? '' : `<button type="button" class="dnd-eliminar-contenedor text-red-300 hover:text-red-600 p-1 transition-base" data-id="${c.id}" data-nombre="${escapeHtml(c.nombre)}" title="Eliminar contenedor">
            <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">${ICONO_PAPELERA}</svg>
          </button>`}
        </div>
      </div>
      ${this.objetosHtml(c)}
      ${this.casillerosHtml(c)}
      ${subHtml}
    </div>`;
  }

  // -- Tarjeta de Contenedor en la paleta (sin anidados) --------------------

  private contenedorPaletaHtml(c: ContenedorDnD): string {
    const inmueble = Boolean(c.es_inmueble);
    return `
    <div class="dnd-contenedor bg-white rounded-xl border border-gray-200 shadow-sm p-3.5 transition-base${inmueble ? ' dnd-contenedor-inmueble cursor-not-allowed' : ' cursor-grab active:cursor-grabbing'} hover:shadow-md hover:border-blue-200" data-id="${c.id}" draggable="${inmueble ? 'false' : 'true'}" title="${inmueble ? '📌 Espacio fijo (no mudable)' : 'Arrastrá a una ubicación o dentro de otro contenedor'}">
      ${inmueble ? '<span class="dnd-inmueble-badge">📌 Fijo · No mudable</span>' : ''}
      ${this.minimapasContenedorHtml(c)}
      <div class="flex items-start gap-2.5">
        <img src="${imagenContenedor(c)}" alt="${escapeHtml(c.nombre)}" class="h-16 w-auto draggable" draggable="false" />
        <div class="flex-1 min-w-0">
          <h4 class="font-semibold text-gray-900 text-sm truncate" data-nombre-contenedor="${c.id}">${escapeHtml(c.nombre)}</h4>
          <div data-desc-contenedor-slot="${c.id}">
            ${c.descripcion ? `<p class="text-xs text-gray-500 line-clamp-1">${escapeHtml(c.descripcion)}</p>` : ''}
          </div>
          <p class="text-[11px] text-gray-400 mt-0.5">📍 ${escapeHtml(c.ubicacion_nombre || 'Sin ubicación')} · 📦 ${c.objetos_count || 0}${c.hijos.length ? ` · 🗂 ${c.hijos.length}` : ''}</p>
          <div class="mt-1">${c.hijos.length === 0 || c.esta_llena ? badgeEstadoCajaHtml(c) : ''}</div>
          ${this.medidasHtml(c, 'contenedor')}
        </div>
        <div class="flex items-center gap-0.5 flex-shrink-0">
          <button type="button" class="dnd-editar-contenedor text-slate-400 hover:text-blue-600 transition-colors cursor-pointer p-1" data-id="${c.id}" title="Editar contenedor">
            <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">${ICONO_LAPIZ}</svg>
          </button>
          <a href="/contenedores/${c.id}" draggable="false" class="text-gray-400 hover:text-blue-700 p-1 transition-base" title="Ver contenedor">
            <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">${ICONO_OJO}</svg>
          </a>
          ${inmueble ? '' : `<button type="button" class="dnd-eliminar-contenedor text-red-300 hover:text-red-600 p-1 transition-base" data-id="${c.id}" data-nombre="${escapeHtml(c.nombre)}" title="Eliminar contenedor">
            <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">${ICONO_PAPELERA}</svg>
          </button>`}
        </div>
      </div>
      ${this.objetosHtml(c)}
      ${this.casillerosHtml(c)}
    </div>`;
  }

  // -- Ítems individuales (Objetos) dentro del contenedor --------------------

  /**
   * Minifotos de los ítems del contenedor.
   *
   * · MINIFOTO: si el objeto tiene foto real se dibuja con `object-cover`; sin
   *   foto se conserva el ícono canónico de su categoría (nunca un hueco).
   * · INTERACCIÓN: cada minifoto lleva `data-objeto-editar` (clic/toque abre el
   *   modal de edición) y `data-objeto-dnd` (origen del arrastre: soltarla en un
   *   casillero la reubica). El nodo arrastrable es el MISMO `<img>` de antes,
   *   así que el gesto de arrastre no cambia en absoluto.
   */
  private objetosHtml(c: ContenedorDnD): string {
    const objetos = this.objetosPorContenedor.get(c.id) || [];
    if (!objetos.length) return '';
    const visibles = objetos.slice(0, 8);
    const extra = objetos.length - visibles.length;
    const fichas = visibles.map((o) => {
      const id = escapeHtml(o.id);
      const nombre = escapeHtml(o.nombre);
      return minifotoObjetoHtml(o, {
        clases: 'h-12 w-12 rounded-full object-cover shrink-0 bg-slate-100 draggable cursor-pointer',
        alt: String(o.nombre ?? ''),
        atributos:
          'draggable="true" data-objeto-dnd="' + id + '" data-objeto-editar="' + id + '"'
          + ' data-nombre="' + nombre + '"'
          + ' title="Editar «' + nombre + '» (datos, ubicación o eliminar) · arrastrala sobre un casillero para reubicarla"',
      });
    }).join('');
    return `<div class="objetos-caja" title="Minifotos de los objetos: tocá una para editarla, o arrastrala sobre un casillero para reubicarla">
      ${fichas}
      ${extra > 0 ? `<span class="objetos-mas">+${extra}</span>` : ''}
    </div>`;
  }

  // -- Grilla asimétrica de casilleros + NumericUp/Down -----------------------

  /** Cantidad de filas globales del contenedor (1..12). */
  private filasDe(c: ContenedorDnD): number {
    return acotar(Number(c.grid_filas) || 3, 1, 12);
  }

  /** Columnas de cada fila: usa grid_filas_config si está completo, si no fallback a grid_columnas. */
  private columnasDeFila(c: ContenedorDnD): number[] {
    const filas = this.filasDe(c);
    const fallback = acotar(Number(c.grid_columnas) || 3, 1, 12);
    const cfg = Array.isArray(c.grid_filas_config) && c.grid_filas_config.length >= filas
      ? c.grid_filas_config.slice(0, filas)
      : null;
    const out: number[] = [];
    for (let i = 0; i < filas; i++) {
      out.push(cfg ? acotar(Number(cfg[i]), 1, 12) : fallback);
    }
    return out;
  }

  private casillerosHtml(c: ContenedorDnD): string {
    const filas = this.filasDe(c);
    const columnasFila = this.columnasDeFila(c);
    const ocupadas = new Set<string>();
    for (const h of c.hijos) {
      if (h.parent_grid_row && h.parent_grid_col) ocupadas.add(`${h.parent_grid_row}-${h.parent_grid_col}`);
    }
    const objetos = this.objetosPorContenedor.get(c.id) || [];
    for (const o of objetos) {
      if (o.parent_grid_row && o.parent_grid_col) ocupadas.add(`${o.parent_grid_row}-${o.parent_grid_col}`);
    }

    // NumericUp/Down: Filas globales del contenedor
    let controles = `
    <div class="casillero-fila-control">
      <span class="casillero-fila-etiqueta">Filas globales</span>
      <div class="num-control">
        <button type="button" class="num-btn" data-num-filas="menos" data-contenedor="${c.id}" aria-label="Quitar una fila">−</button>
        <input type="number" class="num-input" min="1" max="12" value="${filas}" data-num-filas-input="${c.id}" aria-label="Filas globales del contenedor" />
        <button type="button" class="num-btn" data-num-filas="mas" data-contenedor="${c.id}" aria-label="Agregar una fila">+</button>
      </div>
    </div>`;
    // NumericUp/Down: Columnas exclusivas de cada fila (layouts asimétricos)
    for (let r = 1; r <= filas; r++) {
      const cols = columnasFila[r - 1];
      controles += `
    <div class="casillero-fila-control">
      <span class="casillero-fila-etiqueta">Fila ${r}</span>
      <div class="num-control">
        <button type="button" class="num-btn" data-num-cols="menos" data-contenedor="${c.id}" data-fila="${r}" aria-label="Quitar un casillero a la fila ${r}">−</button>
        <input type="number" class="num-input" min="1" max="12" value="${cols}" data-num-cols-input="${c.id}" data-fila="${r}" aria-label="Casilleros de la fila ${r}" />
        <button type="button" class="num-btn" data-num-cols="mas" data-contenedor="${c.id}" data-fila="${r}" aria-label="Agregar un casillero a la fila ${r}">+</button>
      </div>
    </div>`;
    }

    let grilla = '';
    for (let r = 1; r <= filas; r++) {
      const cols = columnasFila[r - 1];
      let filaHtml = '';
      for (let col = 1; col <= cols; col++) {
        const ocupada = ocupadas.has(`${r}-${col}`);
        filaHtml += `<div class="casillero ${ocupada ? 'casillero-ocupado' : ''}" data-casillero="${c.id}" data-grid-row="${r}" data-grid-col="${col}" title="Casillero F${r}·C${col}">${ocupada ? '▣' : ''}</div>`;
      }
      grilla += `<div class="casilleros-fila-grilla" style="grid-template-columns: repeat(${cols}, minmax(0, 1fr))">${filaHtml}</div>`;
    }

    return `<div class="casilleros" title="Soltá un contenedor u objeto sobre un casillero para asignar su posición exacta">
      <div class="casilleros-titulo">Casilleros · grilla asimétrica (${filas} filas)</div>
      <div class="casilleros-controles">${controles}</div>
      <div class="casilleros-grilla">${grilla}</div>
    </div>`;
  }

  // -- Minimapas naranjas (posición en vivo del elemento) --------------------

  private minimapasContenedorHtml(c: ContenedorDnD, padreGrid?: { filas: number; columnas: number; columnasPorFila?: number[] | null }): string {
    const planta = padreGrid
      ? ''
      : minimapaPlantaHtml(this.estokFilas, this.estokColumnas, this.ubicaciones.find((x) => x.id === c.ubicacion));
    const seccion =
      padreGrid && c.parent_grid_row && c.parent_grid_col
        ? minimapaInternoHtml(padreGrid.filas, padreGrid.columnas, c.parent_grid_row, c.parent_grid_col, padreGrid.columnasPorFila)
        : '';
    if (!planta && !seccion) return '';
    return `<div class="flex gap-2 items-start flex-wrap mb-2">${planta}${seccion}</div>`;
  }

  // ---------------------------------------------------------------------------
  // DRAG & DROP (HTML5 API)
  // ---------------------------------------------------------------------------

  private enlazarDnD(): void {
    // Habitaciones de la cascada: origen arrastrable hacia las celdas del Mapa Estok
    document.querySelectorAll<HTMLElement>('.dnd-ubicacion').forEach((card) => {
      card.addEventListener('dragstart', (e) => {
        // 🐞 FIX DEL PAYLOAD ANIDADO: la habitación CONTIENE las tarjetas de sus
        // contenedores (también `draggable`). Sin esta guarda, arrastrar «Caja 02»
        // burbujeaba hasta acá y este handler sobreescribía el payload con el id
        // de la HABITACIÓN. Sólo se publica cuando el gesto nace en la tarjeta.
        if (e.target !== card) return;
        const id = card.dataset.id;
        if (!id) return;
        e.dataTransfer?.setData('application/x-estok-ubicacion', id);
        e.dataTransfer?.setData('text/plain', id);
        if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move';
      });
    });
    // Objetos individuales: origen arrastrable hacia casilleros
    document.querySelectorAll<HTMLElement>('[data-objeto-dnd]').forEach((img) => {
      img.addEventListener('dragstart', (e) => {
        const id = img.dataset.objetoDnd;
        if (!id) return;
        this.dragTipo = 'objeto';
        this.dragId = id;
        // PAYLOAD EXPLÍCITO: id real del objeto + `tipo_entidad: 'objeto'`.
        publicarArrastre(e as DragEvent, { id, tipoEntidad: 'objeto', origen: 'lienzo' });
        // El objeto vive DENTRO de la tarjeta de su contenedor (también
        // arrastrable): se frena el burbujeo para que el contenedor padre no
        // reemplace el id del objeto por el suyo.
        e.stopPropagation();
        img.classList.add('opacity-50');
      });
      img.addEventListener('dragend', () => {
        img.classList.remove('opacity-50');
        this.dragTipo = null;
        this.dragId = null;
        this.limpiarFeedback();
      });
    });

    // Tarjetas de contenedor: origen arrastrable + zona de caída para sub-niveles
    document.querySelectorAll<HTMLElement>('.dnd-contenedor').forEach((card) => {
      card.addEventListener('dragstart', (e) => {
        // 🐞 FIX DEL PAYLOAD ANIDADO (BUG «se mueve el Estante en lugar de la
        // Caja 02»): las tarjetas de contenedor son RECURSIVAS — el Estante
        // contiene las tarjetas de sus Cajas y todas son `draggable`. El evento
        // `dragstart` burbujea desde la Caja hasta el Estante, y el handler del
        // ancestro reescribía `dataTransfer` con SU id. Con esta guarda el
        // payload queda SIEMPRE con el id real del elemento tomado.
        if (e.target !== card) return;
        const id = card.dataset.id;
        if (!id) return;
        // Restricción estricta: los muebles inmuebles fijos NO se arrastran.
        const cont = this.contenedoresPorId.get(id);
        if (cont?.es_inmueble) {
          e.preventDefault();
          return;
        }
        this.dragTipo = 'contenedor';
        this.dragId = id;
        // PAYLOAD EXPLÍCITO: id real + tipología (bulto móvil vs arquitectura).
        publicarArrastre(e as DragEvent, {
          id,
          tipoEntidad: tipoEntidadDeContenedor(cont),
          origen: 'lienzo',
        });
        e.stopPropagation();
        card.classList.add('opacity-50');
      });

      card.addEventListener('dragend', () => {
        card.classList.remove('opacity-50');
        this.limpiarFeedback();
        this.dragTipo = null;
        this.dragId = null;
      });

      card.addEventListener('dragover', (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
        this.marcarActivo(card, true);
      });

      card.addEventListener('dragleave', (e) => {
        if (e.relatedTarget && card.contains(e.relatedTarget as Node)) return;
        this.marcarActivo(card, false);
      });

      card.addEventListener('drop', (e) => {
        e.preventDefault();
        e.stopPropagation();
        this.marcarActivo(card, false);
        void this.procesarDropEnContenedor(e, card.dataset.id);
      });
    });

    // Casilleros de la grilla de cada contenedor: zonas de drop finas que
    // graban la coordenada relativa (parent_grid_row / parent_grid_col).
    document.querySelectorAll<HTMLElement>('[data-casillero]').forEach((celda) => {
      celda.addEventListener('dragover', (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
        this.marcarActivo(celda, true);
      });

      celda.addEventListener('dragleave', () => {
        this.marcarActivo(celda, false);
      });

      celda.addEventListener('drop', (e) => {
        e.preventDefault();
        e.stopPropagation();
        this.marcarActivo(celda, false);
        const targetId = celda.dataset.casillero;
        const fila = Number(celda.dataset.gridRow);
        const col = Number(celda.dataset.gridCol);
        if (targetId && fila && col) {
          void this.procesarDropEnContenedor(e, targetId, { fila, col });
        }
      });
    });

    // Tarjetas de ubicación: zonas de caída para asignar contenedores/objetos
    document.querySelectorAll<HTMLElement>('.dnd-ubicacion').forEach((zona) => {
      zona.addEventListener('dragover', (e) => {
        e.preventDefault();
        if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
        this.marcarActivo(zona, true);
      });

      zona.addEventListener('dragleave', (e) => {
        if (e.relatedTarget && zona.contains(e.relatedTarget as Node)) return;
        this.marcarActivo(zona, false);
      });

      zona.addEventListener('drop', (e) => {
        e.preventDefault();
        this.marcarActivo(zona, false);
        void this.procesarDropEnUbicacion(e, zona.dataset.id);
      });
    });
  }

  private obtenerIdDrag(e: DragEvent): string | null {
    if (this.dragId) return this.dragId;
    return (
      e.dataTransfer?.getData('application/x-estok-contenedor') ||
      e.dataTransfer?.getData('application/x-estok-objeto') ||
      e.dataTransfer?.getData('text/plain') ||
      null
    );
  }

  private async procesarDropEnContenedor(e: DragEvent, targetId?: string, casillero?: { fila: number; col: number }): Promise<void> {
    const id = this.obtenerIdDrag(e);
    if (!id || !targetId) return;

    // Ítems individuales: se reubican dentro del contenedor (casillero opcional)
    if (this.dragTipo === 'objeto') {
      await this.moverObjeto(id, targetId, casillero);
      return;
    }

    if (id === targetId) {
      this.toast('⚠️ No podés soltar un contenedor dentro de sí mismo.');
      return;
    }
    const padre = this.contenedoresPorId.get(targetId);
    if (!padre) return;
    if (this.esAncestro(id, targetId)) {
      this.toast('⚠️ No podés soltar un contenedor dentro de sus propios sub-contenedores.');
      return;
    }
    await this.moverContenedor(id, {
      ubicacion: padre.ubicacion,
      parent_contenedor: targetId,
      parent_grid_row: casillero?.fila ?? null,
      parent_grid_col: casillero?.col ?? null,
    });
  }

  private async procesarDropEnUbicacion(e: DragEvent, locId?: string): Promise<void> {
    const id = this.obtenerIdDrag(e);
    if (!id || !locId) return;
    if (this.dragTipo === 'objeto') {
      await this.moverObjetoAubicacion(id, locId);
      return;
    }
    // Al soltar en una ubicación el contenedor pasa a raíz: se limpian las
    // coordenadas de casillero (ya no hay contenedor padre).
    await this.moverContenedor(id, {
      ubicacion: locId,
      parent_contenedor: null,
      parent_grid_row: null,
      parent_grid_col: null,
    });
  }

  /** True si `posibleDescendienteId` está dentro del subárbol de `padreId`. */
  private esAncestro(padreId: string, posibleDescendienteId: string): boolean {
    let cursor = this.contenedoresPorId.get(posibleDescendienteId);
    const vistos = new Set<string>();
    while (cursor?.parent_contenedor) {
      if (vistos.has(cursor.parent_contenedor)) return false;
      vistos.add(cursor.parent_contenedor);
      if (cursor.parent_contenedor === padreId) return true;
      cursor = this.contenedoresPorId.get(cursor.parent_contenedor);
    }
    return false;
  }

  private marcarActivo(el: HTMLElement, activo: boolean): void {
    el.classList.toggle('dnd-drop-activo', activo);
  }

  private limpiarFeedback(): void {
    document.querySelectorAll('.dnd-drop-activo').forEach((el) => el.classList.remove('dnd-drop-activo'));
    document.querySelectorAll('.dnd-contenedor').forEach((el) => el.classList.remove('opacity-50'));
  }

  // ---------------------------------------------------------------------------
  // PERSISTENCIA: PUT /api/contenedores/{id}/ y /api/objetos/{id}/
  // ---------------------------------------------------------------------------

  private async moverContenedor(
    id: string,
    payload: {
      ubicacion: string;
      parent_contenedor: string | null;
      parent_grid_row?: number | null;
      parent_grid_col?: number | null;
    },
  ): Promise<void> {
    const contenedor = this.contenedoresPorId.get(id);
    if (!contenedor) return;

    // Enteros válidos (1-based) para las coordenadas de sección.
    const filaNueva = payload.parent_grid_row != null ? Math.floor(Number(payload.parent_grid_row)) : null;
    const colNueva = payload.parent_grid_col != null ? Math.floor(Number(payload.parent_grid_col)) : null;

    // No-op si ya está exactamente en el mismo lugar (incluye coordenadas)
    const parentActual = contenedor.parent_contenedor || null;
    const filaActual = contenedor.parent_grid_row ?? null;
    const colActual = contenedor.parent_grid_col ?? null;
    if (
      contenedor.ubicacion === payload.ubicacion &&
      parentActual === payload.parent_contenedor &&
      filaActual === filaNueva &&
      colActual === colNueva
    ) {
      this.toast('ℹ️ El contenedor ya está en ese lugar.');
      return;
    }

    // Optimista: actualiza el modelo en memoria y re-renderiza para que el
    // minimapa superior se ilumine en naranja (#f97316) en vivo.
    contenedor.ubicacion = payload.ubicacion;
    contenedor.parent_contenedor = payload.parent_contenedor;
    contenedor.parent_grid_row = filaNueva;
    contenedor.parent_grid_col = colNueva;
    // UI OPTIMISTA DE LA CANASTA: la misma relación se anota en el overlay de
    // `bandejaAsignacionLocal.ts` para que la columna «📦 Cajas y Muebles» se
    // re-evalúe YA. Con «Mostrar todas las cajas» desmarcado la caja sale de
    // «Cajas sueltas» (ya tiene contenedor padre) sin esperar al servidor; con el
    // checkbox marcado sigue visible como parte del inventario general. Si el
    // destino es una HABITACIÓN (sin padre) la caja vuelve a ser raíz suelta.
    if (payload.parent_contenedor) {
      registrarAsignacionLocal({ id, tipoEntidad: 'caja', destinoId: payload.parent_contenedor });
    } else {
      olvidarAsignacionLocal({ id, tipoEntidad: 'caja' });
    }
    this.render();

    try {
      const res = await fetch(`${API_BASE_URL}/contenedores/${id}/`, {
        method: 'PUT',
        headers: { ...getAuthHeaders(), 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ubicacion: payload.ubicacion,
          parent_contenedor: payload.parent_contenedor,
          parent_grid_row: filaNueva,
          parent_grid_col: colNueva,
        }),
      });
      if (res.status === 401) {
        window.location.href = '/login';
        return;
      }
      if (res.ok) {
        this.toast(`✅ «${contenedor.nombre}» movido correctamente.`);
        // LATIDO GLOBAL: la canasta «🧺 Elementos por ubicar», los visores y
        // /objetos se repintan sin F5. Sin este aviso la caja recién guardada
        // dentro de un estante seguía listada entre las «Cajas sueltas» hasta
        // recargar la página (el tablero sólo repintaba su propio modelo).
        window.dispatchEvent(new CustomEvent('estok:espacios-cambiados'));
        notificarObjetosCambiados({ id });
      } else {
        const err = await res.json().catch(() => ({}));
        this.toast('❌ ' + this.extraerError(err));
        // ROLLBACK de la UI optimista: sin persistencia la caja conserva su
        // lugar anterior y vuelve a su columna de la canasta.
        olvidarAsignacionLocal({ id, tipoEntidad: 'caja' });
        // Refresco de FONDO: el error de la API se informa por toast, pero el
        // tablero se re-lectura SIN apagar el mapa con el spinner global.
        await this.cargar({ silencioso: true });
      }
    } catch {
      this.toast('❌ Error de conexión al mover el contenedor.');
      olvidarAsignacionLocal({ id, tipoEntidad: 'caja' });
      await this.cargar({ silencioso: true });
    }
  }

  /** Reubica un objeto individual en un contenedor/casillero (PUT /objetos/{id}/). */
  private async moverObjeto(id: string, targetContenedorId: string, casillero?: { fila: number; col: number }): Promise<void> {
    const fila = casillero?.fila != null ? Math.floor(Number(casillero.fila)) : null;
    const col = casillero?.col != null ? Math.floor(Number(casillero.col)) : null;
    try {
      const res = await fetch(`${API_BASE_URL}/objetos/${id}/`, {
        method: 'PUT',
        headers: { ...getAuthHeaders(), 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contenedor: targetContenedorId,
          parent_grid_row: fila,
          parent_grid_col: col,
        }),
      });
      if (res.status === 401) {
        window.location.href = '/login';
        return;
      }
      if (res.ok) {
        this.toast('✅ Objeto reubicado en el casillero.');
        await this.cargar({ silencioso: true });
        // LATIDO ÚNICO: evento local + marca cross-tab para que /objetos (con su
        // buscador) y las demás pantallas reconsulten el inventario al instante.
        notificarObjetosCambiados({ id });
      } else {
        const err = await res.json().catch(() => ({}));
        this.toast('❌ ' + this.extraerError(err));
      }
    } catch {
      this.toast('❌ Error de conexión al mover el objeto.');
    }
  }

  /** Saca un objeto del contenedor y lo ancla a una ubicación raíz. */
  private async moverObjetoAubicacion(id: string, locId: string): Promise<void> {
    try {
      const res = await fetch(`${API_BASE_URL}/objetos/${id}/`, {
        method: 'PUT',
        headers: { ...getAuthHeaders(), 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contenedor: null,
          ubicacion: locId,
          parent_grid_row: null,
          parent_grid_col: null,
        }),
      });
      if (res.status === 401) {
        window.location.href = '/login';
        return;
      }
      if (res.ok) {
        this.toast('✅ Objeto anclado a la ubicación.');
        await this.cargar({ silencioso: true });
        notificarObjetosCambiados({ id });
      } else {
        const err = await res.json().catch(() => ({}));
        this.toast('❌ ' + this.extraerError(err));
      }
    } catch {
      this.toast('❌ Error de conexión al mover el objeto.');
    }
  }

  // ---------------------------------------------------------------------------
  // ESCALA DE HABITACIONES (Nivel 2) - NumericUp/Down de Filas/Columnas
  // Persisten vía PUT /api/ubicaciones/{id}/ con grid_rowspan / grid_colspan.
  // ---------------------------------------------------------------------------

  private cambiarEscalaUbicacion(id: string, eje: 'colspan' | 'rowspan', delta: number): void {
    const u = this.ubicaciones.find((x) => x.id === id);
    if (!u) return;
    const actual = eje === 'colspan' ? (u.grid_colspan || 1) : (u.grid_rowspan || 1);
    const nuevo = acotar(actual + delta, 1, 12);
    if (nuevo === actual) return;
    void this.persistirEscalaUbicacion(u, eje, nuevo);
  }

  private async persistirEscalaUbicacion(u: UbicacionDnD, eje: 'colspan' | 'rowspan', valor: number): Promise<void> {
    if (eje === 'colspan') u.grid_colspan = valor;
    else u.grid_rowspan = valor;
    this.render();
    try {
      const res = await fetch(`${API_BASE_URL}/ubicaciones/${u.id}/`, {
        method: 'PUT',
        headers: { ...getAuthHeaders(), 'Content-Type': 'application/json' },
        body: JSON.stringify(eje === 'colspan' ? { grid_colspan: valor } : { grid_rowspan: valor }),
      });
      if (res.status === 401) {
        window.location.href = '/login';
        return;
      }
      if (res.ok) {
        this.toast(`✅ «${u.nombre}» reescalada (${eje === 'colspan' ? 'ancho' : 'alto'} = ${valor}).`);
      } else {
        const err = await res.json().catch(() => ({}));
        this.toast('❌ ' + this.extraerError(err));
        await this.cargar({ silencioso: true });
      }
    } catch {
      this.toast('❌ Error de conexión al reescalar la habitación.');
      await this.cargar({ silencioso: true });
    }
  }

  private enlazarEscalaUbicacion(): void {
    document.querySelectorAll<HTMLElement>('[data-ubi-escala]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.dataset.ubicacion;
        const eje = btn.dataset.eje as 'colspan' | 'rowspan';
        const delta = btn.dataset.escala === 'mas' ? 1 : -1;
        if (id && (eje === 'colspan' || eje === 'rowspan')) this.cambiarEscalaUbicacion(id, eje, delta);
      });
    });
  }

  // ---------------------------------------------------------------------------
  // CONTROLES NUMÉRICOS ASIMÉTRICOS (NumericUp/Down de Filas y Columnas)
  // ---------------------------------------------------------------------------

  private enlazarCasilleros(): void {
    // Filas globales: botones − / +
    document.querySelectorAll<HTMLElement>('[data-num-filas]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.dataset.contenedor;
        if (!id) return;
        const c = this.contenedoresPorId.get(id);
        if (!c) return;
        const actual = this.filasDe(c);
        const delta = btn.dataset.numFilas === 'mas' ? 1 : -1;
        const nuevo = acotar(actual + delta, 1, 12);
        if (nuevo === actual) return;
        void this.cambiarFilas(c, nuevo);
      });
    });

    // Filas globales: input numérico
    document.querySelectorAll<HTMLElement>('[data-num-filas-input]').forEach((input) => {
      input.addEventListener('change', () => {
        const id = (input as HTMLInputElement).dataset.numFilasInput;
        if (!id) return;
        const c = this.contenedoresPorId.get(id);
        if (!c) return;
        const nuevo = acotar(Number((input as HTMLInputElement).value), 1, 12);
        void this.cambiarFilas(c, nuevo);
      });
    });

    // Columnas exclusivas por fila: botones − / +
    document.querySelectorAll<HTMLElement>('[data-num-cols]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.dataset.contenedor;
        const fila = Number(btn.dataset.fila);
        if (!id || !fila) return;
        const c = this.contenedoresPorId.get(id);
        if (!c) return;
        const actual = this.columnasDeFila(c)[fila - 1];
        const delta = btn.dataset.numCols === 'mas' ? 1 : -1;
        const nuevo = acotar(actual + delta, 1, 12);
        if (nuevo === actual) return;
        void this.cambiarColumnasFila(c, fila, nuevo);
      });
    });

    // Columnas exclusivas por fila: input numérico
    document.querySelectorAll<HTMLElement>('[data-num-cols-input]').forEach((input) => {
      input.addEventListener('change', () => {
        const id = (input as HTMLInputElement).dataset.numColsInput;
        const fila = Number((input as HTMLInputElement).dataset.fila);
        if (!id || !fila) return;
        const c = this.contenedoresPorId.get(id);
        if (!c) return;
        const nuevo = acotar(Number((input as HTMLInputElement).value), 1, 12);
        void this.cambiarColumnasFila(c, fila, nuevo);
      });
    });
  }

  /** Cambia la cantidad de Filas globales y ajusta el arreglo de columnas por fila. */
  private async cambiarFilas(c: ContenedorDnD, filas: number): Promise<void> {
    const actual = this.columnasDeFila(c);
    const fallback = acotar(Number(c.grid_columnas) || 3, 1, 12);
    const config: number[] = [];
    for (let i = 0; i < filas; i++) config.push(actual[i] ?? fallback);
    c.grid_filas = filas;
    c.grid_filas_config = config;
    await this.persistirGrilla(c);
  }

  /** Cambia la cantidad de Columnas (casilleros) exclusivas de una fila puntual. */
  private async cambiarColumnasFila(c: ContenedorDnD, fila: number, columnas: number): Promise<void> {
    const config = this.columnasDeFila(c);
    config[fila - 1] = columnas;
    c.grid_filas_config = config;
    await this.persistirGrilla(c);
  }

  /** Persiste la grilla asimétrica del contenedor y refresca el lienzo en vivo. */
  private async persistirGrilla(c: ContenedorDnD): Promise<void> {
    try {
      const res = await fetch(`${API_BASE_URL}/contenedores/${c.id}/`, {
        method: 'PUT',
        headers: { ...getAuthHeaders(), 'Content-Type': 'application/json' },
        body: JSON.stringify({
          grid_filas: c.grid_filas,
          grid_columnas: c.grid_columnas,
          grid_filas_config: c.grid_filas_config,
        }),
      });
      if (res.status === 401) {
        window.location.href = '/login';
        return;
      }
      if (res.ok) {
        const data = await res.json();
        c.grid_filas = Number(data.grid_filas) || c.grid_filas;
        c.grid_columnas = Number(data.grid_columnas) || c.grid_columnas;
        c.grid_filas_config = Array.isArray(data.grid_filas_config) ? data.grid_filas_config : c.grid_filas_config;
        this.toast(`✅ Grilla de «${c.nombre}» actualizada (asimétrica).`);
        this.render();
      } else {
        const err = await res.json().catch(() => ({}));
        this.toast('❌ ' + this.extraerError(err));
        await this.cargar({ silencioso: true });
      }
    } catch {
      this.toast('❌ Error de conexión al guardar la grilla.');
      await this.cargar({ silencioso: true });
    }
  }

  // ---------------------------------------------------------------------------
  // ELIMINAR (evita regresión de funcionalidad de las listas anteriores)
  // ---------------------------------------------------------------------------

  private enlazarEliminar(): void {
    document.querySelectorAll<HTMLElement>('.dnd-eliminar-contenedor').forEach((btn) => {
      btn.addEventListener('click', async (e) => {
        e.stopPropagation();
        const id = btn.dataset.id;
        const nombre = btn.dataset.nombre;
        if (!id || !confirm(`¿Eliminar el contenedor "${nombre}"?\nSus sub-contenedores pasarán a nivel raíz.`)) return;
        try {
          const res = await fetch(`${API_BASE_URL}/contenedores/${id}/`, { method: 'DELETE', headers: getAuthHeaders() });
          if (res.ok || res.status === 204) {
            this.toast('🗑 Contenedor eliminado.');
            await this.cargar({ silencioso: true });
          } else {
            const err = await res.json().catch(() => ({}));
            this.toast('❌ ' + this.extraerError(err));
          }
        } catch {
          this.toast('❌ Error de conexión al eliminar.');
        }
      });
    });

    document.querySelectorAll<HTMLElement>('.dnd-eliminar-ubicacion').forEach((btn) => {
      btn.addEventListener('click', async (e) => {
        e.stopPropagation();
        const id = btn.dataset.id;
        const nombre = btn.dataset.nombre;
        if (!id || !confirm(`¿Eliminar la ubicación "${nombre}"?\n⚠️ Sus contenedores y sub-contenedores se eliminarán en cascada.`)) return;
        try {
          const res = await fetch(`${API_BASE_URL}/ubicaciones/${id}/`, { method: 'DELETE', headers: getAuthHeaders() });
          if (res.ok || res.status === 204) {
            this.toast('🗑 Ubicación eliminada.');
            await this.cargar({ silencioso: true });
          } else {
            const err = await res.json().catch(() => ({}));
            this.toast('❌ ' + this.extraerError(err));
          }
        } catch {
          this.toast('❌ Error de conexión al eliminar.');
        }
      });
    });
  }

  // ---------------------------------------------------------------------------
  // EDICIÓN EN CALIENTE (PUT /api/{ubicaciones|contenedores}/{id}/ sin reload)
  // ---------------------------------------------------------------------------

  private enlazarEditar(): void {
    document.querySelectorAll<HTMLElement>('.dnd-editar-ubicacion').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const id = btn.dataset.id;
        if (!id) return;
        const u = this.ubicaciones.find((x) => x.id === id);
        if (u) this.abrirModalEditar('ubicacion', u);
      });
    });

    document.querySelectorAll<HTMLElement>('.dnd-editar-contenedor').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const id = btn.dataset.id;
        if (!id) return;
        const c = this.contenedoresPorId.get(id);
        if (c) this.abrirModalEditar('contenedor', c);
      });
    });
  }

  /** Muestra/oculta la cantidad del lote según el checkbox «Caja llena». */
  private sincronizarCantidadLote(): void {
    const check = document.getElementById('editarEstaLlena') as HTMLInputElement | null;
    const llena = Boolean(check && check.checked);
    document.getElementById('editarCantidadLoteRow')?.classList.toggle('hidden', !llena);
    if (!llena) {
      const input = document.getElementById('editarCantidadLote') as HTMLInputElement | null;
      if (input) input.value = '';
    }
  }

  private abrirModalEditar(tipo: 'ubicacion' | 'contenedor', entidad: EntidadEditable): void {
    const modal = document.getElementById('modalEditar');
    if (!modal) return;
    (document.getElementById('editarTitulo') as HTMLElement).textContent =
      tipo === 'ubicacion' ? '✏️ Editar Ubicación' : '✏️ Editar Contenedor';
    (document.getElementById('editarTipo') as HTMLInputElement).value = tipo;
    (document.getElementById('editarId') as HTMLInputElement).value = entidad.id;
    (document.getElementById('editarNombre') as HTMLInputElement).value = entidad.nombre;
    (document.getElementById('editarDescripcion') as HTMLTextAreaElement).value = entidad.descripcion || '';
    (document.getElementById('editarAlto') as HTMLInputElement).value = entidad.alto == null ? '' : String(entidad.alto);
    (document.getElementById('editarAncho') as HTMLInputElement).value = entidad.ancho == null ? '' : String(entidad.ancho);
    (document.getElementById('editarLargo') as HTMLInputElement).value = entidad.largo == null ? '' : String(entidad.largo);
    // Grilla interna de casilleros: solo para contenedores (ej. 3×3 armario)
    const grillaRow = document.getElementById('editarGrillaRow');
    if (grillaRow) {
      if (tipo === 'contenedor') {
        grillaRow.classList.remove('hidden');
        (document.getElementById('editarGridFilas') as HTMLInputElement).value =
          entidad.grid_filas == null ? '' : String(entidad.grid_filas);
        (document.getElementById('editarGridColumnas') as HTMLInputElement).value =
          entidad.grid_columnas == null ? '' : String(entidad.grid_columnas);
      } else {
        grillaRow.classList.add('hidden');
      }
    }
    // Mueble inmueble fijo: solo aplica a contenedores.
    const inmuebleRow = document.getElementById('editarInmuebleRow');
    const inmuebleCheck = document.getElementById('editarInmueble') as HTMLInputElement | null;
    if (inmuebleRow && inmuebleCheck) {
      if (tipo === 'contenedor') {
        inmuebleRow.classList.remove('hidden');
        inmuebleCheck.checked = Boolean(entidad.es_inmueble);
      } else {
        inmuebleRow.classList.add('hidden');
        inmuebleCheck.checked = false;
      }
    }
    // CAJA LLENA / LOTE EN FOTO: sólo para contenedores. La cantidad estimada
    // se despliega únicamente con el checkbox activo (visibilidad condicional).
    const cajaLlenaRow = document.getElementById('editarCajaLlenaRow');
    const cajaLlenaCheck = document.getElementById('editarEstaLlena') as HTMLInputElement | null;
    const cantidadLote = document.getElementById('editarCantidadLote') as HTMLInputElement | null;
    if (cajaLlenaRow && cajaLlenaCheck) {
      if (tipo === 'contenedor') {
        cajaLlenaRow.classList.remove('hidden');
        const estaLlena = tipo === 'contenedor' && 'esta_llena' in entidad
          ? Boolean((entidad as ContenedorDnD).esta_llena)
          : false;
        cajaLlenaCheck.checked = estaLlena;
        if (cantidadLote) {
          const cantidad = 'cantidad_objetos_lote' in entidad
            ? (entidad as ContenedorDnD).cantidad_objetos_lote
            : null;
          cantidadLote.value = cantidad == null ? '' : String(cantidad);
        }
        this.sincronizarCantidadLote();
      } else {
        cajaLlenaRow.classList.add('hidden');
        cajaLlenaCheck.checked = false;
        if (cantidadLote) cantidadLote.value = '';
        document.getElementById('editarCantidadLoteRow')?.classList.add('hidden');
      }
    }
    // 🎒 DECLARACIÓN DE MOVILIDAD (Lote 26): ya NO viaja por este modal. El
    // control canónico vive en el panel de portales, debajo de «Espacio Único»
    // del nivel activo (lib/muebleMovil.ts → PUT parcial al Contenedor).
    this.seccionFoto?.establecerTitulo(
      tipo === 'ubicacion' ? '📷 Foto de la Ubicación / Espacio' : '📷 Foto del Contenedor / Mueble',
    );
    this.precargarFoto(entidad.foto ?? null);
    // 🧾 MUEBLE / OBJETO DECLARADO: el formulario suma TODOS los campos del
    // Objeto espejo (Dueño, Categoría, Estado, Valor, Notas, patrimoniales y
    // fotos) y los precarga del backend al abrir la pieza.
    const esMuebleDeclarado = tipo === 'contenedor' && Boolean(entidad.declarado_movible);
    prepararSeccionObjeto(esMuebleDeclarado ? entidad.id : null, esMuebleDeclarado);
    const saveText = document.getElementById('editarSaveText');
    if (saveText) saveText.textContent = 'Guardar cambios';
    modal.classList.remove('hidden');
  }

  /**
   * Abre el modal técnico en MODO CREACIÓN para materializar un mueble nuevo en
   * una celda vacía del Visor de Habitación. Hereda las coordenadas exactas
   * (fila/columna) de esa celda y deja el checkbox "Mueble Inmueble" DESMARCADO
   * por defecto: el backend aplica la REGLA DE DUALIDAD (Contenedor + Objeto).
   */
  private abrirModalCrearMuebleEnCelda(detalle: { ubicacionId: string; fila: number; col: number; habitacionNombre?: string }): void {
    const modal = document.getElementById('modalEditar');
    if (!modal) return;
    this.celdaCreacionPendiente = detalle;
    const form = document.getElementById('editarForm') as HTMLFormElement | null;
    form?.reset();
    this.seccionFoto?.establecerTitulo('📷 Foto del Contenedor / Mueble');
    this.precargarFoto(null);
    // El alta todavía no tiene Objeto espejo: la sección de objeto no aplica.
    prepararSeccionObjeto(null, false);
    (document.getElementById('editarTitulo') as HTMLElement).textContent =
      `➕ Crear Caja en «${detalle.habitacionNombre || 'la habitación'}» · F${detalle.fila}·C${detalle.col}`;
    (document.getElementById('editarTipo') as HTMLInputElement).value = 'contenedor';
    (document.getElementById('editarId') as HTMLInputElement).value = '';
    // Grilla interna del mueble (Filas × Columnas) con valores iniciales útiles.
    const grillaRow = document.getElementById('editarGrillaRow');
    grillaRow?.classList.remove('hidden');
    const gridFilas = document.getElementById('editarGridFilas') as HTMLInputElement | null;
    const gridColumnas = document.getElementById('editarGridColumnas') as HTMLInputElement | null;
    if (gridFilas) gridFilas.value = '2';
    if (gridColumnas) gridColumnas.value = '3';
    // Checkbox "Mueble Inmueble" desmarcado → mueble MUDABLE (dualidad activa).
    const inmuebleRow = document.getElementById('editarInmuebleRow');
    inmuebleRow?.classList.remove('hidden');
    const inmuebleCheck = document.getElementById('editarInmueble') as HTMLInputElement | null;
    if (inmuebleCheck) inmuebleCheck.checked = false;
    // CAJA LLENA / LOTE: una caja nueva nace con espacio disponible (sin lote).
    document.getElementById('editarCajaLlenaRow')?.classList.remove('hidden');
    const cajaLlenaCheck = document.getElementById('editarEstaLlena') as HTMLInputElement | null;
    if (cajaLlenaCheck) cajaLlenaCheck.checked = false;
    this.sincronizarCantidadLote();
    // 🎒 DECLARACIÓN DE MOVILIDAD (Lote 26): el modal ya no la gestiona. La pieza
    // nace como ARQUITECTURA (default False del modelo) y el operador la declara
    // «Mueble Móvil / Objeto» en el disyuntor del panel, debajo de «Espacio Único».
    // Lote 31 · punto 3 · ESTANDARIZACIÓN SEMÁNTICA: el botón que materializa el
    // Contenedor (POST /api/contenedores/) se llama «Crear Caja» y ya no «Crear
    // espacio»: «Espacio» es una sub-división estructural del cuarto («➕ Crear
    // Espacio» del lienzo elástico) y esa ambigüedad confundía la interfaz.
    const saveText = document.getElementById('editarSaveText');
    if (saveText) saveText.textContent = 'Crear Caja';
    const error = document.getElementById('editarFormError');
    if (error) error.classList.add('hidden');
    modal.classList.remove('hidden');
    // preventScroll: abrir el modal no debe desplazar el viewport en iOS.
    (document.getElementById('editarNombre') as HTMLInputElement | null)?.focus({ preventScroll: true });
  }

  /**
   * POST /api/contenedores/ (modal en modo creación): persiste el Contenedor en
   * la celda exacta (ubicacion + parent_grid_row/col) de la que vino el pedido.
   * Con "Mueble Inmueble" desmarcado el backend inserta además el registro
   * espejo en Objeto (ítem de stock 100% mudable en el módulo de Mudanzas).
   */
  private async enviarFormCrearMuebleEnCelda(form: HTMLFormElement): Promise<void> {
    const pendiente = this.celdaCreacionPendiente;
    if (!pendiente) return;
    const nombre = (document.getElementById('editarNombre') as HTMLInputElement).value.trim();
    const descripcion = (document.getElementById('editarDescripcion') as HTMLTextAreaElement).value.trim();
    const alto = (document.getElementById('editarAlto') as HTMLInputElement).value;
    const ancho = (document.getElementById('editarAncho') as HTMLInputElement).value;
    const largo = (document.getElementById('editarLargo') as HTMLInputElement).value;
    const gridFilas = (document.getElementById('editarGridFilas') as HTMLInputElement).value;
    const gridColumnas = (document.getElementById('editarGridColumnas') as HTMLInputElement).value;
    const esInmueble = (document.getElementById('editarInmueble') as HTMLInputElement).checked;
    // 🎒 La movilidad NO se declara en este modal (Lote 26): el POST crea la pieza
    // como ARQUITECTURA (default False del modelo) y el disyuntor del panel de
    // portales la declara en caliente (lib/muebleMovil.ts).

    if (!nombre) {
      this.formError('editarFormError', 'El nombre es obligatorio.');
      return;
    }

    const formData = new FormData();
    formData.append('nombre', nombre);
    formData.append('descripcion', descripcion);
    formData.append('ubicacion', pendiente.ubicacionId);
    formData.append('parent_grid_row', String(pendiente.fila));
    formData.append('parent_grid_col', String(pendiente.col));
    if (alto !== '') formData.append('alto', alto);
    if (ancho !== '') formData.append('ancho', ancho);
    if (largo !== '') formData.append('largo', largo);
    if (gridFilas !== '') formData.append('grid_filas', gridFilas);
    if (gridColumnas !== '') formData.append('grid_columnas', gridColumnas);
    formData.append('es_inmueble', esInmueble ? 'true' : 'false');
    // CAJA LLENA / LOTE EN FOTO (cantidad vacía → 0: el badge la ignora).
    const estaLlenaCreacion = Boolean(
      (document.getElementById('editarEstaLlena') as HTMLInputElement | null)?.checked,
    );
    const cantidadLoteCreacion =
      (document.getElementById('editarCantidadLote') as HTMLInputElement | null)?.value.trim() || '';
    formData.append('esta_llena', estaLlenaCreacion ? 'true' : 'false');
    formData.append(
      'cantidad_objetos_lote',
      estaLlenaCreacion && cantidadLoteCreacion !== '' ? cantidadLoteCreacion : '0',
    );
    const foto = this.fotoSeleccionada;
    if (foto) formData.append('foto', foto);
    const estokId = getEstokActivoId();
    if (estokId) formData.append('estok', estokId);

    // Sin Content-Type manual: el navegador fija el boundary de multipart/form-data.
    this.setGuardando('editar', true);
    try {
      const res = await enviarFormData('/contenedores/', formData);
      if (res.status === 401) {
        window.location.href = '/login';
        return;
      }
      if (res.ok) {
        this.celdaCreacionPendiente = null;
        this.cerrarModal('editar');
        form.reset();
        this.toast(`✅ Caja «${nombre}» creada en F${pendiente.fila}·C${pendiente.col}.`);
        window.dispatchEvent(new CustomEvent('estok:espacios-cambiados'));
      } else {
        const err = await res.json().catch(() => ({}));
        this.formError('editarFormError', this.extraerError(err));
      }
    } catch {
      this.formError('editarFormError', 'Error de conexión al crear la caja.');
    } finally {
      this.setGuardando('editar', false);
    }
  }

  private async enviarFormEditar(e: Event): Promise<void> {
    e.preventDefault();
    const form = e.target as HTMLFormElement;
    const tipo = (document.getElementById('editarTipo') as HTMLInputElement).value as 'ubicacion' | 'contenedor';
    const id = (document.getElementById('editarId') as HTMLInputElement).value;
    // Modo CREACIÓN (botón "➕ Crear mueble aquí" de una celda vacía del Visor):
    // editarId vacío + contexto de celda pendiente → POST en lugar de PUT.
    if (tipo === 'contenedor' && id === '' && this.celdaCreacionPendiente) {
      await this.enviarFormCrearMuebleEnCelda(form);
      return;
    }
    const nombre = (document.getElementById('editarNombre') as HTMLInputElement).value.trim();
    const descripcion = (document.getElementById('editarDescripcion') as HTMLTextAreaElement).value.trim();
    const alto = (document.getElementById('editarAlto') as HTMLInputElement).value;
    const ancho = (document.getElementById('editarAncho') as HTMLInputElement).value;
    const largo = (document.getElementById('editarLargo') as HTMLInputElement).value;
    const gridFilas = (document.getElementById('editarGridFilas') as HTMLInputElement).value;
    const gridColumnas = (document.getElementById('editarGridColumnas') as HTMLInputElement).value;
    const esInmueble = (document.getElementById('editarInmueble') as HTMLInputElement).checked;
    // 🎒 La movilidad NO se declara en este modal (Lote 26): se gestiona con el
    // disyuntor del panel de portales, debajo de «Espacio Único» del nivel activo.
    // Este PUT conserva el flag vigente en la base (no lo pisa).

    if (!nombre) {
      this.formError('editarFormError', 'El nombre es obligatorio.');
      return;
    }

    const recurso = tipo === 'ubicacion' ? 'ubicaciones' : 'contenedores';
    const formData = new FormData();
    formData.append('nombre', nombre);
    formData.append('descripcion', descripcion);
    if (alto !== '') formData.append('alto', alto);
    if (ancho !== '') formData.append('ancho', ancho);
    if (largo !== '') formData.append('largo', largo);
    if (tipo === 'contenedor' && gridFilas !== '') formData.append('grid_filas', gridFilas);
    if (tipo === 'contenedor' && gridColumnas !== '') formData.append('grid_columnas', gridColumnas);
    if (tipo === 'contenedor') formData.append('es_inmueble', esInmueble ? 'true' : 'false');
    // CAJA LLENA / LOTE EN FOTO: sólo contenedores. Al destildar, la cantidad
    // viaja como 0 y el backend la normaliza a null.
    const estaLlena = Boolean(
      (document.getElementById('editarEstaLlena') as HTMLInputElement | null)?.checked,
    );
    const cantidadLote =
      (document.getElementById('editarCantidadLote') as HTMLInputElement | null)?.value.trim() || '';
    if (tipo === 'contenedor') {
      formData.append('esta_llena', estaLlena ? 'true' : 'false');
      formData.append('cantidad_objetos_lote', estaLlena && cantidadLote !== '' ? cantidadLote : '0');
    }
    // FOTO del modal técnico: el File elegido (cámara o galería) viaja en este
    // mismo PUT multipart. Si el operador pulsó «🗑️ Eliminar foto», se envía
    // `foto=''` y el backend (FotoPortadaField) limpia la portada.
    if (this.fotoSeleccionada) formData.append('foto', this.fotoSeleccionada);
    else if (this.fotoEliminada) formData.append('foto', '');

    // 🧾 PUT UNIFICADO DEL ESPACIO: los datos técnicos del Contenedor y las
    // propiedades del Objeto espejo viajan en la MISMA petición. El backend
    // reconoce el bloque por el prefijo `objeto_` y lo persiste en la misma
    // transacción (Dueño, Categoría, Estado, Valor, Notas, patrimoniales y
    // fotos de galería/cámara).
    const bloqueObjeto = recolectarSeccionObjeto();
    if (bloqueObjeto) {
      Object.entries(bloqueObjeto.datos).forEach(([clave, valor]) => {
        formData.append(`objeto_${clave}`, valor);
      });
      bloqueObjeto.fotos.forEach((foto) => formData.append('objeto_fotos', foto));
    }

    // Al cambiar las filas globales en el modal se reescala la configuración
    // asimétrica (grid_filas_config) para no perder las columnas por fila.
    let configNuevo: number[] | null = null;
    if (tipo === 'contenedor') {
      const c = this.contenedoresPorId.get(id);
      const filasNuevas = Number(gridFilas);
      if (c && Number.isFinite(filasNuevas) && filasNuevas > 0 && filasNuevas !== this.filasDe(c)) {
        const actual = this.columnasDeFila(c);
        const fallback = Number(gridColumnas) || 3;
        const nuevo: number[] = [];
        for (let i = 0; i < filasNuevas; i++) nuevo.push(actual[i] ?? fallback);
        configNuevo = nuevo;
        formData.append('grid_filas_config', JSON.stringify(nuevo));
      }
    }

    const estokId = getEstokActivoId();
    if (estokId) formData.append('estok', estokId);

    // Sin Content-Type manual: el navegador fija el boundary de multipart/form-data.
    this.setGuardando('editar', true);
    try {
      const res = await enviarFormData(`/${recurso}/${id}/`, formData, 'PUT');
      if (res.status === 401) {
        window.location.href = '/login';
        return;
      }
      if (res.ok) {
        const actualizado = (await res.json().catch(() => null)) as (EntidadEditable & { foto?: string | null }) | null;
        // `foto: null` es una respuesta válida («se eliminó»): sólo se conserva
        // la anterior cuando el backend NO informó el campo.
        const fotoInformada = actualizado && 'foto' in actualizado
          ? actualizado.foto ?? null
          : undefined;
        const altoVal = alto !== '' ? alto : null;
        const anchoVal = ancho !== '' ? ancho : null;
        const largoVal = largo !== '' ? largo : null;

        // Modelo en memoria: mantiene el Drag & Drop coherente tras el rename.
        if (tipo === 'ubicacion') {
          const u = this.ubicaciones.find((x) => x.id === id);
          if (u) {
            u.nombre = nombre;
            u.descripcion = descripcion;
            u.alto = altoVal;
            u.ancho = anchoVal;
            u.largo = largoVal;
            if (fotoInformada !== undefined) u.foto = fotoInformada;
          }
        } else {
          const c = this.contenedoresPorId.get(id);
          if (c) {
            c.nombre = nombre;
            c.descripcion = descripcion;
            c.alto = altoVal;
            c.ancho = anchoVal;
            c.largo = largoVal;
            if (fotoInformada !== undefined) c.foto = fotoInformada;
            if (gridFilas !== '') c.grid_filas = Number(gridFilas);
            if (gridColumnas !== '') c.grid_columnas = Number(gridColumnas);
            if (configNuevo) c.grid_filas_config = configNuevo;
            c.es_inmueble = esInmueble;
            // CAJA LLENA / LOTE: mantiene el modelo en memoria coherente con el
            // POST/PUT para que el badge de la tarjeta se repinte sin refetch.
            c.esta_llena = estaLlena;
            c.cantidad_objetos_lote = estaLlena && cantidadLote !== '' ? Number(cantidadLote) : null;
          }
        }

        this.cerrarModal('editar');
        form.reset();
        this.toast(`✏️ «${nombre}» actualizado.`);
        this.render();
      } else {
        const err = await res.json().catch(() => ({}));
        this.formError('editarFormError', this.extraerError(err));
      }
    } catch {
      this.formError('editarFormError', 'Error de conexión.');
    } finally {
      this.setGuardando('editar', false);
    }
  }

  /** Devuelve el HTML de la línea de medidas para las tarjetas. */
  private medidasHtml(e: EntidadEditable, tipo: 'ubicacion' | 'contenedor'): string {
    const med = formatearMedidas(e);
    return `<p class="text-[11px] text-gray-400 mt-0.5 ${med ? '' : 'hidden'}" data-medidas-${tipo}="${e.id}">${med ? `📐 ${med} cm` : ''}</p>`;
  }

  // ---------------------------------------------------------------------------
  // ESTADOS (loading / error)
  // ---------------------------------------------------------------------------

  private mostrarCargando(): void {
    document.getElementById('loadingState')?.classList.remove('hidden');
    document.getElementById('errorState')?.classList.add('hidden');
  }

  private ocultarCargando(): void {
    document.getElementById('loadingState')?.classList.add('hidden');
  }

  private mostrarError(msg: string): void {
    document.getElementById('errorState')?.classList.remove('hidden');
    const msgEl = document.getElementById('errorMessage');
    if (msgEl) msgEl.textContent = msg;
  }

  private ocultarError(): void {
    document.getElementById('errorState')?.classList.add('hidden');
  }

  /**
   * Precarga la miniatura de la foto actual (o el recuadro vacío) y resetea el
   * estado de borrado. La foto elegida viaja recién en el submit del formulario.
   */
  private precargarFoto(fotoUrl: string | null): void {
    this.fotoSeleccionada = null;
    this.fotoEliminada = false;
    this.seccionFoto?.mostrarFoto(fotoUrl);
  }

  /**
   * Monta el bloque «📷 Foto del Contenedor / Mueble» (una sola implementación
   * compartida con el escáner QR: lib/fotoPortadaContenedor.ts) dentro de
   * #editarFotoHost. El archivo NO se sube acá: se retiene en
   * `fotoSeleccionada` y viaja en el MISMO PUT del formulario; «Eliminar» sólo
   * marca `fotoEliminada` para que el submit mande `foto=''` (borrado).
   */
  private montarSeccionFotoEditar(): void {
    const host = document.getElementById('editarFotoHost');
    if (!host) return;
    this.seccionFoto = crearSeccionFotoPortada({
      alElegirArchivo: (archivo) => {
        this.fotoSeleccionada = archivo;
        this.fotoEliminada = false;
      },
      alEliminar: () => {
        this.fotoSeleccionada = null;
        this.fotoEliminada = true;
      },
    });
    host.replaceChildren(this.seccionFoto.nodo);
  }

  // ---------------------------------------------------------------------------
  // TOAST
  // ---------------------------------------------------------------------------

  private toast(mensaje: string): void {
    // ÚNICA implementación (lib/mapa/mapaQueries.ts → lib/toastFijo.ts):
    // contenedor position:fixed, z-index 9999 y pointer-events:none → la alerta
    // no altera el layout ni mueve el scroll de la página.
    toastFijo(mensaje);
  }

  // ---------------------------------------------------------------------------
  // MODALES DE CREACIÓN
  // ---------------------------------------------------------------------------

  private enlazarBotonesHeader(): void {
    document.getElementById('nuevaUbicacionBtn')?.addEventListener('click', () => this.abrirModal('ubicacion'));
    document.getElementById('nuevoContenedorBtn')?.addEventListener('click', () => this.abrirModal('contenedor'));
  }

  private abrirModal(tipo: 'ubicacion' | 'contenedor'): void {
    const id = tipo === 'ubicacion' ? 'modalUbicacion' : 'modalContenedor';
    const modal = document.getElementById(id);
    modal?.classList.remove('hidden');
    const form = modal?.querySelector('form');
    form?.reset();
    const err = modal?.querySelector('[data-form-error]');
    if (err) err.classList.add('hidden');
    if (tipo === 'contenedor') this.llenarSelectUbicaciones();
  }

  private cerrarModal(tipo: 'ubicacion' | 'contenedor' | 'editar'): void {
    const id = tipo === 'ubicacion' ? 'modalUbicacion' : tipo === 'contenedor' ? 'modalContenedor' : 'modalEditar';
    document.getElementById(id)?.classList.add('hidden');
  }

  private enlazarModales(): void {
    document.querySelectorAll<HTMLElement>('[data-cerrar-modal]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const tipo = btn.getAttribute('data-cerrar-modal') as 'ubicacion' | 'contenedor' | 'editar' | null;
        if (tipo) this.cerrarModal(tipo);
      });
    });

    (['modalUbicacion', 'modalContenedor', 'modalEditar'] as const).forEach((idModal) => {
      document.getElementById(idModal)?.addEventListener('click', (e) => {
        if (e.target === document.getElementById(idModal)) {
          document.getElementById(idModal)?.classList.add('hidden');
        }
      });
    });

    (document.getElementById('ubiForm') as HTMLFormElement | null)?.addEventListener('submit', (e) => this.enviarFormUbicacion(e));
    (document.getElementById('conForm') as HTMLFormElement | null)?.addEventListener('submit', (e) => this.enviarFormContenedor(e));
    (document.getElementById('editarForm') as HTMLFormElement | null)?.addEventListener('submit', (e) => this.enviarFormEditar(e));

    // Visibilidad CONDICIONAL del campo del lote (se enlaza UNA sola vez).
    document.getElementById('editarEstaLlena')?.addEventListener('change', () => this.sincronizarCantidadLote());

    this.enlazarInputFoto('ubiFotoInput', 'ubiFotoLabel');
    this.enlazarInputFoto('conFotoInput', 'conFotoLabel');
    this.montarSeccionFotoEditar();
  }

  private enlazarInputFoto(inputId: string, labelId: string): void {
    const input = document.getElementById(inputId) as HTMLInputElement | null;
    const label = document.getElementById(labelId);
    input?.addEventListener('change', () => {
      const archivo = input.files?.[0];
      if (label) label.textContent = archivo ? archivo.name : 'Seleccionar foto';
    });
  }

  private llenarSelectUbicaciones(): void {
    const select = document.getElementById('conUbicacion') as HTMLSelectElement | null;
    if (!select) return;
    select.innerHTML = '<option value="">Seleccionar ubicación...</option>';
    for (const u of this.ubicaciones) {
      const opt = document.createElement('option');
      opt.value = u.id;
      opt.textContent = u.nombre;
      select.appendChild(opt);
    }
  }

  private async enviarFormUbicacion(e: Event): Promise<void> {
    e.preventDefault();
    const form = e.target as HTMLFormElement;
    const nombre = (document.getElementById('ubiNombre') as HTMLInputElement).value.trim();
    const descripcion = (document.getElementById('ubiDescripcion') as HTMLTextAreaElement).value.trim();
    if (!nombre) {
      this.formError('ubiFormError', 'El nombre es obligatorio.');
      return;
    }
    this.setGuardando('ubi', true);
    try {
      const formData = new FormData();
      formData.append('nombre', nombre);
      formData.append('descripcion', descripcion);
      const largo = (document.getElementById('ubiLargo') as HTMLInputElement).value;
      const ancho = (document.getElementById('ubiAncho') as HTMLInputElement).value;
      const alto = (document.getElementById('ubiAlto') as HTMLInputElement).value;
      if (largo) formData.append('largo', largo);
      if (ancho) formData.append('ancho', ancho);
      if (alto) formData.append('alto', alto);
      const foto = (document.getElementById('ubiFotoInput') as HTMLInputElement).files?.[0];
      if (foto) formData.append('foto', foto);
      // GEOMETRÍA FÍSICA: el plano descarta los espacios sin coordenadas `ui_*`
      // válidas (así no se inventan cajas que tapen ambientes reales). Una
      // ubicación nueva nace con una caja visible y movible en el lienzo.
      formData.append('ui_left', '6%');
      formData.append('ui_top', '8%');
      formData.append('ui_width', '28%');
      formData.append('ui_height', '24%');

      const res = await enviarFormData('/ubicaciones/', formData);
      if (res.ok) {
        this.cerrarModal('ubicacion');
        form.reset();
        this.toast('✅ Ubicación creada.');
        await this.cargar({ silencioso: true });
      } else {
        const err = await res.json().catch(() => ({}));
        this.formError('ubiFormError', this.extraerError(err));
      }
    } catch {
      this.formError('ubiFormError', 'Error de conexión.');
    } finally {
      this.setGuardando('ubi', false);
    }
  }

  private async enviarFormContenedor(e: Event): Promise<void> {
    e.preventDefault();
    const form = e.target as HTMLFormElement;
    const nombre = (document.getElementById('conNombre') as HTMLInputElement).value.trim();
    const descripcion = (document.getElementById('conDescripcion') as HTMLTextAreaElement).value.trim();
    const ubicacion = (document.getElementById('conUbicacion') as HTMLSelectElement).value;
    if (!nombre || !ubicacion) {
      this.formError('conFormError', 'Nombre y ubicación son obligatorios.');
      return;
    }
    this.setGuardando('con', true);
    try {
      const formData = new FormData();
      formData.append('nombre', nombre);
      formData.append('descripcion', descripcion);
      formData.append('ubicacion', ubicacion);
      const largo = (document.getElementById('conLargo') as HTMLInputElement).value;
      const ancho = (document.getElementById('conAncho') as HTMLInputElement).value;
      const alto = (document.getElementById('conAlto') as HTMLInputElement).value;
      if (largo) formData.append('largo', largo);
      if (ancho) formData.append('ancho', ancho);
      if (alto) formData.append('alto', alto);
      const foto = (document.getElementById('conFotoInput') as HTMLInputElement).files?.[0];
      if (foto) formData.append('foto', foto);

      const res = await enviarFormData('/contenedores/', formData);
      if (res.ok) {
        this.cerrarModal('contenedor');
        form.reset();
        this.toast('✅ Contenedor creado.');
        await this.cargar({ silencioso: true });
      } else {
        const err = await res.json().catch(() => ({}));
        this.formError('conFormError', this.extraerError(err));
      }
    } catch {
      this.formError('conFormError', 'Error de conexión.');
    } finally {
      this.setGuardando('con', false);
    }
  }

  private setGuardando(prefix: 'ubi' | 'con' | 'editar', guardando: boolean): void {
    const btn = document.getElementById(`${prefix}SaveBtn`) as HTMLButtonElement | null;
    const text = document.getElementById(`${prefix}SaveText`);
    const spinner = document.getElementById(`${prefix}SaveSpinner`);
    if (btn) btn.disabled = guardando;
    text?.classList.toggle('hidden', guardando);
    spinner?.classList.toggle('hidden', !guardando);
  }

  private formError(id: string, msg: string): void {
    const err = document.getElementById(id);
    if (!err) return;
    err.textContent = msg;
    err.classList.remove('hidden');
  }

  private extraerError(err: any): string {
    if (!err) return 'Error desconocido.';
    if (typeof err === 'string') return err;
    if (err.detail) return String(err.detail);
    if (err.non_field_errors) return String(Array.isArray(err.non_field_errors) ? err.non_field_errors[0] : err.non_field_errors);
    if (err.error) return String(err.error);
    const claves = Object.keys(err);
    if (claves.length) {
      return claves
        .map((k) => {
          const v = err[k];
          if (Array.isArray(v)) return `${k}: ${v[0]}`;
          return `${k}: ${String(v)}`;
        })
        .join(', ');
    }
    return 'Error desconocido.';
  }
}
