// =============================================================================
// MODELADOR 2D ADAPTABLE - LIENZO ELÁSTICO (render puro, genérico por ítem)
// -----------------------------------------------------------------------------
// Motor de render del rectángulo elástico reutilizable en TODOS los niveles:
//   - Nivel 1 (Planta Única): departamento de perímetro continuo (renderPlantaUnica).
//   - Nivel 2 (habitación): muebles como rectángulos libres (renderLienzoElastico).
//   - Nivel 3/4 (interior del mueble): estantes/cajones libres (renderLienzoElastico).
//
// El tipo de entrada es `ItemElastico` (id/nombre/ui_* + fusion_grupo), por lo
// que sirve tanto para Ubicación como para Contenedor. Los ítems se agrupan por
// `fusion_grupo` para renderizar los espacios en "L" como UN rectángulo continuo
// (un único contenedor div con la MISMA superficie nativa de un espacio común
// —mismo fondo, mismo contorno ámbar y misma sombra, sin tramas— y SIN bordes
// internos entre sus celdas: la adyacencia de hermanas se resuelve en
// ./plantaFusionSilueta.ts). El bloque
// fusionado conserva TODAS las capacidades de un espacio ordinario: checkbox de
// fusión encadenada, tirador elástico de esquina, renombrado y ÚNICAMENTE su
// propio 🗑️ (que borra la macro-estructura completa, sin partes huérfanas).
//
// Este módulo es 100% render (sin estado ni listeners). La interacción y la
// persistencia viven en ./plantaUnicaInteractivo.ts y ./plantaUnicaArrastre.ts.
// =============================================================================

import { escapeHtml } from './mapaJerarquico';
// CONTRATO ÚNICO DEL ARRASTRE: el tipo_entidad REAL de la tarjeta (caja | espacio).
import { tipoEntidadDeContenedor } from './arrastreEntidad';
import { estiloPerimetro, tiradoresPerimetro } from './perimetroElastico';
import { siluetaContinua, unirCeldasAdyacentes } from './plantaFusionSilueta';
import type { ItemElastico } from './lienzoElastico';
// FILTRO CENTRAL DEL LIENZO: el limbo «En Tránsito» (y cualquier espacio sin
// coordenadas físicas válidas) se descarta ACÁ, en el motor reutilizable, para
// que TODAS las pantallas que lo importan hereden el comportamiento.
import { esEspacioVirtual, tieneGeometriaPlano } from './ubicacionesVirtuales';
// CENTROIDE y ANCLA del bloque fusionado: FUENTE ÚNICA compartida con el
// selector de ubicación del formulario de Objetos (lib/minimapaEtiquetas.ts).
// Ninguno de los dos cálculos se duplica en otra pantalla.
import { anclaDeFusion, centroDeFusion } from './fusionCentroide';
// Iconografía de interfaz: rutas canónicas (WebP optimizados) en UN solo módulo.
import { ASSET_NUEVA_UBICACION } from './assetsUi';

// =============================================================================
// GEOMETRÍA ELÁSTICA (porcentajes sobre el lienzo del departamento)
// =============================================================================

/** Parsea un token CSS de posición en porcentaje (ej: '12%' → 12) acotado a 0..100. */
export function pctValor(valor: string | null | undefined, porDefecto: number): number {
  const s = (valor ?? '').trim();
  const m = /^(-?\d{1,3}(?:\.\d+)?)%$/.exec(s);
  if (!m) return porDefecto;
  const n = parseFloat(m[1]);
  return Number.isFinite(n) ? Math.max(0, Math.min(100, n)) : porDefecto;
}

export interface GeoLibre {
  left: number;
  top: number;
  width: number;
  height: number;
}

/**
 * Geometría elástica de un rectángulo libre. Un ítem "sin definir" (ui_height
 * por defecto 'auto') recibe una caja en cascada para que el usuario lo vea
 * dentro del plano la primera vez.
 */
export function geoDe(item: ItemElastico, indice = 0): GeoLibre {
  const sinDefinir = (item.ui_height ?? 'auto') === 'auto';
  return {
    left: pctValor(item.ui_left, 6 + (indice % 5) * 12),
    top: pctValor(item.ui_top, 8 + (indice % 4) * 16),
    width: sinDefinir ? 28 : pctValor(item.ui_width, 28),
    height: sinDefinir ? 24 : pctValor(item.ui_height, 24),
  };
}

// =============================================================================
// AGRUPACIÓN DE FUSIONES (espacios en "L")
// =============================================================================

export interface GrupoFusion {
  grupo: string;
  base: ItemElastico;
  miembros: ItemElastico[];
  caja: GeoLibre;
}

/** Separa los ítems en grupos fusionados (≥2) y rectángulos independientes. */
export function agruparFusiones(items: ItemElastico[]): {
  grupos: GrupoFusion[];
  sueltas: ItemElastico[];
} {
  const porGrupo = new Map<string, ItemElastico[]>();
  const sueltas: ItemElastico[] = [];
  items.forEach((item) => {
    const grupo = item.fusion_grupo;
    if (!grupo) {
      sueltas.push(item);
      return;
    }
    const arr = porGrupo.get(grupo) ?? [];
    arr.push(item);
    porGrupo.set(grupo, arr);
  });

  const grupos: GrupoFusion[] = [];
  porGrupo.forEach((miembros, grupo) => {
    // Un grupo con un solo miembro es una fusión huérfana: vuelve a "suelto".
    if (miembros.length < 2) {
      sueltas.push(miembros[0]);
      return;
    }
    const geos = miembros.map((m, i) => geoDe(m, i));
    const left = Math.min(...geos.map((g) => g.left));
    const top = Math.min(...geos.map((g) => g.top));
    const right = Math.max(...geos.map((g) => g.left + g.width));
    const bottom = Math.max(...geos.map((g) => g.top + g.height));
    grupos.push({
      grupo,
      base: miembros[0],
      miembros,
      caja: { left, top, width: Math.max(1, right - left), height: Math.max(1, bottom - top) },
    });
  });
  return { grupos, sueltas };
}

// =============================================================================
// RENDER
// =============================================================================

/**
 * Superficie NATIVA de un espacio común del plano: EXACTAMENTE el mismo fondo
 * que `.pu-celda` (`background: rgba(255, 255, 255, 0.96)` en planta-unica.css).
 * Si se cambia una, hay que cambiar la otra: el espacio fusionado debe verse
 * igual que cualquier espacio sin fusionar.
 */
const SUPERFICIE_NATIVA = 'rgba(255, 255, 255, 0.96)';

/**
 * SUPERFICIE CONTINUA del espacio fusionado (macro-estructura en "L").
 *
 * REGLA GRÁFICA ESTRICTA: se emite UN ÚNICO contenedor con UN ÚNICO SVG cuya
 * superficie se dibuja con UN SOLO `<path>` (un subcamino rectangular por celda)
 * rellenado con la superficie NATIVA de un espacio común (blanco plano, sin
 * tramas ni tonos alternos).
 *
 * BORDES INTERNOS REMOVIDOS POR ADYACENCIA: antes de pintar, las celdas
 * hermanas del mismo `fusion_grupo` se evalúan por vecindad en
 * ./plantaFusionSilueta.ts — la hermana de la fila de abajo funde el borde
 * inferior (`border-b-0`), la de arriba el superior (`border-t-0`), la de la
 * derecha el derecho (`border-r-0`) y la de la izquierda el izquierdo
 * (`border-l-0`). Al compartir EXACTAMENTE la misma arista y pertenecer a una
 * única forma, esa arista deja de ser frontera: cero líneas divisorias internas,
 * cero costuras de antialias y cero doble alpha en los solapes. El bloque se lee
 * como UNA sola pieza, con su título y su 🗑️ únicos y centralizados.
 *
 * `shape-rendering="crispEdges"` es obligatorio: sin él, el antialias del
 * contorno de la silueta delata una costura translúcida de 1px.
 *
 * El contorno ámbar y la sombra que abrazan la silueta de la unión los aporta el
 * `drop-shadow` de `.pu-grupo-malla`, nunca un stroke interno.
 */
function superficieDeGrupo(g: GrupoFusion): string {
  // Geometría NATIVA de cada celda + su caja relativa (% del bbox del bloque).
  const partes = g.miembros.map((m) => {
    const geo = geoDe(m);
    return {
      miembro: m,
      geo,
      relativa: {
        left: ((geo.left - g.caja.left) / g.caja.width) * 100,
        top: ((geo.top - g.caja.top) / g.caja.height) * 100,
        width: (geo.width / g.caja.width) * 100,
        height: (geo.height / g.caja.height) * 100,
      },
    };
  });

  // 1) Bordes internos removidos por vecindad (aristas fundidas entre hermanas).
  const celdas = unirCeldasAdyacentes(partes.map((p) => p.relativa));

  // 2) PORTADORES táctiles: NO pintan nada (la superficie la aporta el <path>
  //    continuo, así no pueden generar costuras) pero conservan el área de
  //    agarre de cada celda y la geometría REAL persistida (data-tile-*) que
  //    consumen el arrastre del bloque y el guardado consolidado del grupo.
  const portadores = partes
    .map((p, i) => {
      const c = celdas[i];
      return `<rect x="${c.left.toFixed(2)}" y="${c.top.toFixed(2)}" width="${c.width.toFixed(2)}" height="${c.height.toFixed(2)}" fill="transparent"
        data-tile-id="${p.miembro.id}" data-tile-left="${p.geo.left}" data-tile-top="${p.geo.top}" data-tile-width="${p.geo.width}" data-tile-height="${p.geo.height}" />`;
    })
    .join('');

  return `<svg class="pu-grupo-svg" viewBox="0 0 100 100" preserveAspectRatio="none" shape-rendering="crispEdges" aria-hidden="true" focusable="false">
      <path class="pu-grupo-silueta" d="${siluetaContinua(celdas)}" fill="${SUPERFICIE_NATIVA}" />
      ${portadores}
    </svg>`;
}

/**
 * PUNTO MEDIO GEOMÉTRICO del bloque fusionado (en % relativo al bbox).
 *
 * DELEGA en la FUENTE ÚNICA `fusionCentroide.centroDeFusion` (baricentro
 * ponderado por área + resguardo anticolisión + acotado al 15..85 %): el
 * lienzo grande de Almacenamiento y el plano del selector de Objetos calculan
 * con EXACTAMENTE el mismo algoritmo, así el nombre nunca queda flotando en la
 * esquina vacía de la «L».
 */
function centroGeometrico(g: GrupoFusion): { x: number; y: number } {
  return centroDeFusion(g.miembros.map((m) => geoDe(m)), g.caja);
}

/** ¿El operador declaró la pieza como Mueble Móvil / Objeto (Lote 25)? */
function esMuebleMovilDeclarado(item: ItemElastico): boolean {
  return item.declarado_movible === true;
}

/**
 * BADGE 🗄️ del MUEBLE MÓVIL DECLARADO (Lote 25): icono de armario/cajonera que
 * el plano 2D superpone a la pieza cuando `declarado_movible === true`, para
 * que el operador distinga de un vistazo el mueble móvil de la arquitectura
 * fija (espacio inmueble, sin badge).
 */
const BADGE_MUEBLE_MOVIL =
  '<span class="pu-mueble-badge" title="Mueble / Objeto declarado: se lista en la pantalla de Objetos">🗄️</span>';

/**
 * ANCLA DEL CHECKBOX DEL BLOQUE FUSIONADO (fix del «checkbox flotante»).
 *
 * La casilla `.pu-check` se posiciona por defecto en la esquina superior
 * izquierda de la TARJETA, que es el BOUNDING BOX de la silueta. En un espacio en
 * «L» —y cada vez que se fusiona o se elimina un elemento contiguo y el bbox se
 * recalcula— esa esquina puede caer en el HUECO VACÍO de la forma: la casilla
 * quedaba flotando fuera de los bordes reales, encima del ambiente vecino.
 *
 * Solución pura (se recalcula en CADA render, así que un borrado o una fusión
 * nueva la reubica sola): el ancla es la celda MÁS ALTA del bloque —y entre las
 * empatadas, la más a la IZQUIERDA—, con un margen acotado a la mitad de la celda
 * para que la casilla nunca se salga del tile, por chico que sea.
 */
function anclaCheckbox(g: GrupoFusion): { x: number; y: number } {
  // FUENTE ÚNICA del ancla (lib/fusionCentroide.ts): la misma que usa el plano
  // del selector de Objetos para anclar sus etiquetas dentro de la silueta.
  return anclaDeFusion(g.miembros.map((m) => geoDe(m)), g.caja);
}

/** Badge del contador de Objetos guardados dentro de la tarjeta (tiempo real). */
function conteoBadgeHtml(item: ItemElastico): string {
  const total = typeof item.objetos_count === 'number' ? item.objetos_count : null;
  if (total === null) return '';
  return `<span class="pu-conteo" data-conteo-item="${total}"
        title="${total} objeto(s) guardados dentro: arrastrá otro desde la bandeja y soltalo sobre esta tarjeta">📦 ${total}</span>`;
}

/**
 * Atributos data-* que hacen de la tarjeta un DESTINO del Drag & Drop y un
 * ORIGEN con tipología EXPLÍCITA.
 *
 * `data-inplace-entidad` declara la naturaleza de la pieza para el contrato de
 * arrastre (lib/arrastreEntidad.ts): 'caja' para los BULTOS móviles (cajas y
 * muebles declarados «Mueble Móvil / Objeto») y 'espacio' para la arquitectura
 * del espacio (estantes, cajones, muebles fijos).
 */
function atributosDrop(item: ItemElastico): string {
  // TIPO DE ENTIDAD REAL del arrastre: la CAJA se resuelve por taxonomía física
  // (una caja creada con «+ Nueva Caja» no declara `declarado_movible`), así el
  // payload nunca confunde una caja con la arquitectura del espacio.
  const entidad = tipoEntidadDeContenedor({
    tipo: item.tipo_contenedor,
    es_inmueble: item.protegido,
    declarado_movible: item.declarado_movible,
  });
  return `data-inplace-nombre="${escapeHtml(item.nombre)}" data-inplace-divisiones="${item.conDivisiones ? '1' : '0'}" data-inplace-entidad="${entidad}"`;
}

function gruposHtml(grupos: GrupoFusion[]): string {
  return grupos
    .map((g) => {
      const centro = centroGeometrico(g);
      // La casilla de selección sigue a la silueta: nunca queda en el hueco del bbox.
      const ancla = anclaCheckbox(g);
      const movible = esMuebleMovilDeclarado(g.base);
      return `
    <div class="pu-grupo${movible ? ' pu-grupo--mueble-movil' : ''}" data-fusion-grupo="${escapeHtml(g.grupo)}" data-inplace-card data-id="${g.base.id}" ${atributosDrop(g.base)}
         data-libre-drag style="left:${g.caja.left}%;top:${g.caja.top}%;width:${g.caja.width}%;height:${g.caja.height}%"
         title="Espacio fusionado CONTINUO: arrastrá para moverlo · clic en el nombre para renombrarlo · tirá de la esquina para estirar el bloque completo.">
      <div class="pu-grupo-malla">${superficieDeGrupo(g)}</div>
      <label class="pu-check" style="left:${ancla.x}%;top:${ancla.y}%" title="Seleccionar este bloque fusionado para ENCADENAR una fusión con otro espacio">
        <input type="checkbox" data-fusion-check data-id="${g.base.id}" />
      </label>
      ${movible ? BADGE_MUEBLE_MOVIL : ''}
      ${conteoBadgeHtml(g.base)}
      <button type="button" data-eliminar-grupo data-id="${g.base.id}" data-nombre="${escapeHtml(g.base.nombre)}"
        class="pu-grupo-eliminar"
        title="Eliminar el macro-espacio fusionado COMPLETO: todas sus partes se borran juntas en PostgreSQL y su contenido viaja a la bandeja de «por ubicar».">🗑️</button>
      <div class="pu-grupo-centro" style="left:${centro.x}%;top:${centro.y}%">
        ${g.base.icono ? `<span class="pu-icono" aria-hidden="true">${escapeHtml(g.base.icono)}</span>` : ''}
        <span class="pu-grupo-nombre" data-inplace-renombrar data-id="${g.base.id}" title="Clic para renombrar el espacio (se aplica a todas sus partes)">${escapeHtml(g.base.nombre)}</span>
      </div>
      <span class="pu-grupo-resize" data-grupo-resize data-id="${g.base.id}" title="Estirar el espacio completo (se aplica a todas sus partes en un solo guardado)"></span>
    </div>`;
    })
    .join('');
}

function sueltasHtml(
  sueltas: ItemElastico[],
  permiteDuplicar = false,
  permiteDesvincular = false,
): string {
  return sueltas
    .map((item, i) => {
      const geo = geoDe(item, i);
      const movible = esMuebleMovilDeclarado(item);
      const meta =
        item.meta ??
        [
          (item.objetos_count || 0) > 0 ? `${item.objetos_count} obj` : null,
          (item.contenedores_count || 0) > 0 ? `${item.contenedores_count} cont` : null,
        ]
          .filter(Boolean)
          .join(' · ');
      return `
    <div class="pu-celda${movible ? ' pu-celda--mueble-movil' : ''}" data-inplace-card data-id="${item.id}" ${atributosDrop(item)} data-libre-drag
         style="left:${geo.left}%;top:${geo.top}%;width:${geo.width}%;height:${geo.height}%"
         title="Arrastrá para acomodar · Clic en el nombre para renombrar · Tirá de la esquina para estirar · Soltá un objeto de la bandeja encima para guardarlo adentro">
      <label class="pu-check" title="Seleccionar para fusionar con otro espacio">
        <input type="checkbox" data-fusion-check data-id="${item.id}" />
      </label>
      ${movible ? BADGE_MUEBLE_MOVIL : ''}
      ${conteoBadgeHtml(item)}
      ${item.protegido ? '' : `<button type="button" data-eliminar-item data-id="${item.id}" data-nombre="${escapeHtml(item.nombre)}"
        class="pu-celda-eliminar"
        title="Eliminar «${escapeHtml(item.nombre)}» de forma definitiva: su contenido se desancla hacia la bandeja inferior de «por ubicar».">🗑️</button>`}
      ${permiteDuplicar ? `<button type="button" data-duplicar-item data-id="${item.id}"
        class="pu-celda-duplicar"
        title="Duplicar «${escapeHtml(item.nombre)}»: crea una copia con las mismas dimensiones, tipo y configuración, pegada al lado del original.">⧉</button>` : ''}
      ${permiteDesvincular && item.desvinculable ? `<button type="button" data-desvincular-item data-id="${item.id}"
        data-nombre="${escapeHtml(item.nombre)}"
        class="pu-celda-desvincular"
        title="Desvincular «${escapeHtml(item.nombre)}» del espacio que lo contiene: deja de ser sub-espacio y queda como espacio independiente de la habitación, conservando su contenido.">⛓️‍💥</button>` : ''}
      ${item.icono ? `<span class="pu-icono" aria-hidden="true">${escapeHtml(item.icono)}</span>` : ''}
      <span class="pu-nombre" data-inplace-renombrar data-id="${item.id}">${escapeHtml(item.nombre)}</span>
      ${meta ? `<span class="pu-meta">${escapeHtml(meta)}</span>` : ''}
      ${item.contenido ? `<span class="pu-contenido">${item.contenido}</span>` : ''}
      <span class="pu-resize" data-libre-resize data-id="${item.id}" title="Estirar para cambiar el tamaño (se guarda solo)"></span>
    </div>`;
    })
    .join('');
}

/**
 * ACCIÓN SECUNDARIA OPCIONAL «🗂️ Usar plantilla» (fuente ÚNICA del markup).
 *
 * El botón PRINCIPAL de cada lienzo («➕ Crear Espacio / Espacio / Habitación /
 * Estante») ejecuta el ALTA DIRECTA de un clic: el espacio se dibuja en el plano
 * activo sin asistente ni pantallas intermedias. Las 4 plantillas 2D quedan como
 * camino ALTERNATIVO en este botón, deliberadamente más chico y de bajo contraste.
 *
 * Si el nivel no registra `abrirGenerador` (onboarding, planos sin asistente), el
 * orquestador (`lib/plantaUnicaInteractivo.ts` → `conectarCreacion`) RETIRA este
 * botón para que nunca quede un control inerte en la cabecera del lienzo.
 */
const BOTON_PLANTILLA_HTML =
  '<button type="button" class="lienzo-elastico-plantilla" data-lienzo-plantilla title="Abrir el asistente de plantillas 2D (opcional)">🗂️ Usar plantilla</button>';

/**
 * LIENZO ELÁSTICO GENÉRICO (Nivel 2 habitación / Nivel 3-4 interior del mueble).
 * Renderiza una lista de `ItemElastico` como rectángulos libres fusionables,
 * con el MISMO lenguaje visual que Planta Única (color homogéneo, sin etiquetas
 * redundantes y con el checkbox permanente de fusión en la esquina).
 *
 *  - etiquetaCrear: texto del botón de creación (data-lienzo-crear). Opcional.
 *    Al lado se dibuja la acción secundaria «🗂️ Usar plantilla» (ver
 *    BOTON_PLANTILLA_HTML): el alta directa queda en el botón principal.
 *  - textoVacio:   mensaje cuando el lienzo no tiene ítems.
 *  - tip:          ayuda contextual opcional bajo la cabecera.
 *  - tipSoloEnEdicion: el cartel de ayuda nace OCULTO y sólo aparece cuando el
 *    operador presiona «✏️ Editar» (body.modo-edicion, lib/modoLienzo.ts).
 */
export function renderLienzoElastico(opts: {
  items: ItemElastico[];
  etiquetaCrear?: string;
  textoVacio?: string;
  tip?: string;
  /**
   * Oculta el cartel de ayuda en modo navegación: se muestra ÚNICAMENTE en modo
   * edición. Lo pide el editor de habitaciones de Almacenamiento para no invadir
   * el espacio de trabajo con el cartel «Editor de espacios».
   */
  tipSoloEnEdicion?: boolean;
  /**
   * Habilita la acción «Duplicar» (⧉) en cada tarjeta suelta del lienzo. Sólo la
   * enciende el editor de sub-divisiones de Almacenamiento, que inyecta el
   * callback `duplicarItem` en `conectarLienzoElastico`.
   */
  permiteDuplicar?: boolean;
  /**
   * Habilita la acción «Desvincular del espacio» (⛓️‍💥) en cada tarjeta suelta
   * que declare `desvinculable`. La enciende el editor de sub-divisiones de
   * Almacenamiento (nivel CONTENEDOR) e inyecta el callback `desvincularItem`.
   */
  permiteDesvincular?: boolean;
  /**
   * Excluye del lienzo los ítems SIN geometría física (`ui_*` porcentuales
   * válidas). Lo activan los planos de UBICACIONES (habitaciones/ambientes);
   * los interiores de contenedores conservan la cascada de geometría por defecto.
   * Los espacios VIRTUALES (limbo «En Tránsito») se excluyen SIEMPRE.
   */
  excluirSinGeometria?: boolean;
  /**
   * LIENZO RÍGIDO (anti-salto · anti-deformación): agrega la clase modificadora
   * `lienzo-divisiones-rigido` a la raíz del lienzo. La usa el editor de
   * divisiones de Almacenamiento (lib/mapa/portales/editorDivisionesPortales.ts)
   * para que el mapa 2D del nivel activo conserve SIEMPRE la misma proporción
   * (`aspect-ratio` fijo, styles/portales-recursivos.css §6-bis): agregar,
   * seleccionar o mover divisiones no puede volver a medir su alto/ancho.
   */
  rigido?: boolean;
  /**
   * ID DEL NODO que dibuja este lienzo (`data-mapa-id`). Lo consume la REGLA
   * ANTI-DUPLICACIÓN de mapas (lib/mapa/portales/antiDuplicadoMapas.ts): con él
   * se detecta que el MISMO plano 2D quedó dibujado en dos cuadrantes a la vez
   * y se retira el de la columna secundaria.
   */
  mapaId?: string | null;
}): string {
  const {
    items: itemsRecibidos,
    etiquetaCrear,
    textoVacio,
    tip,
    tipSoloEnEdicion,
    permiteDuplicar,
    permiteDesvincular,
    excluirSinGeometria,
    rigido,
    mapaId,
  } = opts;
  const items = (itemsRecibidos ?? []).filter(
    (item) =>
      !esEspacioVirtual(item) &&
      (excluirSinGeometria !== true || tieneGeometriaPlano(item)),
  );
  const { grupos, sueltas } = agruparFusiones(items);
  const botonCrear = etiquetaCrear
    ? `<button type="button" class="lienzo-elastico-nueva" data-lienzo-crear title="Crear un nuevo espacio en este lienzo (un clic, se dibuja al instante)">➕ ${escapeHtml(etiquetaCrear)}</button>${BOTON_PLANTILLA_HTML}`
    : '';
  const vacio =
    items.length === 0
      ? `<div class="pu-vacio">${escapeHtml(textoVacio || 'Sin espacios todavía. Usá el botón de creación para inyectar el primero.')}</div>`
      : '';
  return `
  <div class="lienzo-elastico-raiz${rigido === true ? ' lienzo-divisiones-rigido' : ''}" data-lienzo-elastico>
    <div class="planta-unica-cab">
      ${botonCrear}
      <button type="button" class="planta-unica-fusionar" data-fusionar disabled title="Seleccioná 2 o más espacios para fusionarlos en un único espacio en «L»">🔗 Fusionar Espacios</button>
      <span class="planta-unica-contador" data-fusion-contador>0 seleccionados</span>
    </div>
    ${tip ? `<p class="planta-unica-tip${tipSoloEnEdicion === true ? ' planta-unica-tip--edicion' : ''}">${tip}</p>` : ''}
    <div class="planta-unica-lienzo"${mapaId ? ` data-mapa-id="${escapeHtml(mapaId)}"` : ''} data-lienzo-pu>
      ${vacio}
      ${gruposHtml(grupos)}
      ${sueltasHtml(sueltas, permiteDuplicar === true, permiteDesvincular === true)}
    </div>
  </div>`;
}

/**
 * Lienzo completo del Modo Planta Única (Nivel 1):
 *  - Cabecera: botón gráfico "Nueva ubicación" (o texto libre con `etiquetaCrear`)
 *    + "🔗 Fusionar Espacios".
 *  - Contenedor del departamento: rectángulo perimetral continuo (sin techo) con
 *    la medida general persistida (`ui_width`/`ui_height` en px del contenedor
 *    padre) y sus TIRADORES de perímetro, visibles solo en Modo Edición.
 *  - Rectángulos libres y espacios fusionados en "L".
 *
 *  - etiquetaCrear: reemplaza el botón gráfico por un botón de texto «➕ X».
 *  - tip:           ayuda contextual bajo la cabecera (tiene default).
 */
export function renderPlantaUnica(opts: {
  apartamento: ItemElastico | null;
  rooms: ItemElastico[];
  etiquetaCrear?: string;
  tip?: string;
}): string {
  const { apartamento, rooms: roomsRecibidas, etiquetaCrear, tip } = opts;
  // PLANO DE UBICACIONES: se excluyen de RAÍZ los espacios virtuales de sistema
  // (limbo «En Tránsito») y los que carecen de coordenadas físicas válidas. Lo
  // resuelve el motor reutilizable, así toda página que lo importe hereda la regla.
  const rooms = (roomsRecibidas ?? []).filter(
    (room) => !esEspacioVirtual(room) && tieneGeometriaPlano(room),
  );
  const { grupos, sueltas } = agruparFusiones(rooms);
  const textoCrear = etiquetaCrear ?? 'Nueva ubicación';

  const botonCrear = etiquetaCrear
    ? `<button type="button" class="lienzo-elastico-nueva" data-lienzo-crear title="Inyectar ${escapeHtml(etiquetaCrear.toLowerCase())} en el plano (un clic, se dibuja al instante)">➕ ${escapeHtml(etiquetaCrear)}</button>`
    : `<button type="button" class="planta-unica-nueva" data-nueva-ubicacion title="Inyectar una habitación/espacio libre dentro del departamento (un clic)">
        <img src="${ASSET_NUEVA_UBICACION}" alt="Nueva ubicación" />
      </button>`;

  const vacio =
    rooms.length === 0
      ? `<div class="pu-vacio">🏠 El departamento está vacío. Usá el botón <strong>«${escapeHtml(textoCrear)}»</strong> para inyectar tu primer espacio libre.</div>`
      : '';

  const ayuda =
    tip ??
    '🏢 <strong>Modo Planta Única</strong> · un solo departamento de perímetro continuo (sin techo): inyectá espacios libres, arrastralos para acomodarlos, estirá de la esquina y <strong>seleccioná 2+ para fusionarlos</strong> en un espacio en «L».';

  return `
  <div class="planta-unica-raiz" data-planta-unica>
    <div class="planta-unica-cab">
      ${botonCrear}
      ${BOTON_PLANTILLA_HTML}
      <button type="button" class="planta-unica-fusionar" data-fusionar disabled title="Seleccioná 2 o más espacios para fusionarlos en un único espacio en «L»">🔗 Fusionar Espacios</button>
      <span class="planta-unica-contador" data-fusion-contador>0 seleccionados</span>
    </div>
    <p class="planta-unica-tip">${ayuda}</p>
    <div class="planta-unica-lienzo" data-lienzo-pu data-perimetro-elastico${estiloPerimetro(apartamento)}>
      ${vacio}
      ${gruposHtml(grupos)}
      ${sueltasHtml(sueltas)}
      ${apartamento ? '' : '<div class="pu-sin-apartamento">⚠️ Sin división base: al inyectar el primer espacio se creará el contenedor «Departamento» automáticamente.</div>'}
      ${tiradoresPerimetro()}
    </div>
  </div>`;
}

