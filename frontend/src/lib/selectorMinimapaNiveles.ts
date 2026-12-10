// =============================================================================
// NAVEGACIÓN POR NIVELES DEL SELECTOR DE UBICACIÓN (PROFUNDIDAD LIBRE)
// -----------------------------------------------------------------------------
// Núcleo de TRANSICIONES del recorrido espacial de Objetos: entrar al interior
// de un contenedor, volver un nivel, seleccionar un ambiente o una pieza y
// limpiar la descendencia. NO tiene tope de profundidad: un «Ropero Empotrado ➔
// Espacio 4 ➔ Estante 1» se recorre entero, y lo mismo con N niveles.
//
// POR QUÉ UN MÓDULO APARTE: la capa de navegación
// (selectorMinimapaNuevoObjeto.ts) concentra fetch, inputs ocultos y eventos.
// Estas transiciones de estado viven acá para respetar el límite de modularidad
// del proyecto (400 líneas por archivo de UI).
//
// PATRÓN PUENTE (sin ciclos): igual que `seleccionarTransito`, recibe
// `escribirSeleccion` y `render` desde la capa que lo usa, así este módulo
// depende SÓLO del estado y nunca del render.
// =============================================================================

import {
  estado,
  contenedorPorId,
  ancestrosDeContenedor,
  ubicacionHeredadaDeContenedor,
  nivelDeProfundidad,
  habitacionActual,
  filaDeUbicacionDe,
} from './selectorMinimapaUbicacionEstado';

/** Puente hacia la capa de navegación (escritura de inputs + repintado). */
export interface PuenteNiveles {
  escribirSeleccion: () => void;
  render: () => void;
}

/**
 * Limpia la descendencia a partir del NIVEL `desde` (1..N), sin tope:
 * `desde` 1 olvida todo (vuelve al plano de ambientes), 2 conserva el ambiente y
 * descarta los contenedores abiertos, y N recorta la pila de contenedores
 * abiertos a los `N - 2` que siguen vigentes. La selección se descarta sólo si
 * dejó de ser visible en el nivel resultante.
 */
export function limpiarDescendencia(desde: number): void {
  if (desde <= 1) {
    estado.habitacionId = null;
    estado.contenedoresAbiertos = [];
    estado.contenedorId = null;
    // Salir de la habitación/mueble también abandona «En tránsito».
    estado.enTransito = false;
    return;
  }
  if (desde === 2) {
    estado.contenedoresAbiertos = [];
    estado.contenedorId = null;
    return;
  }
  estado.contenedoresAbiertos = estado.contenedoresAbiertos.slice(0, Math.max(0, desde - 2));
  const seleccionado = estado.contenedorId;
  if (seleccionado && !estado.contenedoresAbiertos.includes(seleccionado)) {
    const padreDelSeleccionado = contenedorPorId(seleccionado)?.parent_contenedor ?? null;
    if (
      !padreDelSeleccionado ||
      !estado.contenedoresAbiertos.includes(String(padreDelSeleccionado))
    ) {
      estado.contenedorId = null;
    }
  }
}

/** Pinta el nivel pedido (1..N) reescribiendo la selección vigente. */
export function irANivel(nivel: number, puente: PuenteNiveles): void {
  estado.nivel = Math.max(1, Math.floor(Number(nivel)) || 1);
  puente.escribirSeleccion();
  puente.render();
}


/**
 * SELECCIONA un contenedor a CUALQUIER profundidad y deja el plano en el nivel
 * donde se lo puede ver en naranja (el de sus hermanos).
 *
 * `abrirInterior` agrega además su interior al recorrido: es lo que dispara el
 * toque sobre un mueble/estante con divisiones (y el botón «▶ Abrir interior»),
 * sin perder la selección ya escrita en los inputs del formulario.
 */
export function seleccionarContenedor(
  id: string,
  abrirInterior: boolean,
  puente: PuenteNiveles,
): boolean {
  const contenedor = contenedorPorId(id);
  if (!contenedor) return false;

  // Elegir un contenedor físico SIEMPRE sale del estado «En tránsito».
  estado.enTransito = false;
  estado.contenedorId = String(contenedor.id);

  // El ambiente se hereda del primer ancestro que lo declare (sub-cajas sin
  // `ubicacion` propia incluida), así el payload nunca viaja huérfano.
  const ubicacion = ubicacionHeredadaDeContenedor(String(contenedor.id));
  if (ubicacion) {
    estado.habitacionId = String(ubicacion);
    const habitacion = habitacionActual();
    if (habitacion) estado.planta = String(filaDeUbicacionDe(habitacion));
  }

  // Cadena RAÍZ ➔ contenedor: sus ancestros son el recorrido ya abierto.
  const cadena = ancestrosDeContenedor(String(contenedor.id));
  const ancestros = cadena.slice(0, -1);
  if (abrirInterior) {
    estado.contenedoresAbiertos = [...cadena];
    estado.nivel = nivelDeProfundidad(cadena.length);
  } else {
    estado.contenedoresAbiertos = ancestros;
    estado.nivel = nivelDeProfundidad(ancestros.length);
  }
  puente.escribirSeleccion();
  puente.render();
  return true;
}

/**
 * Abre el INTERIOR del contenedor un nivel más (botón «▶ Abrir interior» y
 * toque sobre la silueta). Profundidad ilimitada: se puede repetir N veces.
 */
export function abrirInteriorContenedor(id: string, puente: PuenteNiveles): boolean {
  return seleccionarContenedor(id, true, puente);
}

/** «⬅ Volver»: sube UN nivel conservando el nodo del que se sale en naranja. */
export function volverNivel(puente: PuenteNiveles): void {
  if (estado.nivel <= 1) return;
  if (estado.nivel === 2) {
    // Desde los contenedores raíz se vuelve al plano de ambientes de la planta.
    limpiarDescendencia(1);
    irANivel(1, puente);
    return;
  }
  const cadena = [...estado.contenedoresAbiertos];
  const salido = cadena.pop() ?? null;
  estado.contenedoresAbiertos = cadena;
  // El contenedor del que se sale queda seleccionado y en naranja en el nivel
  // al que se vuelve (nunca un plano sin referencia).
  if (salido) estado.contenedorId = salido;
  irANivel(nivelDeProfundidad(cadena.length), puente);
}

/** Abre un AMBIENTE del plano y muestra sus contenedores raíz. */
export function seleccionarAmbiente(id: string, puente: PuenteNiveles): boolean {
  const habitacion = estado.ubicaciones.find((u) => String(u.id) === String(id));
  if (!habitacion) return false;
  // Elegir un ambiente físico SIEMPRE sale del estado «En tránsito».
  estado.enTransito = false;
  // La planta pasa a ser la FILA REAL de la habitación (la de su división padre
  // si está encastrada): la misma clave canónica que usa el plano central.
  estado.planta = String(filaDeUbicacionDe(habitacion));
  estado.habitacionId = String(habitacion.id);
  limpiarDescendencia(2);
  irANivel(2, puente);
  return true;
}
