// =============================================================================
// CAPA DE DATOS DE LA CANASTA «ELEMENTOS POR UBICAR»
// -----------------------------------------------------------------------------
// Consulta, normalización y purga estructural de los bultos de la canasta.
// Se extrajo de bandejaSinUbicar.ts (Lote 28) para sostener el límite de 400
// líneas por archivo (misma disciplina que moverContenedorMinimapasDatos.ts) y
// para aislar el I/O de la capa de render.
//
// El SERVIDOR es la autoridad de la regla (PostgreSQL: whitelist física de
// CAJA/MUEBLE_MOVIL + purga de la arquitectura modelada + objetos con o sin
// contenedor). Acá solo se normaliza el payload y se re-verifica en profundidad
// con `esContenedorDeInventario` (defensa en profundidad sobre el ORM).
//
// El alcance («solo sueltos» ⇄ «mostrar todos») lo resuelve el cliente con los
// checkboxes de las DOS columnas, sobre ESTE mismo payload: no hay una segunda
// consulta por cada tilde.
//
// Auth centralizada: getAuthHeaders()/API_BASE_URL desde src/services/auth.
// =============================================================================

import { getAuthHeaders, API_BASE_URL, normalizarUrlApi } from '../services/auth';
import { esContenedorDeInventario } from './taxonomiaContenedor';
// FOTO REAL del objeto (foto_principal / foto / imagen_url): fuente ÚNICA de la
// resolución de la imagen en todo el inventario.
import { fotoRealObjeto } from './objetos/minifotoObjeto';

export interface ContenedorBandeja {
  id: string;
  nombre: string;
  tipo: string;
  es_inmueble: boolean;
  /** DECLARACIÓN EXPLÍCITA del operador (informativa: ya no filtra la canasta). */
  declarado_movible: boolean;
  /**
   * «ESPACIO FINAL» / bloque monolítico de la base. Discrimina el CONTENIDO del
   * inventario (caja, mueble del visor) de la DIVISIÓN modelada del lienzo: lo
   * consume `esContenedorDeInventario` para el alcance «Mostrar todas las cajas».
   */
  espacio_unico: boolean;
  /** Sub-divisiones propias (informativo: ya no excluye la caja de la canasta). */
  subcontenedores_count: number;
  ubicacion: string | null;
  /** Nombre de la habitación real que la aloja (limbo de mudanza incluido). */
  ubicacion_nombre: string | null;
  /** Contenedor padre: `null` = raíz suelta, tal como la deja la mudanza. */
  parent_contenedor: string | null;
  /** Geometría del plano: si tiene coordenadas propias es arquitectura fija. */
  ui_left: string | null;
  ui_top: string | null;
  ui_height: string | null;
  /**
   * Guardada dentro de un mueble anfitrión SIN estante fino: bulto pendiente de
   * ubicación fina. Informativo: la canasta ya no filtra por este canal.
   */
  en_transito_interno: boolean;
}

export interface ObjetoBandeja {
  id: string;
  nombre: string;
  /**
   * Caja/contenedor que lo aloja (`null` = no pertenece a ningún contenedor).
   * Si NO es nulo, el objeto NO es un bulto suelto: su ubicación física depende
   * exclusivamente de esa caja, así que nunca se lista en «Objetos a Reubicar»
   * ni en «Objetos Sueltos».
   */
  contenedor: string | null;
  ubicacion: string | null;
  /**
   * Nombre de la habitación que lo aloja (limbo «En Tránsito» incluido).
   * Permite marcar el chip como EN TRÁNSITO: el objeto está registrado pero no
   * tiene un espacio físico fijo, así que debe poder arrastrarse a uno. Sólo
   * aplica a objetos SIN contenedor (ver `esObjetoEnLimbo`).
   */
  ubicacion_nombre: string | null;
  deleted_at: string | null;
  /** Marca explícita: el Objeto es una caja/contenedor declarado. */
  es_contenedor: boolean;
  /** CAJA LLENA / LOTE EN FOTO: declara el registro como bulto contenedor. */
  esta_llena: boolean;
  /**
   * ESPEJO DE CAJA: UUID del `Contenedor` tipo CAJA que materializa al objeto
   * (`?bandeja=todos` lo entrega como `contenedor_caja`). Con este dato el
   * objeto-caja se reconoce como bulto contenedor aunque su categoría sea
   * temática y la marca `es_contenedor` no haya viajado.
   */
  contenedor_caja: string | null;
  /** Categoría visible (permite reconocer «Cajas y Contenedores»). */
  categoria_nombre: string | null;
  /** Foto real: la minifoto del chip reemplaza al ícono genérico. */
  foto: string | null;
}

/** Bultos ya normalizados y purgados de la canasta (salida de la capa de datos). */
export interface DatosBandeja {
  contenedores: ContenedorBandeja[];
  objetos: ObjetoBandeja[];
}

/** Pagina el endpoint hasta agotar `next` (la 1ª llamada pide page_size=1000). */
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

function normalizarContenedor(c: Record<string, unknown>): ContenedorBandeja {
  return {
    id: String(c.id),
    nombre: String(c.nombre || 'Contenedor'),
    tipo: String(c.tipo || '').toUpperCase(),
    es_inmueble: Boolean(c.es_inmueble),
    // Lote 25 · default False: SOLO un True explícito cuenta como declarado.
    // Informativo para la canasta: ya NO es un canal de entrada.
    declarado_movible: c.declarado_movible === true,
    // «ESPACIO FINAL»: contenido del inventario (caja / mueble del visor) vs.
    // división modelada del lienzo. Sin este flag el alcance «Mostrar todas las
    // cajas» listaría estantes y cajones como si fueran bultos.
    espacio_unico: c.espacio_unico === true,
    subcontenedores_count: Number(c.subcontenedores_count) || 0,
    ubicacion: c.ubicacion != null ? String(c.ubicacion) : null,
    // Lote 28 · LIMBO: el nombre de la habitación viaja normalizado para poder
    // distinguir la zona «En Tránsito» de un cuarto físico del plano.
    ubicacion_nombre: c.ubicacion_nombre != null ? String(c.ubicacion_nombre) : null,
    // Raíz suelta (`null`) = así la deja la mudanza en el limbo (rescate).
    parent_contenedor: c.parent_contenedor != null ? String(c.parent_contenedor) : null,
    // Geometría del plano: la purga de arquitectura modelada la necesita EN EL
    // CLIENTE (`esContenedorDeInventario` / `esCajaSueltaDeBandeja`), así que
    // viaja normalizada.
    ui_left: c.ui_left != null ? String(c.ui_left) : null,
    ui_top: c.ui_top != null ? String(c.ui_top) : null,
    ui_height: c.ui_height != null ? String(c.ui_height) : null,
    // Tránsito interno (guardada sin estante fino): informativo, no filtra.
    en_transito_interno: c.en_transito_interno === true,
  };
}

function normalizarObjeto(o: Record<string, unknown>): ObjetoBandeja {
  return {
    id: String(o.id),
    nombre: String(o.nombre || 'Objeto'),
    contenedor: o.contenedor != null ? String(o.contenedor) : null,
    ubicacion: o.ubicacion != null ? String(o.ubicacion) : null,
    // Lote 28 · LIMBO: el nombre de la habitación viaja normalizado para poder
    // marcar el chip «En tránsito» (objeto registrado sin espacio físico fijo).
    ubicacion_nombre: o.ubicacion_nombre != null ? String(o.ubicacion_nombre) : null,
    deleted_at: o.deleted_at != null ? String(o.deleted_at) : null,
    // Clasificación de bulto contenedor: la canasta agrupa estos registros
    // junto a las cajas físicas y nunca entre los «Objetos Sueltos».
    es_contenedor: o.es_contenedor === true,
    // CAJA LLENA / LOTE EN FOTO: la declaración del lote también convierte el
    // registro en contenedor (`esObjetoContenedor`), sin importar la categoría.
    esta_llena: o.esta_llena === true,
    // ESPEJO DE CAJA: la caja física del objeto ya existe como `Contenedor`
    // (`especificaciones.caja_contenedor`) → el registro es un bulto contenedor.
    contenedor_caja: o.contenedor_caja != null ? String(o.contenedor_caja) : null,
    categoria_nombre: o.categoria_nombre != null ? String(o.categoria_nombre) : null,
    // MINIFOTO del chip: foto real del objeto (la resolución de las claves de la
    // API vive en la fuente única lib/objetos/minifotoObjeto.ts).
    foto: fotoRealObjeto(o) || null,
  };
}

/**
 * Trae el UNIVERSO de cajas/muebles y objetos que alimentan las DOS columnas de
 * la canasta (`?bandeja=todos`).
 *
 * El servidor devuelve el padrón completo del alcance
 * (`api/viewsets/organizacion/filtros_bandeja.py` →
 * `aplicar_filtro_bandeja_completo`, y el filtro homónimo de
 * `api/viewsets/objetos/base.py`): cajas y muebles móviles —estén sueltos o
 * dentro de otro contenedor— y objetos con o sin caja. Se pide UNA sola vez, así
 * que los checkboxes «Mostrar todas las cajas» / «Mostrar todos los objetos»
 * filtran en memoria sin volver a consultar PostgreSQL.
 *
 * Acá se re-verifica en el cliente la única purga que sigue vigente: la
 * ARQUITECTURA MODELADA del plano (divisiones, estantes y cajones dibujados en
 * el lienzo), con `esContenedorDeInventario`. Los objetos solo se limpian de
 * borrados lógicos (soft-delete): su regla ya viene resuelta por el servidor.
 */
export async function cargarDatosBandeja(): Promise<DatosBandeja> {
  const [contData, objData] = await Promise.all([
    fetchTodos(`${API_BASE_URL}/contenedores/?page_size=1000&bandeja=todos`),
    fetchTodos(`${API_BASE_URL}/objetos/?page_size=1000&bandeja=todos`),
  ]);
  const contenedores = (contData as Record<string, unknown>[])
    .map(normalizarContenedor)
    .filter(esContenedorDeInventario);
  const objetos = (objData as Record<string, unknown>[])
    .map(normalizarObjeto)
    .filter((o) => !o.deleted_at);
  return { contenedores, objetos };
}
