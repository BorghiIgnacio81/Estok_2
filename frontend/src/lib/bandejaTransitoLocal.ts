// =============================================================================
// «EN TRÁNSITO» DENTRO DE LA CANASTA · OVERLAY LOCAL (UI OPTIMISTA)
// -----------------------------------------------------------------------------
// El carrito «📦 En tránsito» (lib/transitoMudanza.ts) retiene bultos mientras el
// operador navega entre habitaciones, muebles y estantes. Por diseño ese módulo
// NO muta la base: la reubicación se persiste recién cuando el chip se suelta en
// un receptor real.
//
// CONSECUENCIA QUE ESTE MÓDULO CUBRE: la entrada al carrito SÍ persiste la
// desvinculación (lib/transitoPersistencia.ts deja `parent_contenedor = NULL` y
// el bulto en el limbo), pero quedan dos huecos que el overlay resuelve:
//   · ítems apartados ANTES de esa regla (localStorage viejo), que conservan en
//     PostgreSQL su relación anterior, y
//   · cualquier desfase entre el carrito y el padrón en otra pestaña.
// Sin el overlay, el filtro de «cajas sueltas» (checkbox «Mostrar todas las
// cajas» DESMARCADO) ocultaba esos bultos y el operador no los encontraba hasta
// recargar la página.
//
// OVERLAY: todo bulto retenido en el carrito se presenta como RAÍZ SUELTA
// (`parent_contenedor = null`) en la habitación VIRTUAL «En Tránsito». Con eso:
//
//   1. RÓTULO · el chip muestra «· En tránsito» (mismo predicado
//      `esCajaEnLimbo` / `esObjetoEnLimbo` que usa el resto de la app).
//   2. Jerarquía coherente mientras el bulto está apartado: la relación que ve
//      el padrón es la del limbo (padre nulo), así que el overlay declara esa
//      misma relación para la presentación y el chip queda listado UNA sola vez.
//   3. REACTIVIDAD INMEDIATA · el overlay se recalcula en CADA `render()` y el
//      repintado lo dispara el latido del carrito (`escucharTransito`).
//
// REGLA DE ESTADO ÚNICA (sin contradicciones)
//   `en_transito = true`  ⇔ el bulto está en el carrito (localStorage).
//   `parent_contenedor = null` ⇔ el overlay lo presenta como RAÍZ SUELTA.
//
//   · «📦 En tránsito» → `en_transito = true` Y padre nulo (el overlay garantiza
//     el padre nulo, así que la tarjeta sólo lista bultos sin contenedor).
//   · «Cajas sueltas»  → padre nulo, CON o SIN tránsito: la caja apartada se
//     dibuja en los DOS paneles a propósito (bandejaColumnas.ts ya no excluye los
//     ids del carrito). Al soltarla sobre un estante/mueble el Drop le asigna el
//     padre y sale de ambos.
//
//   RECONCILIACIÓN CONTRA EL PADRÓN (`en_transito = false` automático): cada
//   ítem del carrito guarda un snapshot de la relación espacial que tenía al
//   apartarse (`ItemTransito.snapshot`, tomado en `transitoMudanzaZona.ts`). Si el
//   padrón devuelve otra relación, significa que el Drop YA se persistió
//   (`parent_contenedor` = estante destino) y el carrito se quedó con una entrada
//   vieja: ese bulto se prohíbe en «En tránsito» y se lo saca de la lista en el
//   acto. Es la red de seguridad para el caso «Caja 01 quedó guardada en
//   Estante 1 pero seguía dibujada en tránsito».
//
// QUÉ NO HACE
//   · No muta la base ni reemplaza al servidor: PostgreSQL sigue siendo la
//     autoridad del inventario.
//   · No escribe sobre el padrón: `aplicarTransitoLocal` devuelve una COPIA con
//     el overlay aplicado, de modo que al sacar el bulto del carrito (o después
//     de soltarlo en un receptor) la pieza recupera su jerarquía REAL.
//   · No inventa registros: sólo superpone el estado del carrito sobre los
//     bultos que el padrón ya trajo (`?bandeja=todos`).
// =============================================================================

// Estado GLOBAL y PERSISTENTE del carrito (localStorage por Estok activo).
import { listarTransito, quitarDeTransito, type ItemTransito } from './transitoMudanza';
// Nombre canónico del limbo de mudanza: fuente ÚNICA del concepto en el cliente.
import { NOMBRES_LIMBO } from './taxonomiaContenedor';
import type {
  ContenedorBandeja,
  DatosBandeja,
  ObjetoBandeja,
} from './bandejaSinUbicarDatos';

/** Rótulo de la habitación virtual donde esperan los bultos apartados. */
export const NOMBRE_TRANSITO_LOCAL: string = NOMBRES_LIMBO[0];

/**
 * CAJA / MUEBLE retenido: RAÍZ SUELTA en el limbo virtual.
 *
 * `parent_contenedor = null` es lo que la vuelve a listar como raíz suelta;
 * `ubicacion_nombre` = limbo la rescata de la purga de arquitectura modelada
 * (una caja desvinculada puede conservar `ui_*` residual del lienzo).
 */
function cajaEnTransito(caja: ContenedorBandeja): ContenedorBandeja {
  return {
    ...caja,
    parent_contenedor: null,
    ubicacion_nombre: NOMBRE_TRANSITO_LOCAL,
  };
}

/** OBJETO retenido: fuera de toda caja/mueble y sin espacio físico fijo. */
function objetoEnTransito(objeto: ObjetoBandeja): ObjetoBandeja {
  return {
    ...objeto,
    contenedor: null,
    ubicacion_nombre: NOMBRE_TRANSITO_LOCAL,
  };
}

/** Relación espacial REAL de un bulto según el padrón del servidor. */
interface RelacionPadron {
  /** Habitación que lo aloja (`null` = sin espacio físico). */
  ubicacion: string | null;
  /** Contenedor padre (`null` = raíz suelta). */
  padre: string | null;
}

/** Relación espacial de una CAJA del padrón (`null` = no vino en el payload). */
function relacionDeCaja(caja: ContenedorBandeja | undefined): RelacionPadron | null {
  if (!caja) return null;
  return { ubicacion: caja.ubicacion ?? null, padre: caja.parent_contenedor ?? null };
}

/** Relación espacial de un OBJETO del padrón (`contenedor` = caja que lo aloja). */
function relacionDeObjeto(objeto: ObjetoBandeja | undefined): RelacionPadron | null {
  if (!objeto) return null;
  return { ubicacion: objeto.ubicacion ?? null, padre: objeto.contenedor ?? null };
}

/**
 * ¿El bulto CAMBIÓ de relación espacial desde que se lo apartó?
 *
 * Sin snapshot (ítems guardados antes de existir el dato) NO se reconcilia: no
 * hay forma de distinguir un apartado pendiente de uno ya reubicado, así que se
 * respeta el carrito.
 */
function fueReubicado(item: ItemTransito, ahora: RelacionPadron): boolean {
  const antes = item.snapshot;
  if (!antes) return false;
  return antes.ubicacion !== ahora.ubicacion || antes.padre !== ahora.padre;
}

/**
 * BAJA DIFERIDA de las entradas obsoletas del carrito.
 *
 * Se difiere con `setTimeout(0)` a propósito: `quitarDeTransito` emite el latido
 * del carrito y ese latido vuelve a entrar a `render()`. Hacerlo dentro del
 * repintado en curso dejaría el DOM pintado con el padrón viejo.
 */
function olvidarReubicados(ids: string[]): void {
  window.setTimeout(() => {
    for (const id of ids) quitarDeTransito(id);
  }, 0);
}

/**
 * Aplica el estado del carrito «📦 En tránsito» sobre el padrón ya cargado.
 *
 * ESTADO ÚNICO: todo bulto del carrito se presenta como RAÍZ SUELTA del limbo
 * (`parent_contenedor` / `contenedor` = null), así que cumple la condición del
 * panel «📦 En tránsito» (`en_transito = true` Y padre nulo) y A LA VEZ la de
 * «Cajas sueltas» (padre nulo). Si el padrón demuestra que YA fue reubicado (su
 * `parent_contenedor`/`contenedor` o su `ubicacion` cambió respecto del snapshot
 * del apartado), se prohíbe dibujarlo como tránsito y se purga del carrito: es el
 * `en_transito = false` automático que lo saca de los dos paneles.
 *
 * Devuelve COPIAS: el padrón original (`contenedores` / `objetos` del módulo de
 * estado de la canasta) nunca se muta, así sacar un bulto del carrito restituye
 * su jerarquía real sin volver a consultar la API.
 */
export function aplicarTransitoLocal(datos: DatosBandeja): DatosBandeja {
  const cajas = new Set<string>();
  const objetos = new Set<string>();
  const reubicados: string[] = [];
  // Índices del padrón: la relación REAL de cada bulto en PostgreSQL.
  const cajasPorId = new Map(datos.contenedores.map((caja) => [caja.id, caja] as const));
  const objetosPorId = new Map(datos.objetos.map((objeto) => [objeto.id, objeto] as const));

  for (const item of listarTransito()) {
    const relacion =
      item.tipoEntidad === 'caja'
        ? relacionDeCaja(cajasPorId.get(item.id))
        : relacionDeObjeto(objetosPorId.get(item.id));
    if (relacion && fueReubicado(item, relacion)) {
      reubicados.push(item.id);
      continue;
    }
    if (item.tipoEntidad === 'caja') cajas.add(item.id);
    else objetos.add(item.id);
  }

  if (reubicados.length) olvidarReubicados(reubicados);

  // Camino rápido: sin bultos retenidos el overlay es una operación nula.
  if (!cajas.size && !objetos.size) return datos;
  return {
    contenedores: datos.contenedores.map((caja) =>
      cajas.has(caja.id) ? cajaEnTransito(caja) : caja,
    ),
    objetos: datos.objetos.map((objeto) =>
      objetos.has(objeto.id) ? objetoEnTransito(objeto) : objeto,
    ),
  };
}

