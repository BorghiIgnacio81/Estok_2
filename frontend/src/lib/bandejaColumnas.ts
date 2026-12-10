// =============================================================================
// LAS DOS COLUMNAS DE LA CANASTA «🧺 ELEMENTOS POR UBICAR»
// -----------------------------------------------------------------------------
// Módulo PURO (sin DOM ni fetch): recibe el padrón ya normalizado por
// `bandejaSinUbicarDatos.ts` (`?bandeja=todos`) y devuelve las DOS columnas con
// sus chips, aplicando el ALCANCE que elige el operador con los checkboxes:
//
//   📦 CAJAS Y MUEBLES        · checkbox «Mostrar todas las cajas»
//        · DESMARCADO (default) → TODAS las cajas con `parent_contenedor IS
//          NULL` (ver `esCajaSueltaDeBandeja`), estén o NO en tránsito: una caja
//          apartada en el carrito «📦 En tránsito» no tiene contenedor padre, así
//          que se lista ADEMÁS en el carrito. REGLA DE ESTADO ÚNICA:
//            · «📦 En tránsito» → `en_transito = true` Y padre nulo.
//            · «Cajas sueltas»  → padre nulo (con o sin tránsito).
//        · MARCADO → TODAS las cajas y muebles del inventario, incluidas las
//          que ya están dentro de otra caja o mueble (`parent_contenedor`
//          NOT NULL) y los muebles móviles del visor.
//
//   🧸 OBJETOS                · checkbox «Mostrar todos los objetos»
//        · DESMARCADO (default) → sólo objetos SUELTOS
//          (`contenedor IS NULL`: la cortadora de pasto, la escalera…).
//        · MARCADO → TODOS los objetos, incluso los guardados dentro de una
//          caja o un mueble (`contenedor` NOT NULL).
//
// El universo lo entrega PostgreSQL (`?bandeja=todos`, con la arquitectura
// modelada ya purgada); acá sólo se aplica el alcance y se arman los chips. Las
// dos columnas son DISJUNTAS: un Objeto declarado caja viaja SIEMPRE con las
// cajas y jamás se duplica entre los objetos sueltos.
// =============================================================================

import type { ChipBandeja, ColumnaBandeja } from './bandejaChipHtml';
import type { ContenedorBandeja, ObjetoBandeja } from './bandejaSinUbicarDatos';
import {
  esCajaEnLimbo,
  esCajaSueltaDeBandeja,
  esHabitacionLimbo,
  esMuebleMovil,
  esObjetoAlojadoEnContenedor,
  esObjetoContenedor,
} from './taxonomiaContenedor';
// Iconografía de interfaz: rutas canónicas (WebP optimizados) en UN solo módulo.
import { ASSET_CAJA, ASSET_MUEBLE } from './assetsUi';
// ICONO CANÓNICO DEL OBJETO + FOTO REAL: la minifoto de cada chip se resuelve con
// la fuente ÚNICA de las listas (lib/objetos/minifotoObjeto.ts).
import { tieneFotoObjeto, urlImagenObjeto } from './objetos/minifotoObjeto';
// ICONO ESTÁNDAR DE CAJA DE CARTÓN (📦): fuente única compartida con el Visor,
// los minimapas y la Mudanza (lib/iconosFisicos.ts). Una CAJA LLENA declarada
// como Objeto se rotula con la caja, nunca con el osito de los objetos sueltos.
import { ICONO_CAJA } from './iconosFisicos';

const IMG_CONTENEDOR_PEQUENO = ASSET_CAJA;

/**
 * ALCANCE de cada columna (estado de los dos checkboxes de la cabecera).
 *
 * `true` = «Mostrar todas las cajas» / «Mostrar todos los objetos» tildado.
 * El estado vive en `bandejaSinUbicar.ts` (módulo de estado de la canasta) y
 * sobrevive a los repintados por `innerHTML`.
 */
export interface AlcanceBandeja {
  cajas: boolean;
  objetos: boolean;
}

/** Alcance por DEFECTO: las dos columnas muestran sólo lo que está suelto. */
export const ALCANCE_POR_DEFECTO: AlcanceBandeja = { cajas: false, objetos: false };

/** OBJETO-CAJA SUELTO: registro declarado caja/contenedor sin contenedor. */
function esObjetoCajaSuelto(o: ObjetoBandeja): boolean {
  return esObjetoContenedor(o) && !esObjetoAlojadoEnContenedor(o);
}

/** OBJETO registrado en la HABITACIÓN VIRTUAL del limbo de mudanza. */
function estaEnHabitacionLimbo(o: ObjetoBandeja): boolean {
  return o.ubicacion != null && esHabitacionLimbo(o.ubicacion_nombre);
}

/**
 * OBJETO SIN HOGAR FÍSICO: sin caja Y en el limbo virtual (o sin ubicación).
 * Sólo se usa para rotular el chip «· En tránsito»: NO filtra qué se lista.
 */
function esObjetoEnLimbo(o: ObjetoBandeja): boolean {
  return !esObjetoAlojadoEnContenedor(o) && (o.ubicacion == null || estaEnHabitacionLimbo(o));
}

/**
 * Chip de CAJA / MUEBLE.
 *
 * `enTransito` rotula las piezas del limbo de mudanza (habitación virtual o sin
 * ubicación). `anidado` marca las que el operador ve GRACIAS al checkbox
 * «Mostrar todas las cajas»: viven dentro de otra caja o mueble. Los muebles
 * móviles usan su propio ícono y la variante visual `.bandeja-chip-mueble`.
 */
function chipContenedor(c: ContenedorBandeja): ChipBandeja {
  const esMueble = esMuebleMovil(c);
  return {
    id: c.id,
    nombre: c.nombre,
    tipo: 'contenedor',
    img: esMueble ? ASSET_MUEBLE : IMG_CONTENEDOR_PEQUENO,
    icono: esMueble ? '🛋️' : '📦',
    variante: esMueble ? 'mueble' : undefined,
    enTransito: esCajaEnLimbo(c),
    anidado: c.parent_contenedor != null,
  };
}

/** Chip de un OBJETO fino (MINIFOTO real o ícono canónico por categoría). */
function chipObjeto(o: ObjetoBandeja): ChipBandeja {
  return {
    id: o.id,
    nombre: o.nombre,
    tipo: 'objeto',
    // MINIFOTO: foto real si existe; sin foto, «Muebles» → /mueble.webp y el
    // resto → /fluffy-objeto.webp (fuente única lib/objetos/minifotoObjeto.ts).
    img: urlImagenObjeto(o),
    enTransito: esObjetoEnLimbo(o),
    anidado: esObjetoAlojadoEnContenedor(o),
  };
}

/**
 * Chip de un OBJETO CONTENEDOR (caja declarada por `es_contenedor=true`, por
 * CAJA LLENA / lote en foto `esta_llena=true`, por la categoría «Cajas y
 * Contenedores» o por su rótulo numerado). Conserva `tipo='objeto'` a propósito:
 * el registro físico es un Objeto y el arrastre debe seguir persistiendo por
 * PUT /objetos/{id}. Sólo cambia la iconografía y la columna donde se lista.
 */
function chipObjetoContenedor(o: ObjetoBandeja): ChipBandeja {
  return {
    id: o.id,
    nombre: o.nombre,
    tipo: 'objeto',
    // ÍCONO ESTÁNDAR DE CAJA DE CARTÓN: una caja (llena o no, con o sin fotos)
    // NUNCA se rotula con el osito 🧸 de los objetos sueltos.
    icono: ICONO_CAJA,
    // MINIFOTO de la caja declarada como Objeto (foto real) o el ícono de caja.
    img: tieneFotoObjeto(o) ? urlImagenObjeto(o) : IMG_CONTENEDOR_PEQUENO,
    enTransito: esObjetoEnLimbo(o),
    anidado: esObjetoAlojadoEnContenedor(o),
  };
}

/**
 * Construye las DOS columnas con sus chips según el alcance vigente.
 *
 * El reparto es DISJUNTO: los Objetos declarados caja viajan con las cajas
 * (columna 1) y los objetos finos con los objetos (columna 2), de modo que
 * ningún bulto se lista dos veces.
 *
 * ESTADO «EN TRÁNSITO»: NO se excluye nada de la columna. La única condición de
 * «Cajas sueltas» es NO tener contenedor padre (`parent_contenedor IS NULL`),
 * así que una caja apartada en el carrito «📦 En tránsito» se lista en los DOS
 * lugares a propósito: en la tarjeta del carrito (porque su `en_transito` es
 * verdadero) y acá (porque su padre es nulo). El chip conserva el rótulo
 * «· En tránsito». Al soltarla sobre un estante/mueble el Drop le asigna el
 * padre (`en_transito = false`) y desaparece de ambos paneles.
 */
export function construirColumnas(
  contenedores: ContenedorBandeja[],
  objetos: ObjetoBandeja[],
  alcance: AlcanceBandeja = ALCANCE_POR_DEFECTO,
): ColumnaBandeja[] {
  // SEPARACIÓN DE BULTOS CONTENEDOR: los Objetos declarados caja/contenedor
  // viajan con las CAJAS y JAMÁS se listan como objetos sueltos.
  const objetosContenedor = objetos.filter(esObjetoContenedor);
  const objetosSimples = objetos.filter((o) => !esObjetoContenedor(o));

  // COLUMNA 1 · CAJAS Y MUEBLES
  // FILTRO DE RAÍZ (alcance por defecto): toda caja con `parent_contenedor`
  // nulo, esté o no en tránsito. Una caja con contenedor padre ya está ubicada
  // dentro de un estante/mueble y no se lista.
  const cajas = alcance.cajas
    ? contenedores
    : contenedores.filter((caja) => esCajaSueltaDeBandeja(caja));
  const cajasObjeto = alcance.cajas
    ? objetosContenedor
    : objetosContenedor.filter((o) => esObjetoCajaSuelto(o));

  // COLUMNA 2 · OBJETOS
  const objetosVisibles = alcance.objetos
    ? objetosSimples
    : objetosSimples.filter((o) => !esObjetoAlojadoEnContenedor(o));

  return [
    {
      clave: 'cajas',
      titulo: '📦 Cajas y Muebles',
      etiquetaAlcance: 'Mostrar todas las cajas',
      descripcion: alcance.cajas
        ? 'TODAS las cajas y muebles del inventario, incluidas las que ya están guardadas dentro de otra caja o mueble.'
        : 'Sólo cajas SUELTAS (sin contenedor padre), incluidas las que están «En tránsito»: listas para arrastrarlas a un estante o a una habitación.',
      vacio: alcance.cajas
        ? 'Sin cajas ni muebles en el inventario.'
        : 'Sin cajas sueltas para reubicar.',
      alcanceTodos: alcance.cajas,
      chips: cajas.map(chipContenedor).concat(cajasObjeto.map(chipObjetoContenedor)),
    },
    {
      clave: 'objetos',
      titulo: '🧸 Objetos',
      etiquetaAlcance: 'Mostrar todos los objetos',
      descripcion: alcance.objetos
        ? 'TODOS los objetos del inventario, incluidos los guardados dentro de una caja o un mueble.'
        : 'Sólo objetos SUELTOS (sin caja): están en la habitación o el espacio, fuera de todo mueble o caja.',
      vacio: alcance.objetos
        ? 'Sin objetos en el inventario.'
        : 'Sin objetos sueltos para reubicar.',
      alcanceTodos: alcance.objetos,
      chips: objetosVisibles.map(chipObjeto),
    },
  ];
}
