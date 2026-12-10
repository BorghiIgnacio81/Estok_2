// =============================================================================
// LAS TRES SECCIONES DE LA CANASTA «🧺 ELEMENTOS POR UBICAR»
// -----------------------------------------------------------------------------
// Módulo PURO (sin DOM ni fetch): recibe los bultos ya normalizados por
// `bandejaSinUbicarDatos.ts` y devuelve las TRES secciones con sus chips.
//
// FILTROS EXACTOS (espejo del ORM de `?bandeja=true`):
//   1 · Objetos a Reubicar → `contenedor_id IS NULL` Y con ubicación: el objeto
//                            ESTÁ en la habitación/espacio (cortadora de pasto,
//                            escalera…), pero fuera de todo mueble o caja. Es
//                            el bulto que el operador arrastra al lienzo.
//   2 · Objetos Sueltos    → `contenedor_id IS NULL` Y `ubicacion_id IS NULL`:
//                            no tienen ningún hogar asignado (globales).
//   3 · Cajas Sueltas      → cajas/contenedores (incluidos los Objetos-caja) con
//                            `parent_contenedor IS NULL`: no están metidas
//                            dentro de otra caja ni de un mueble.
//
// FILTRO SECUNDARIO ELIMINADO: la versión anterior exigía además que el objeto
// estuviera «en tránsito o sin ubicación», así que un objeto suelto DENTRO de
// una habitación no aparecía en ninguna pestaña. La única condición espacial
// válida es NO tener contenedor (ni objeto padre): su lugar físico se resuelve
// arrastrándolo a una división, estante o caja del lienzo.
//
// Las tres secciones son DISJUNTAS (un bulto cae en una y sólo una), de modo que
// los contadores de las solapas suman el total de la canasta.
// =============================================================================

import type { ChipBandeja, GrupoChips } from './bandejaChipHtml';
import type { ContenedorBandeja, ObjetoBandeja } from './bandejaSinUbicarDatos';
import {
  esCajaEnLimbo,
  esCajaMovil,
  esHabitacionLimbo,
  esObjetoAlojadoEnContenedor,
  esObjetoContenedor,
} from './taxonomiaContenedor';
// Iconografía de interfaz: rutas canónicas (WebP optimizados) en UN solo módulo.
import { ASSET_CAJA } from './assetsUi';
// ICONO CANÓNICO DEL OBJETO + FOTO REAL: la minifoto de cada chip se resuelve con
// la fuente ÚNICA de las listas (lib/objetos/minifotoObjeto.ts).
import { tieneFotoObjeto, urlImagenObjeto } from './objetos/minifotoObjeto';
// ICONO ESTÁNDAR DE CAJA DE CARTÓN (📦): fuente única compartida con el Visor,
// los minimapas y la Mudanza (lib/iconosFisicos.ts). Una CAJA LLENA declarada
// como Objeto se rotula con la caja, nunca con el osito de los objetos sueltos.
import { ICONO_CAJA } from './iconosFisicos';

const IMG_CONTENEDOR_PEQUENO = ASSET_CAJA;

/** Caja móvil (tipo=CAJA, no inmueble): reutiliza la whitelist compartida. */
function esCaja(c: ContenedorBandeja): boolean {
  return esCajaMovil(c);
}

/** CAJA SUELTA: caja móvil sin contenedor padre (no está dentro de nada). */
function esCajaSuelta(c: ContenedorBandeja): boolean {
  return esCaja(c) && c.parent_contenedor == null;
}

/**
 * OBJETO-CAJA SUELTO: registro declarado caja/contenedor que no está guardado
 * dentro de otro contenedor (`contenedor_id IS NULL`).
 */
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
 * Chip de CAJA / CONTENEDOR. `enTransito` rotula las que están en el limbo de
 * mudanza (habitación virtual o sin ubicación): son las que hay que reubicar.
 */
function chipContenedor(c: ContenedorBandeja): ChipBandeja {
  return {
    id: c.id,
    nombre: c.nombre,
    tipo: 'contenedor',
    img: IMG_CONTENEDOR_PEQUENO,
    enTransito: esCajaEnLimbo(c),
  };
}

/** Chip de un OBJETO fino suelto (MINIFOTO real o ícono canónico por categoría). */
function chipObjeto(o: ObjetoBandeja): ChipBandeja {
  return {
    id: o.id,
    nombre: o.nombre,
    tipo: 'objeto',
    // MINIFOTO: foto real si existe; sin foto, «Muebles» → /mueble.webp y el
    // resto → /fluffy-objeto.webp (fuente única lib/objetos/minifotoObjeto.ts).
    img: urlImagenObjeto(o),
    enTransito: esObjetoEnLimbo(o),
  };
}

/**
 * Chip de un OBJETO CONTENEDOR (caja declarada por `es_contenedor=true`, por
 * CAJA LLENA / lote en foto `esta_llena=true`, por la categoría «Cajas y
 * Contenedores» o por su rótulo numerado). Conserva `tipo='objeto'` a propósito:
 * el registro físico es un Objeto y el arrastre debe seguir persistiendo por
 * PUT /objetos/{id}. Sólo cambia la iconografía y la sección donde se lista.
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
  };
}

/** Construye las TRES secciones con sus filtros exactos y sus chips. */
export function construirPestanas(
  contenedores: ContenedorBandeja[],
  objetos: ObjetoBandeja[],
): GrupoChips[] {
  // SEPARACIÓN DE BULTOS CONTENEDOR: los Objetos declarados caja/contenedor
  // viajan con las CAJAS (sección 3) y JAMÁS se listan como objetos sueltos.
  const objetosContenedor = objetos.filter(esObjetoContenedor);
  const objetosSimples = objetos.filter((o) => !esObjetoContenedor(o));
  // OBJETOS QUE NO ESTÁN GUARDADOS EN NADA: condición ÚNICA de las secciones 1
  // y 2 (sin filtro secundario de tránsito ni de espacio físico).
  const objetosLibres = objetosSimples.filter((o) => !esObjetoAlojadoEnContenedor(o));
  return [
    {
      clave: 'objetos-reubicar',
      titulo: 'Objetos a Reubicar',
      descripcion:
        'Objetos sin caja (contenedor_id IS NULL) que están en la habitación o espacio actual: fuera de todo mueble o caja. Arrastralos a una división, estante o caja del lienzo.',
      chips: objetosLibres.filter((o) => o.ubicacion != null).map(chipObjeto),
    },
    {
      clave: 'objetos-sueltos',
      titulo: 'Objetos Sueltos',
      descripcion:
        'Objetos sin caja y sin ubicación (contenedor_id IS NULL AND ubicacion_id IS NULL): no tienen ningún hogar asignado.',
      chips: objetosLibres.filter((o) => o.ubicacion == null).map(chipObjeto),
    },
    {
      clave: 'cajas-sueltas',
      titulo: 'Cajas Sueltas',
      descripcion:
        'Todas las cajas y contenedores sin contenedor padre (contenedor_padre_id IS NULL): no están metidas dentro de otra caja ni de un mueble.',
      chips: contenedores
        .filter(esCajaSuelta)
        .map(chipContenedor)
        .concat(objetosContenedor.filter(esObjetoCajaSuelto).map(chipObjetoContenedor)),
    },
  ];
}

