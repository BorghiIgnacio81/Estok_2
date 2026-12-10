// =============================================================================
// TAXONOMÍA FÍSICA DE CONTENEDORES (cliente) - única fuente de la clasificación
// -----------------------------------------------------------------------------
// Espejo EXACTO en TypeScript de `inventario/services/taxonomia_contenedor.py`.
// Separa sin ambigüedad las CINCO naturalezas físicas del almacenamiento:
//
//   - CONJUNTO        → conjunto/estructura interna de un mueble (estante,
//                       cajonera, cajón). Estructura pura: NUNCA se lista como
//                       objeto suelto por ubicar.
//   - MUEBLE_INMUEBLE → mueble FIJO adherido a su cuarto (ropero empotrado, PC
//                       Setup, cama cucheta fija). Anclado: no se muda.
//   - MUEBLE_MOVIL    → mueble mudable (ropero espejo, archivador, cama
//                       cucheta). Es un MUEBLE CONTENEDOR: se dibuja como tal
//                       en el lienzo, pero NO es un objeto suelto por ubicar.
//   - CAJA            → contenedor móvil de inventario (caja pequeña). Siempre
//                       movible, contenedora y contenida (ej: «Caja 01»).
//   - OBJETO          → ítem fino suelto, contenido directamente en una
//                       habitación sin mueble (ej: «Cortadora de césped»).
//
// REGLA HERMÉTICA DE LA BANDEJA «por ubicar»: SOLO CAJAS móviles y OBJETOS
// sueltos. Toda estructura fija (CONJUNTO / MUEBLE_INMUEBLE) y todo mueble
// (MUEBLE_MOVIL) queda TERMINANTEMENTE EXCLUIDO, aunque no tenga casillero.
//
// COMPATIBILIDAD LEGACY: los payloads viejos podían traer `tipo='MUEBLE'` o
// `tipo='ESTANTE'`. Se normalizan en vivo para no romper ni una vista:
// 'MUEBLE' → MUEBLE_INMUEBLE si `es_inmueble`, si no MUEBLE_MOVIL; 'ESTANTE' →
// CONJUNTO.
// =============================================================================

export const TIPO_CONJUNTO = 'CONJUNTO';
export const TIPO_MUEBLE_INMUEBLE = 'MUEBLE_INMUEBLE';
export const TIPO_MUEBLE_MOVIL = 'MUEBLE_MOVIL';
export const TIPO_CAJA = 'CAJA';
export const TIPO_OBJETO = 'OBJETO';

/** Campos mínimos para clasificar cualquier pieza (payload de la API o local). */
export interface PiezaTaxonomica {
  tipo?: string | null;
  es_inmueble?: boolean | null;
  /**
   * DECLARACIÓN EXPLÍCITA del operador (checkbox del modal de edición): sólo
   * `true` marca la pieza como bulto movible. `false`/`null`/`undefined` = sin
   * declarar → se trata como ARQUITECTURA del espacio (Lote 25, default False).
   */
  declarado_movible?: boolean | null;
  /**
   * «ESPACIO FINAL» / bloque monolítico: la pieza es CONTENIDO del inventario
   * (caja, mueble del visor) y no una división modelada del lienzo. Lo usa
   * `esContenedorDeInventario` para el alcance «Mostrar todas las cajas».
   */
  espacio_unico?: boolean | null;
  parent_contenedor?: string | null;
  subcontenedores_count?: number | null;
  /** Geometría elástica del plano (null / cero = pieza sin lugar clavado). */
  ui_left?: string | null;
  ui_top?: string | null;
  ui_height?: string | null;
}

// =============================================================================
// LIMBO DE MUDANZA (Lote 28) · única fuente del concepto en el cliente
// -----------------------------------------------------------------------------
// La zona «En Tránsito» del tablero de mudanzas NO es un espacio físico del
// plano: es la habitación VIRTUAL donde aterrizan las piezas que viajan entre
// Estoks sin ubicación real (en el backend `Contenedor.ubicacion` es NOT NULL,
// así que una caja mudada nunca queda con ubicación nula). Espejo exacto de
// `NOMBRES_LIMBO` (inventario/services/mudanza_service.py).
// =============================================================================

/** Nombres vigentes de la habitación limbo de mudanza (actual + histórico). */
export const NOMBRES_LIMBO: readonly string[] = ['En Tránsito', 'Zona de Mudanza'];

/** ¿El rótulo de la habitación es el de la zona limbo de mudanza? */
export function esHabitacionLimbo(nombre?: string | null): boolean {
  return NOMBRES_LIMBO.includes(String(nombre ?? '').trim());
}

/** Procedencia espacial de un bulto: la aporta la API de contenedores. */
export interface PiezaEnBandeja extends PiezaTaxonomica {
  /** Rótulo de la pieza: «Caja 02»…«Cajas 05» la declara Caja por sí solo. */
  nombre?: string | null;
  /**
   * Guardada dentro de un mueble anfitrión SIN estante fino: es un bulto
   * pendiente de ubicación fina y por lo tanto admisible en la canasta.
   */
  en_transito_interno?: boolean | null;
  /** ID de la habitación que la aloja (`null` = limbo huérfano). */
  ubicacion?: string | null;
  /** Nombre de esa habitación (`null` = limbo huérfano). */
  ubicacion_nombre?: string | null;
}

/**
 * PIEZA EN EL LIMBO DE MUDANZA: sin habitación física real asignada.
 *
 * Una caja mudada entre Estoks aterriza en la habitación limbo «En Tránsito»
 * (o queda huérfana con `ubicacion` nula), así que cada pantalla la trata como
 * «suelta» y no como una pieza ubicada en un cuarto del plano.
 */
export function esCajaEnLimbo(pieza: PiezaEnBandeja | null | undefined): boolean {
  if (pieza?.ubicacion == null) return true;
  return esHabitacionLimbo(pieza.ubicacion_nombre);
}

// =============================================================================
// OBJETOS Y SU HOGAR ESPACIAL (contenedor ⇄ espacio) · única fuente en el cliente
// -----------------------------------------------------------------------------
// La canasta «🧺 Elementos por ubicar» distingue dos preguntas distintas:
//   · ¿el objeto está ALOJADO en un contenedor? (`contenedor_id IS NOT NULL`)
//   · ¿el objeto no tiene NINGÚN hogar espacial?
// Un objeto que vive dentro de una caja NO es un bulto suelto: su ubicación
// física depende EXCLUSIVAMENTE de la caja que lo aloja, así que no se lista ni
// se marca individualmente (se representa con el chip de su contenedor).
// =============================================================================

/** Referencias espaciales mínimas de un Objeto (las FK que expone la API). */
export interface ObjetoConHogar {
  /** Caja/contenedor que lo aloja (`null` = no pertenece a ningún contenedor). */
  contenedor?: string | null;
  /** Habitación/espacio físico (`null` = sin espacio asignado). */
  ubicacion?: string | null;
  /** Nombre de esa habitación (`null` = sin espacio asignado). */
  ubicacion_nombre?: string | null;
}

/**
 * OBJETO ALOJADO EN UN CONTENEDOR (`contenedor_id IS NOT NULL`).
 *
 * Su ubicación física depende del contenedor que lo aloja: nunca debe listarse
 * como «objeto suelto» ni rotularse «En tránsito» por su cuenta. Si la caja está
 * en el limbo de mudanza, el bulto recuperable es LA CAJA, no su contenido.
 */
export function esObjetoAlojadoEnContenedor(
  objeto: ObjetoConHogar | null | undefined,
): boolean {
  return objeto?.contenedor != null;
}

/**
 * Tipo físico normalizado (mayúsculas) tolerando payloads legacy o parciales.
 *
 * `null`/vacío → 'CAJA' (mismo default del modelo `Contenedor`).
 * 'MUEBLE' → MUEBLE_INMUEBLE si `es_inmueble`, si no MUEBLE_MOVIL.
 * 'ESTANTE' → CONJUNTO.
 */
export function tipoFisico(pieza: PiezaTaxonomica | null | undefined): string {
  const crudo = String(pieza?.tipo || '').toUpperCase();
  if (crudo === 'MUEBLE') {
    return pieza?.es_inmueble ? TIPO_MUEBLE_INMUEBLE : TIPO_MUEBLE_MOVIL;
  }
  if (crudo === 'ESTANTE') return TIPO_CONJUNTO;
  return crudo || TIPO_CAJA;
}

/** CAJA móvil: contenido puro del inventario (`tipo='CAJA'` y es_inmueble=false). */
export function esCajaMovil(pieza: PiezaTaxonomica | null | undefined): boolean {
  return tipoFisico(pieza) === TIPO_CAJA && !pieza?.es_inmueble;
}

/** CONJUNTO: estructura interna de un mueble (estante/cajonera/cajón). */
export function esConjunto(pieza: PiezaTaxonomica | null | undefined): boolean {
  return tipoFisico(pieza) === TIPO_CONJUNTO;
}

/** MUEBLE (móvil o inmueble): dueño de su cuadrícula de casilleros. */
export function esMueble(pieza: PiezaTaxonomica | null | undefined): boolean {
  return tipoFisico(pieza) === TIPO_MUEBLE_MOVIL
    || tipoFisico(pieza) === TIPO_MUEBLE_INMUEBLE
    || pieza?.es_inmueble === true;
}

/** MUEBLE inmueble fijo (ropero empotrado, PC Setup, cama fija). */
export function esMuebleInmueble(pieza: PiezaTaxonomica | null | undefined): boolean {
  return tipoFisico(pieza) === TIPO_MUEBLE_INMUEBLE || pieza?.es_inmueble === true;
}

/**
 * MUEBLE MÓVIL (mudable): ropero espejo, archivador, cama cucheta. Es un mueble
 * CONTENEDOR mudable —el único tipo de mueble admitido en la bandeja lateral de
 * «Elementos por ubicar»— y nunca una estructura fija.
 */
export function esMuebleMovil(pieza: PiezaTaxonomica | null | undefined): boolean {
  return tipoFisico(pieza) === TIPO_MUEBLE_MOVIL && pieza?.es_inmueble !== true;
}

/**
 * ESTRUCTURA INGRESABLE (navegable hacia adentro): un mueble (móvil o inmueble),
 * un CONJUNTO o cualquier contenedor que ya tenga sub-divisiones. Es el criterio
 * con el que el lienzo ABRE el interior de una pieza en vez de tratarla como hoja
 * del inventario (permite bajar de nivel en «PC Setup», «Zona Indoor», etc.).
 */
export function esEstructuraIngresable(pieza: PiezaTaxonomica | null | undefined): boolean {
  return esMueble(pieza)
    || esConjunto(pieza)
    || Number(pieza?.subcontenedores_count) > 0;
}

/**
 * ARQUITECTURA FIJA DEL PLANO: valores de `ui_*` que significan «sin geometría»
 * (default del modelo o cero exacto). Espejo de `VALORES_SIN_GEOMETRIA`
 * (`inventario/services/taxonomia_contenedor.py`).
 */
export const VALORES_SIN_GEOMETRIA: readonly string[] = [
  '',
  '0',
  '0%',
  '0px',
  'auto',
  '0.0',
  '0.0%',
  '0.00',
  '0.00%',
];

/** Campos posicionales del plano que declaran una pieza como arquitectura fija. */
export const CAMPOS_GEOMETRIA_FIJA = ['ui_left', 'ui_top', 'ui_height'] as const;

/**
 * GEOMETRÍA FIJA EN UN PLANO: la pieza tiene coordenadas geométricas propias
 * (`ui_left`/`ui_top` fuera del origen, o una altura MODELADA distinta de
 * 'auto'), o sea que está CLAVADA en el lienzo de su cuarto o mueble.
 *
 * Es una pieza de ARQUITECTURA: un «Espacio», una división interna o un mueble
 * modelado NUNCA es un bulto transportable, aunque su tipo sea CAJA y no tenga
 * sub-divisiones. Regla matemática estricta compartida con el backend
 * (`inventario/services/taxonomia_contenedor.tiene_geometria_de_plano`).
 */
export function tieneGeometriaDePlano(pieza: PiezaTaxonomica | null | undefined): boolean {
  return CAMPOS_GEOMETRIA_FIJA.some((campo) => {
    const crudo = String(pieza?.[campo] ?? '').trim().toLowerCase();
    return !VALORES_SIN_GEOMETRIA.includes(crudo);
  });
}

/**
 * CAJA RAÍZ «suelta» de la canasta (checkbox de alcance DESMARCADO).
 *
 * Es la pieza que todavía no vive dentro de nada y está lista para arrastrarse
 * a una división, estante o habitación del lienzo.
 *
 * WHITELIST FÍSICA: sólo CAJAS móviles (`tipo='CAJA'`, no inmueble).
 *
 * CONDICIÓN PRIMARIA: la caja NO tiene contenedor padre
 * (`parent_contenedor IS NULL`), o sea que no está metida dentro de otra caja
 * ni de un mueble. Es exactamente el criterio del ORM
 * (`aplicar_filtro_bandeja`) y el que pide el operador: una caja guardada en un
 * estante ya está ubicada y no se lista.
 *
 * PURGA DE ARQUITECTURA FIJA: las habitaciones «Espacio N» nacen como
 * `tipo='CAJA'` con `ui_left/ui_top/ui_height` de su cuarto, así que se
 * descartan por geometría, SALVO el rescate del limbo de mudanza (una caja
 * mudada puede conservar geometría residual de su Estok anterior y debe poder
 * verse y arrastrarse).
 *
 * FILTROS SECUNDARIOS RETIRADOS: ya NO se exige `declarado_movible`,
 * `en_transito_interno`, rótulo «Caja…» ni ausencia de sub-divisiones. El alta
 * rápida persiste `declarado_movible=False` y el operador puede rotular la caja
 * con cualquier nombre («Herramientas», «Ferretería»…): esos canales ocultaban
 * cajas REALES con objetos adentro.
 */
export function esCajaSueltaDeBandeja(pieza: PiezaEnBandeja | null | undefined): boolean {
  if (!esCajaMovil(pieza)) return false;
  // Condición PRIMARIA: caja RAÍZ (no está dentro de otra caja/mueble).
  if (pieza?.parent_contenedor) return false;
  // Rescate del limbo de mudanza: entra aunque tenga geometría heredada.
  if (esCajaEnLimbo(pieza)) return true;
  // Arquitectura fija del plano (habitaciones «Espacio N», zonas modeladas).
  return !tieneGeometriaDePlano(pieza);
}

/**
 * FILTRO ESTRICTO DE LA VISTA DEL CONTENEDOR (habitación / mueble / estante).
 *
 * Una pieza se dibuja DENTRO de `contenedorId` SÓLO si su relación REAL es ese
 * padre Y NO está en tránsito:
 *
 *     parent_contenedor === contenedorId   &&   en_tránsito === false
 *
 * El «en tránsito» de este proyecto es la FÍSICA de los datos: el bulto quedó
 * SIN contenedor padre y alojado en la habitación VIRTUAL «En Tránsito» (limbo
 * de mudanza), que es lo que detecta `esHabitacionLimbo`.
 *
 * POR QUÉ ES NECESARIO: sin esta guarda una caja apartada en el carrito «📦 En
 * tránsito» que conservara un `parent_contenedor` residual seguía dibujándose
 * dentro del estante del que se la acababa de sacar (estado en dos lugares).
 *
 * Se mira el NOMBRE de la habitación y no `ubicacion == null` a propósito: un
 * payload parcial sin el campo no debe expulsar la pieza de su contenedor.
 */
export function perteneceAlContenedor(
  pieza: PiezaEnBandeja | null | undefined,
  contenedorId: string | null | undefined,
): boolean {
  if (!pieza || !contenedorId) return false;
  if (String(pieza.parent_contenedor ?? '') !== String(contenedorId)) return false;
  return !esHabitacionLimbo(pieza.ubicacion_nombre);
}

/**
 * CONTENEDOR DE INVENTARIO de la columna «📦 Cajas y Muebles» (alcance
 * COMPLETO, checkbox «Mostrar todas las cajas» tildado).
 *
 * Es el universo que entrega `?bandeja=todos` en el servidor
 * (`aplicar_filtro_bandeja_completo`), re-verificado acá en profundidad:
 *
 *   1. WHITELIST FÍSICA: `CAJA` móvil o `MUEBLE_MOVIL`. Nunca un mueble fijo
 *      (`MUEBLE_INMUEBLE`) ni una estructura interna (`CONJUNTO`: estantes,
 *      cajoneras), que son arquitectura anclada al espacio.
 *   2. SIN CONDICIÓN DE RAÍZ: la pieza puede estar DENTRO de otra caja o
 *      mueble (`parent_contenedor` NOT NULL); justamente esos bultos son los
 *      que el operador necesita ver para sacarlos de donde están.
 *   3. PURGA DE ARQUITECTURA MODELADA: la pieza que NO es «Espacio Final»
 *      (`espacio_unico = false`), NO fue declarada movible
 *      (`declarado_movible = false`) y tiene geometría propia de plano es una
 *      división/estante/cajón dibujado en el lienzo, no un bulto. La CAJA real
 *      nace con `espacio_unico = true` y el MUEBLE del visor también, así que
 *      sobreviven; las cajas legacy sin el flag tampoco se pierden porque no
 *      tienen geometría de plano.
 */
export function esContenedorDeInventario(
  pieza: PiezaEnBandeja | null | undefined,
): boolean {
  if (pieza?.es_inmueble) return false;
  const tipo = tipoFisico(pieza);
  if (tipo !== TIPO_CAJA && tipo !== TIPO_MUEBLE_MOVIL) return false;
  const esEspacioFinal = pieza?.espacio_unico === true;
  const declaradaMovible = pieza?.declarado_movible === true;
  // Arquitectura modelada: sin «Espacio Final», sin movilidad declarada y con
  // geometría clavada en el plano.
  if (!esEspacioFinal && !declaradaMovible && tieneGeometriaDePlano(pieza)) {
    return false;
  }
  return true;
}


// =============================================================================
// OBJETOS CONTENEDOR («📦 Cajas e Inventario Interno»)
// =============================================================================
/**
 * Nombre de categoría comparable: sin espacios extremos, minúsculas y SIN
 * ACENTOS («Baúles» → «baules»). Espejo de
 * `taxonomia_contenedor.normalizar_nombre_categoria` del backend.
 */
export function normalizarNombreCategoria(nombre?: string | null): string {
  return String(nombre ?? '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

/**
 * Categorías que declaran un Objeto como bulto contenedor. Espejo EXACTO de
 * `CATEGORIAS_QUE_DECLARAN_CONTENEDOR` en
 * `inventario/services/taxonomia_contenedor.py` (fuente única del backend).
 *
 * Sólo estos nombres autorizan `es_contenedor = true` sin checkbox manual: un
 * objeto de «Muebles», «Materiales», «Herramientas» o «Electrónica» NUNCA es
 * contenedor, aunque su categoría tenga marcado `es_contenedor` (ese flag del
 * backend significa «categoría de Mercado Libre con subcategorías»).
 */
const CATEGORIAS_OBJETO_CONTENEDOR = [
  'cajas y contenedores',
  'cajas y contenedor',
  'cajas / contenedores',
  'cajas/contenedores',
  'cajas',
  'caja',
  'contenedores',
  'contenedor',
  'baules',
  'baul',
  'organizadores',
  'organizador',
  'maletas',
  'maleta',
  'valijas',
  'valija',
  'canastos',
  'canasto',
];

/** ¿El NOMBRE de la categoría declara bultos contenedores? (espejo backend). */
export function esCategoriaQueDeclaraContenedor(nombre?: string | null): boolean {
  return CATEGORIAS_OBJETO_CONTENEDOR.includes(normalizarNombreCategoria(nombre));
}

/**
 * RÓTULO DE CAJA («Caja 02», «Cajas 03», «Caja de herramientas»). Espejo
 * exacto de `PATRON_NOMBRE_CAJA` en `inventario/services/taxonomia_contenedor.py`.
 *
 * Es la TERCERA vía de declaración de una caja (además de `es_contenedor` y de
 * la categoría «Cajas y Contenedores»): el alta rápida persiste sólo el nombre,
 * así que sin esta regla las cajas se leían como OBJETOS SUELTOS.
 * La regla es el PREFIJO «Caja»/«Cajas»: el operador no necesita marcar ninguna
 * casilla para que el registro sea reconocido como bulto contenedor.
 */
export const RE_NOMBRE_CAJA = /^\s*cajas?/i;

/** ¿El rótulo declara caja? (espejo de `es_nombre_de_caja`). */
export function esNombreDeCaja(nombre?: string | null): boolean {
  return RE_NOMBRE_CAJA.test(String(nombre ?? '').trim());
}

/** Pieza con rótulo: lo necesita la detección de cajas descalzadas. */
export interface PiezaConRotulo extends PiezaTaxonomica {
  nombre?: string | null;
  /** Alias del tipo físico que ya publica la cascada de portales (`NodoPortal`). */
  tipoFisico?: string | null;
  /** Alias camelCase de la inmovilidad que publica la cascada de portales. */
  esInmueble?: boolean | null;
}

/**
 * CAJA DEL INVENTARIO: bulto de contenido, NUNCA una forma arquitectónica del
 * plano.
 *
 * Es el ÚNICO criterio con el que un canvas 2D de HABITACIÓN decide que una
 * pieza no se dibuja como bloque/división del suelo. Combina DOS señales:
 *
 *   1. Taxonomía física real (`tipo='CAJA'` y no inmueble) — `esCajaMovil`.
 *   2. RÓTULO canónico «Caja…»/«Cajas…» — `esNombreDeCaja`, la misma regla con
 *      la que el backend reconoce una caja sin checkbox manual.
 *
 * La señal 2 cubre el registro DESCALZADO: una caja creada con coordenadas de
 * grilla (`parent_grid_row/col`) fue inferida como `MUEBLE_MOVIL` por
 * `inferir_tipo_contenedor` del backend y quedaba guardada como nodo de
 * división espacial (bug real: «Caja 06» dibujada dentro de la habitación). El
 * filtro la saca del mapa aunque el dato todavía no se haya reparado.
 *
 * Acepta tanto el DTO del padrón (`tipo` / `es_inmueble`) como el nodo de la
 * cascada de portales (`tipoFisico` / `esInmueble`), sin adaptadores intermedios.
 *
 * Los muebles (MUEBLE_MOVIL / MUEBLE_INMUEBLE), las divisiones (CONJUNTO) y el
 * resto de las piezas arquitectónicas NO son cajas y siguen en el plano.
 */
export function esCajaDeInventario(pieza: PiezaConRotulo | null | undefined): boolean {
  if (!pieza) return false;
  const tipo = pieza.tipo ?? pieza.tipoFisico ?? null;
  const esInmueble = pieza.es_inmueble ?? pieza.esInmueble ?? false;
  return esCajaMovil({ tipo, es_inmueble: esInmueble }) || esNombreDeCaja(pieza.nombre);
}

/**
 * CAJA DE CONTENIDO dentro del PLANO 2D de su padre (la que NO se dibuja como
 * bloque arquitectónico).
 *
 * Es la variante de `esCajaDeInventario` que usa el lienzo de la HABITACIÓN, y
 * resuelve el caso real de «Cama», «Repisas», «Zona Indoor» o «Setup PC»:
 * contenedores que la taxonomía guarda como `tipo='CAJA'` pero que el operador
 * MODELÓ con geometría propia (`ui_left/ui_top/ui_width/ui_height`) dentro del
 * cuarto. Son ESPACIOS del plano, no bultos de contenido: si se ocultaran, el
 * lienzo del cuarto mostraba únicamente el mueble restante («Armario espejo»)
 * como si fuera un sub-espacio fantasma de cada uno de ellos.
 *
 * REGLA ESTRICTA:
 *   1. Rótulo canónico «Caja…»/«Cajas…»  → CONTENIDO, siempre (aunque tenga
 *      geometría heredada de una grilla: bug «Caja 06»).
 *   2. CAJA sin geometría de plano        → CONTENIDO (bulto por ubicar).
 *   3. CAJA con geometría modelada        → ARQUITECTURA (se dibuja).
 *   4. Cualquier otro tipo (CONJUNTO / MUEBLE_*) → ARQUITECTURA.
 */
export function esCajaDeContenidoEnPlano(pieza: PiezaConRotulo | null | undefined): boolean {
  if (!pieza) return false;
  if (esNombreDeCaja(pieza.nombre)) return true;
  return esCajaDeInventario(pieza) && !tieneGeometriaDePlano(pieza);
}

/** Campos mínimos para decidir si un Objeto es una caja/contenedor. */
export interface ObjetoClasificable {
  es_contenedor?: boolean | null;
  categoria_nombre?: string | null;
  /** Rótulo del registro: empezar por «Caja» lo declara caja por sí solo. */
  nombre?: string | null;
  /**
   * CAJA LLENA / LOTE EN FOTO: el contenido se fotografió como lote, así que
   * el registro ES el bulto físico aunque su categoría sea temática.
   */
  esta_llena?: boolean | null;
  /**
   * ESPEJO DE CAJA: UUID del `Contenedor` tipo CAJA que materializa al objeto
   * (`especificaciones.caja_contenedor` del backend). Su sola presencia declara
   * el registro como contenedor: el objeto-caja ya tiene un espacio físico que
   * aloja otros elementos.
   */
  contenedor_caja?: string | null;
}

/**
 * OBJETO CONTENEDOR: bulto declarado por el operador (`es_contenedor=true`),
 * por CAJA LLENA / lote en foto (`esta_llena=true`), por la categoría base
 * «Cajas y Contenedores», por su RÓTULO de caja (empieza por «Caja») o por
 * tener ya su espejo de caja materializado (`contenedor_caja`).
 *
 * La consumen las vistas que deben agrupar estos registros junto a las cajas
 * físicas (bandeja de Almacenamiento, listado de /objetos) y NUNCA entre los
 * «Objetos sueltos». Espejo exacto de
 * `services/arbol_inventario_objetos_contenedor.es_objeto_contenedor`.
 */
export function esObjetoContenedor(objeto: ObjetoClasificable | null | undefined): boolean {
  if (objeto?.es_contenedor === true) return true;
  if (objeto?.esta_llena === true) return true;
  if (objeto?.contenedor_caja) return true;
  if (esCategoriaQueDeclaraContenedor(objeto?.categoria_nombre)) return true;
  return esNombreDeCaja(objeto?.nombre);
}
