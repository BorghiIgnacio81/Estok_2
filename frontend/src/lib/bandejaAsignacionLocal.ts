// =============================================================================
// ASIGNACIÓN OPTIMISTA DE LA CANASTA («guardado dentro» sin esperar la red)
// -----------------------------------------------------------------------------
// PROBLEMA QUE RESUELVE
//   Al arrastrar una caja a una división, estante o compartimento, el Drop
//   persiste `parent_contenedor` (Contenedor) o `contenedor` (Objeto). La canasta
//   «🧺 Elementos por ubicar» seguía mostrándola entre las «Cajas sueltas»
//   porque su padrón en memoria era el de ANTES del PUT: el filtro
//   (`esCajaSueltaDeBandeja`, checkbox «Mostrar todas las cajas» DESMARCADO)
//   sólo se re-evaluaba al volver la respuesta del servidor —o al recargar—.
//
// OVERLAY (UI OPTIMISTA)
//   El handler del Drop anota acá el destino real y dispara un repintado
//   inmediato de la canasta. `aplicarAsignacionLocal` superpone esa relación
//   sobre el padrón ya cargado, así el filtro ve `parent_contenedor` / `contenedor`
//   NO nulo en el acto y la caja deja de listarse como suelta.
//
//   · «Mostrar todas las cajas» MARCADO → la caja vuelve a ser visible como
//     parte del inventario general: el overlay NO la oculta, sólo le asigna el
//     contenedor padre (mismo criterio que el padrón del servidor).
//   · La anotación se DESCARTA sola cuando el padrón del servidor ya refleja la
//     relación (PostgreSQL es la autoridad) o cuando vence `VIGENCIA_MS`.
//   · Si el PUT falla, el Drop llama `olvidarAsignacionLocal` y la caja vuelve
//     a su columna de inmediato (rollback de la UI optimista).
//
// QUÉ NO HACE
//   · No muta la base ni reemplaza al servidor: devuelve COPIAS del padrón.
//   · No inventa registros ni reordena columnas: sólo declara el padre.
//   · No usa localStorage: es memoria de sesión, sin estado zombi entre recargas.
// =============================================================================

import type {
  ContenedorBandeja,
  DatosBandeja,
  ObjetoBandeja,
} from './bandejaSinUbicarDatos';

/** Naturaleza del bulto: `caja` → `Contenedor`, `objeto` → `Objeto`. */
export type TipoEntidadBandeja = 'caja' | 'objeto';

/** Asignación declarada por un Drop: el bulto pasa a vivir DENTRO de `destinoId`. */
export interface AsignacionLocal {
  /** id REAL del bulto (Contenedor u Objeto según `tipoEntidad`). */
  id: string;
  tipoEntidad: TipoEntidadBandeja;
  /** Contenedor / estante / división receptora (nunca nulo). */
  destinoId: string;
}

/**
 * Evento LOCAL de repintado: la canasta vive en el mismo documento que el Drop,
 * así que no hace falta marca cross-tab (`storage`) como en el carrito.
 */
const EVENTO_ASIGNACION = 'estok:bandeja-asignacion';

/**
 * Vigencia máxima de una anotación SIN confirmación del servidor.
 *
 * Es sólo la red de seguridad: lo normal es que la anotación desaparezca en el
 * primer padrón que ya traiga la relación desde PostgreSQL (ver
 * `aplicarAContenedor` / `aplicarAObjeto`). Si el servidor nunca confirma (red
 * caída silenciosa), la pieza vuelve a listarse al vencer este plazo en vez de
 * quedar oculta para siempre.
 */
const VIGENCIA_MS = 15_000;

/** Anotación en memoria: destino declarado + instante de registro. */
interface EntradaAsignacion {
  destinoId: string;
  at: number;
}

/** Anotaciones vigentes, indexadas por `${tipoEntidad}:${id}`. */
const pendientes = new Map<string, EntradaAsignacion>();

/** Clave única del bulto dentro del overlay. */
function claveDe(tipoEntidad: TipoEntidadBandeja, id: string): string {
  return `${tipoEntidad}:${id}`;
}

/**
 * Avisa a la canasta que el overlay cambió.
 *
 * El repintado se DIFIERE un turno (`setTimeout 0`) a propósito: el nodo que se
 * está arrastrando sigue en el DOM hasta que el navegador cierra el gesto con
 * `dragend`, y reemplazarlo antes dejaría el arrastre sin su origen. Los datos
 * ya quedaron anotados, así que cualquier render que ocurra en el medio (por
 * ejemplo el latido del inventario) también los ve.
 */
function avisarAsignacion(): void {
  window.setTimeout(() => {
    window.dispatchEvent(new CustomEvent(EVENTO_ASIGNACION));
  }, 0);
}

/**
 * ANOTA el destino de un bulto recién soltado (UI optimista) y pide repintar la
 * canasta. Idempotente: volver a soltar el mismo bulto sólo actualiza el destino.
 */
export function registrarAsignacionLocal(asignacion: AsignacionLocal): void {
  const id = String(asignacion.id ?? '').trim();
  const destinoId = String(asignacion.destinoId ?? '').trim();
  if (!id || !destinoId) return;
  pendientes.set(claveDe(asignacion.tipoEntidad, id), { destinoId, at: Date.now() });
  avisarAsignacion();
}

/**
 * ROLLBACK de la UI optimista: el PUT del Drop falló (o el bulto se extrajo y
 * vuelve a estar suelto), así que la anotación se borra y la canasta se repinta
 * con el padrón real.
 */
export function olvidarAsignacionLocal(asignacion: {
  id: string;
  tipoEntidad: TipoEntidadBandeja;
}): void {
  const id = String(asignacion.id ?? '').trim();
  if (!id) return;
  if (pendientes.delete(claveDe(asignacion.tipoEntidad, id))) avisarAsignacion();
}

/** Copia del padrón con el overlay aplicado sobre UNA caja/mueble. */
function aplicarAContenedor(
  caja: ContenedorBandeja,
  vigentes: Map<string, EntradaAsignacion>,
): ContenedorBandeja {
  const clave = claveDe('caja', caja.id);
  const entrada = vigentes.get(clave);
  if (!entrada) return caja;
  // El servidor YA trae un padre (la relación se persistió o el operador la
  // cambió desde otra vista): su padrón manda y la anotación se descarta.
  if (caja.parent_contenedor) {
    pendientes.delete(clave);
    return caja;
  }
  return { ...caja, parent_contenedor: entrada.destinoId };
}

/** Copia del padrón con el overlay aplicado sobre UN objeto. */
function aplicarAObjeto(
  objeto: ObjetoBandeja,
  vigentes: Map<string, EntradaAsignacion>,
): ObjetoBandeja {
  const clave = claveDe('objeto', objeto.id);
  const entrada = vigentes.get(clave);
  if (!entrada) return objeto;
  // Mismo criterio que las cajas: el dato del servidor es la autoridad.
  if (objeto.contenedor) {
    pendientes.delete(clave);
    return objeto;
  }
  return { ...objeto, contenedor: entrada.destinoId };
}

/**
 * Superpone las asignaciones optimistas vigentes sobre el padrón cargado.
 *
 * Devuelve COPIAS: el padrón del módulo de estado (`contenedores` / `objetos`)
 * nunca se muta, así que al confirmar el servidor —o al vencer la anotación— la
 * canasta recupera la jerarquía real sin volver a consultar la API por sí sola.
 */
export function aplicarAsignacionLocal(datos: DatosBandeja): DatosBandeja {
  if (!pendientes.size) return datos;
  const ahora = Date.now();
  const vigentes = new Map<string, EntradaAsignacion>();
  for (const [clave, entrada] of pendientes) {
    if (ahora - entrada.at > VIGENCIA_MS) {
      pendientes.delete(clave);
      continue;
    }
    vigentes.set(clave, entrada);
  }
  if (!vigentes.size) return datos;
  return {
    contenedores: datos.contenedores.map((caja) => aplicarAContenedor(caja, vigentes)),
    objetos: datos.objetos.map((objeto) => aplicarAObjeto(objeto, vigentes)),
  };
}

/**
 * Conecta la canasta al overlay: cada anotación (o rollback) repinta las dos
 * columnas con el alcance vigente, sin F5 ni consulta extra al servidor.
 */
export function escucharAsignacion(recargar: () => void): void {
  window.addEventListener(EVENTO_ASIGNACION, () => recargar());
}
