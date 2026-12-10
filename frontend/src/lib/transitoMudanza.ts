// =============================================================================
// «📦 EN TRÁNSITO» · CARRITO DE MUDANZA TEMPORAL (portapapeles de ubicación)
// -----------------------------------------------------------------------------
// Estado GLOBAL y PERSISTENTE del carrito de la pantalla de Almacenamiento: el
// operador toma un objeto o una caja del lienzo o de la canasta, lo deja acá, y
// lo conserva mientras navega por habitaciones, muebles y estantes. Al llegar al
// destino lo arrastra desde el carrito hasta el lienzo/división y los Drop
// Targets ya existentes persisten la reubicación por la API.
//
// POR QUÉ localStorage Y NO MEMORIA
//   · La navegación por portales repinta los paneles con `innerHTML`: viajar
//     entre niveles NO puede vaciar el carrito.
//   · El carrito sobrevive a un F5 (el operador puede recargar sin perder el
//     bulto que está mudando).
//   · La clave está NAMESPACEADA por Estok activo para que dos inquilinatos no
//     compartan carrito en el mismo navegador (aislamiento multi-tenant).
//
// QUÉ NO HACE
//   Este módulo NO muta la base: sólo guarda la lista del carrito. Las escrituras
//   las hacen otros dos módulos:
//     · la ENTRADA al carrito → lib/transitoPersistencia.ts desvincula el bulto
//       (`parent_contenedor = NULL` + habitación virtual «En Tránsito»), y
//     · la SALIDA hacia el destino → los receptores que ya existen
//       (lib/mapa/portales/transitoInterno.ts, lib/visorHabitacion.ts,
//       lib/visorContenedorGrande.ts, lib/almacenamientoBoard.ts) hablando el
//       contrato único de lib/arrastreEntidad.ts.
//
// Módulo sin DOM ni fetch: sólo estado + persistencia + el latido del carrito.
// =============================================================================

import { getEstokActivoId } from '../services/auth';

/** Latido del carrito (mismo documento). Lo dispara cada mutación de la lista. */
export const EVENTO_TRANSITO = 'estok:transito-cambiado';

/** Naturaleza del bulto que puede viajar en el carrito. */
export type TipoBultoTransito = 'objeto' | 'caja';

/**
 * Bulto retenido en el carrito. Guarda SÓLO datos de presentación (nombre e
 * imagen): la autoridad del inventario sigue siendo PostgreSQL, así que el
 * carrito nunca decide ubicaciones ni jerarquías.
 */
export interface ItemTransito {
  /** UUID real del recurso (objeto o contenedor). */
  id: string;
  /** Naturaleza explícita: define el recurso del PUT al soltarlo. */
  tipoEntidad: TipoBultoTransito;
  /** Nombre visible en el chip. */
  nombre: string;
  /** Minifoto del chip: foto real o ícono canónico (nunca vacío). */
  img: string;
  /** Procedencia legible («desde 🗄️ Estante 2»). Sólo informativa. */
  detalle?: string | null;
  /**
   * SNAPSHOT DE RECONCILIACIÓN: relación espacial REAL del bulto en PostgreSQL
   * (habitación + contenedor padre) inmediatamente DESPUÉS de persistir su
   * entrada en «En tránsito»: padre nulo + habitación VIRTUAL del limbo.
   *
   * No se muestra: es el dato con el que `bandejaTransitoLocal` detecta que el
   * bulto YA fue reubicado por un Drop aunque el carrito no se haya enterado.
   * Si la relación actual del padrón difiere de este snapshot, el bulto sale de
   * «En tránsito» solo (nunca queda dibujado en dos lugares a la vez).
   *
   * `null` en los ítems guardados antes de existir este campo: sin snapshot no
   * hay reconciliación posible, así que el ítem se respeta tal cual.
   */
  snapshot?: SnapshotEspacial | null;
}

/** Relación espacial de un bulto: la habitación y el contenedor que lo alojan. */
export interface SnapshotEspacial {
  /** UUID de la habitación (`null` = sin espacio físico). */
  ubicacion: string | null;
  /** UUID del contenedor padre (caja/mueble/estante, `null` = raíz suelta). */
  padre: string | null;
}

/** Prefijo de la clave de persistencia (se sufija con el Estok activo). */
const PREFIJO_CLAVE = 'estok_transito_mudanza';
/** Tope defensivo: un carrito de mudanza real nunca llega a este número. */
const MAXIMO_ITEMS = 60;

/** Clave de localStorage del Estok activo (carrito compartido por inquilinato). */
export function claveTransito(): string {
  const estok = getEstokActivoId();
  return estok ? `${PREFIJO_CLAVE}:${estok}` : PREFIJO_CLAVE;
}

/** Valida la forma mínima de un ítem leído de localStorage. */
function esItemTransito(valor: unknown): valor is ItemTransito {
  if (!valor || typeof valor !== 'object') return false;
  const item = valor as Record<string, unknown>;
  const id = String(item.id ?? '').trim();
  const tipo = String(item.tipoEntidad ?? '').trim();
  if (!id) return false;
  if (tipo !== 'objeto' && tipo !== 'caja') return false;
  return true;
}

/** Normaliza el snapshot espacial leído de localStorage (`null` si no existe). */
function normalizarSnapshot(valor: unknown): SnapshotEspacial | null {
  if (!valor || typeof valor !== 'object') return null;
  const crudo = valor as Record<string, unknown>;
  // Sin NINGUNA de las dos claves el ítem es viejo: no hay nada que reconciliar.
  if (!('ubicacion' in crudo) && !('padre' in crudo)) return null;
  return {
    ubicacion: crudo.ubicacion != null ? String(crudo.ubicacion) : null,
    padre: crudo.padre != null ? String(crudo.padre) : null,
  };
}


/**
 * Lista VIGENTE del carrito (copia defensiva: el consumidor no puede mutar el
 * estado compartido sin pasar por las funciones de este módulo).
 */
export function listarTransito(): ItemTransito[] {
  let crudo = '';
  try {
    crudo = localStorage.getItem(claveTransito()) ?? '';
  } catch {
    // Modo privado o almacenamiento bloqueado: el carrito no persiste.
    return [];
  }
  if (!crudo) return [];
  try {
    const datos = JSON.parse(crudo);
    if (!Array.isArray(datos)) return [];
    return datos.filter(esItemTransito).map((item) => ({
      id: String(item.id),
      tipoEntidad: item.tipoEntidad,
      nombre: String(item.nombre ?? '').trim() || 'Elemento',
      img: String(item.img ?? '').trim(),
      detalle: item.detalle != null ? String(item.detalle) : null,
      snapshot: normalizarSnapshot(item.snapshot),
    }));
  } catch {
    // JSON corrupto: se descarta en vez de romper la pantalla.
    return [];
  }
}

/** Cuántos bultos esperan destino (badge «📦 En tránsito (N)»). */
export function contarTransito(): number {
  return listarTransito().length;
}

/** Persiste la lista completa y emite el latido del carrito. */
function guardar(items: ItemTransito[]): void {
  try {
    localStorage.setItem(claveTransito(), JSON.stringify(items.slice(0, MAXIMO_ITEMS)));
  } catch {
    // Cuota llena / modo privado: la UI se repinta igual; sólo se pierde la
    // persistencia entre recargas.
  }
  window.dispatchEvent(new CustomEvent(EVENTO_TRANSITO));
}

/**
 * Agrega un bulto al carrito. Idempotente por `id`: volver a soltar el mismo
 * elemento no lo duplica (devuelve `duplicado` para que el consumidor avise).
 */
export function agregarATransito(item: ItemTransito): 'agregado' | 'duplicado' {
  const items = listarTransito();
  if (items.some((existente) => existente.id === item.id)) return 'duplicado';
  items.push({
    id: String(item.id),
    tipoEntidad: item.tipoEntidad,
    nombre: String(item.nombre ?? '').trim() || 'Elemento',
    img: String(item.img ?? '').trim(),
    detalle: item.detalle ?? null,
    // COPIA del snapshot: es la referencia con la que se detecta, más tarde, que
    // el bulto fue reubicado por un Drop (`bandejaTransitoLocal`).
    snapshot: item.snapshot
      ? { ubicacion: item.snapshot.ubicacion ?? null, padre: item.snapshot.padre ?? null }
      : null,
  });
  guardar(items);
  return 'agregado';
}

/** Saca un bulto del carrito. Devuelve `true` si estaba en la lista. */
export function quitarDeTransito(id: string): boolean {
  const items = listarTransito();
  const restantes = items.filter((item) => item.id !== id);
  if (restantes.length === items.length) return false;
  guardar(restantes);
  return true;
}

/** Vacía el carrito por completo. */
export function vaciarTransito(): void {
  if (!listarTransito().length) return;
  guardar([]);
}

/**
 * Conecta un consumidor al latido del carrito en los tres caminos que pueden
 * dejar la vista vieja (mismo patrón que lib/latidoInventario.ts):
 *   1. mutación en ESTA pestaña  → CustomEvent.
 *   2. mutación en OTRA pestaña  → evento nativo `storage` de la clave.
 *   3. restauración desde bfcache (Atrás/Adelante) → `pageshow` persistido.
 */
export function escucharTransito(recargar: () => void): void {
  window.addEventListener(EVENTO_TRANSITO, () => recargar());
  window.addEventListener('storage', (evento) => {
    if (evento.key === claveTransito()) recargar();
  });
  window.addEventListener('pageshow', (evento) => {
    if ((evento as PageTransitionEvent).persisted) recargar();
  });
}
