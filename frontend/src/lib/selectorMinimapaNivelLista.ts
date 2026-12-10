// =============================================================================
// LISTA TÁCTIL DEL NIVEL VISIBLE (Seleccionar ⇄ ▶ Abrir interior)
// -----------------------------------------------------------------------------
// ACCIÓN CLARA EN MÓVIL. El plano a escala es excelente para ORIENTARSE, pero en
// un teléfono una silueta puede quedar de pocos píxeles y el toque se vuelve
// impreciso: al llegar a un contenedor con sub-divisiones internas (ej. «Espacio
// 4» con su «Estante 1») el operador quedaba bloqueado sin forma de entrar.
//
// Esta lista resuelve ese caso con DOS acciones explícitas por fila:
//   · «Seleccionar» → el contenedor pasa a ser el destino del objeto (escribe
//     los inputs ocultos `ubicacion`/`contenedor`),
//   · «▶ Abrir interior» → baja UN nivel dentro de él (profundidad libre).
//
// Fuente ÚNICA de datos: las derivaciones del módulo de estado
// (selectorMinimapaUbicacionEstado.ts). 100% render puro: los clics los resuelve
// la delegación de selectorMinimapaNuevoObjeto.ts con `data-accion` + `data-id`.
// =============================================================================

import { escapeHtml } from './mapaJerarquico';
import {
  estado,
  contenedoresDeNivel,
  contenedorAbierto,
  hijosDeContenedor,
  tieneInterior,
} from './selectorMinimapaUbicacionEstado';
import type { ContenedorMinimapa } from './selectorMinimapaUbicacionEstado';

/** ¿La fila corresponde al contenedor ya elegido como destino del objeto? */
function esElegido(contenedor: ContenedorMinimapa): boolean {
  return estado.contenedorId != null && String(estado.contenedorId) === String(contenedor.id);
}

/**
 * Detalle de la fila: cuántos objetos viven dentro y cuántas sub-divisiones
 * tiene. Sirve para que el operador sepa de antemano si hay más niveles.
 */
function detalleDe(contenedor: ContenedorMinimapa): string {
  const objetos = Math.max(0, Number(contenedor.objetos_count) || 0);
  const hijos = hijosDeContenedor(String(contenedor.id)).length;
  const partes = [
    objetos > 0 ? `📦 ${objetos} objeto(s)` : '📦 vacío',
    hijos > 0 ? `🗂️ ${hijos} dentro` : '',
  ].filter(Boolean);
  return partes.join(' · ');
}

/** Nombre del contendor abierto (contexto del nivel), o el ambiente activo. */
function tituloLista(): string {
  const abierto = contenedorAbierto();
  if (abierto) return `Dentro de «${abierto.nombre || 'este espacio'}»`;
  return 'Muebles y cajas del ambiente';
}

/**
 * HTML de la lista del nivel. Devuelve '' en el plano de ambientes (nivel 1) y
 * cuando el nivel no tiene sub-divisiones: ahí manda el plano, nunca una lista
 * vacía que ocupe lugar en la pantalla chica.
 */
export function contenedoresNivelHtml(): string {
  if (estado.nivel <= 1) return '';
  const items = contenedoresDeNivel();
  if (!items.length) return '';

  const filas = items
    .map((contenedor) => {
      const id = escapeHtml(String(contenedor.id));
      const nombre = escapeHtml(contenedor.nombre || 'Sin nombre');
      const elegido = esElegido(contenedor);
      const abre = tieneInterior(String(contenedor.id));
      const accionAbrir = abre
        ? `<button type="button" class="selector-nivel-btn selector-nivel-btn-abrir"
        data-accion="abrir-contenedor" data-id="${id}"
        title="Entrar al interior de «${nombre}» para seguir bajando niveles">▶ Abrir interior</button>`
        : '';
      return `<li class="selector-nivel-fila${elegido ? ' selector-nivel-fila-elegida' : ''}">
      <button type="button" class="selector-nivel-btn selector-nivel-btn-elegir"
        data-accion="seleccionar-contenedor" data-id="${id}"
        aria-pressed="${elegido ? 'true' : 'false'}"
        title="Guardar el objeto acá: «${nombre}»">
        <span class="selector-nivel-nombre">${elegido ? '✓ ' : ''}${nombre}</span>
        <span class="selector-nivel-detalle">${escapeHtml(detalleDe(contenedor))}</span>
      </button>
      ${accionAbrir}
    </li>`;
    })
    .join('');

  return `<section class="selector-nivel-lista" aria-label="Contenedores de este nivel">
    <p class="selector-nivel-tit">${escapeHtml(tituloLista())} · nivel ${estado.nivel}</p>
    <ul class="selector-nivel-filas">${filas}</ul>
  </section>`;
}
