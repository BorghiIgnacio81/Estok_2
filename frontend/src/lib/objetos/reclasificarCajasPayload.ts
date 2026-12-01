// =============================================================================
// RECLASIFICACIÓN DEFENSIVA DE CAJAS EN EL PAYLOAD DE /api/contenedores/arbol/
// -----------------------------------------------------------------------------
// PROBLEMA QUE RESUELVE
//   Las cajas creadas a partir de LOTES DE FOTOS (colecciones de revistas,
//   cajas de libros, adaptadores…) tienen una categoría temática y pueden
//   viajar en `sueltos` si el backend que respondió es anterior a la regla
//   `esta_llena ⇒ contenedor`. Este módulo replica la clasificación del
//   servidor en el cliente para que esas tarjetas se pinten SIEMPRE dentro de
//   «📦 Cajas e Inventario Interno» y nunca bajo «🧸 Objetos Sueltos o sin Caja».
//
// REGLA (fuente única del cliente: `taxonomiaContenedor.esObjetoContenedor`)
//   Pertenece a la SECCIÓN 1 toda entidad con:
//     · `es_contenedor === true`, o
//     · `esta_llena === true` (caja de lote en foto), o
//     · categoría «Cajas y Contenedores» / rótulo que empieza por «Caja».
//   Sólo quedan en `sueltos` los artículos individuales que NO son contenedores
//   (`es_contenedor === false` y `esta_llena === false`).
//
// CAPA 100% PURA: no toca el DOM ni hace consultas. Devuelve un payload NUEVO
// (sin mutar el original) y conserva el contrato de nodo de caja del backend
// (`origen='objeto'`), que es lo que usa el render para enlazar la tarjeta a
// /objetos/{id} en vez del visor de contenedores.
// =============================================================================

import { esObjetoContenedor } from '../taxonomiaContenedor';
import type { ObjetoArbol, PayloadArbol } from '../listadoObjetosPiezas';
import type { NodoCaja } from '../rutaCajaMinimapas';

/** ¿El registro declara ser caja/contenedor (marca, lote en foto, categoría o rótulo)? */
function esCajaDesclasificada(objeto: ObjetoArbol): boolean {
  return esObjetoContenedor({
    es_contenedor: objeto.es_contenedor === true,
    esta_llena: objeto.esta_llena === true,
    categoria_nombre: objeto.categoria_nombre ?? null,
    nombre: objeto.nombre ?? null,
  });
}

/** Id comparable (el payload lo trae como UUID string). */
function claveDe(objeto: ObjetoArbol): string {
  return String(objeto.id ?? '');
}

/**
 * Objetos que cuelgan DENTRO del bulto por espacio lógico (`objeto_padre`) o
 * alojamiento físico (`contenedor`). Espejo de
 * `arbol_inventario_objetos_contenedor.nodo_objeto_contenedor`: los hijos que a
 * su vez son contenedores no se anidan (tienen su propia tarjeta).
 */
function contenidoDeCaja(id: string, objetos: ObjetoArbol[]): ObjetoArbol[] {
  const hijos: ObjetoArbol[] = [];
  const vistos = new Set<string>();
  for (const hijo of objetos) {
    const clave = claveDe(hijo);
    if (!clave || clave === id || vistos.has(clave)) continue;
    if (esCajaDesclasificada(hijo)) continue;
    const cuelga = String(hijo.objeto_padre ?? '') === id
      || String(hijo.contenedor ?? '') === id;
    if (!cuelga) continue;
    hijos.push({ ...hijo, tipo: 'objeto' });
    vistos.add(clave);
  }
  return hijos;
}

/**
 * Nodo de caja para un Objeto contenedor, con el MISMO contrato que publica el
 * backend (`tipo='contenedor'`, `tipo_contenedor='CAJA'`, `origen='objeto'`).
 */
function nodoObjetoCaja(objeto: ObjetoArbol, contenido: ObjetoArbol[]): NodoCaja {
  return {
    tipo: 'contenedor',
    origen: 'objeto',
    tipo_contenedor: 'CAJA',
    id: claveDe(objeto),
    nombre: String(objeto.nombre || 'Caja / Contenedor'),
    descripcion: String(objeto.descripcion || ''),
    ubicacion: objeto.ubicacion ?? null,
    ubicacion_nombre: objeto.ubicacion_nombre ?? null,
    es_inmueble: false,
    declarado_movible: true,
    material: null,
    largo: null,
    ancho: null,
    alto: null,
    foto: objeto.foto_principal ?? null,
    esta_llena: objeto.esta_llena === true,
    cantidad_objetos_lote: objeto.cantidad_objetos_lote ?? null,
    grid_filas: null,
    grid_columnas: null,
    grid_filas_config: null,
    parent_contenedor: null,
    parent_grid_row: objeto.parent_grid_row ?? null,
    parent_grid_col: objeto.parent_grid_col ?? null,
    subcontenedores_count: 0,
    objetos_count: contenido.length,
    contenido,
  };
}

/**
 * Mueve a la SECCIÓN 1 todo Objeto de `sueltos` (o `muebles_objetos`) que
 * declare ser caja/contenedor. Devuelve el payload intacto si no hay nada que
 * reclasificar (caso normal con el backend actualizado).
 */
export function reclasificarCajasPayload(payload: PayloadArbol): PayloadArbol {
  const sueltos = Array.isArray(payload?.sueltos) ? payload.sueltos : [];
  const mueblesObjetos = Array.isArray(payload?.muebles_objetos) ? payload.muebles_objetos : [];
  const candidatos = [...sueltos, ...mueblesObjetos].filter(esCajaDesclasificada);
  if (candidatos.length === 0) return payload;

  // Universo visible de objetos: permite reconstruir el contenido de la caja
  // recién movida (hijos por `objeto_padre` / `contenedor`).
  const universo: ObjetoArbol[] = [
    ...sueltos,
    ...mueblesObjetos,
    ...(Array.isArray(payload?.objetos_en_contenedor) ? payload.objetos_en_contenedor : []),
  ];

  const cajas = Array.isArray(payload?.cajas) ? [...payload.cajas] : [];
  const idsCajas = new Set(cajas.map((caja) => String(caja.id ?? '')));
  const idsReclasificados = new Set<string>();

  for (const objeto of candidatos) {
    const id = claveDe(objeto);
    if (!id) continue;
    // Aunque la caja ya venga listada en `cajas`, se saca de `sueltos`.
    idsReclasificados.add(id);
    if (idsCajas.has(id)) continue;
    idsCajas.add(id);
    cajas.push(nodoObjetoCaja(objeto, contenidoDeCaja(id, universo)));
  }

  const quedaSuelto = (objeto: ObjetoArbol): boolean => {
    if (idsReclasificados.has(claveDe(objeto))) return false;
    // Los hijos de una caja reclasificada viven DENTRO de su tarjeta.
    return !idsReclasificados.has(String(objeto.objeto_padre ?? ''));
  };

  return {
    ...payload,
    cajas,
    sueltos: sueltos.filter(quedaSuelto),
    muebles_objetos: mueblesObjetos.filter(quedaSuelto),
  };
}
