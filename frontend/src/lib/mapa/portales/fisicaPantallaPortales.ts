// =============================================================================
// FÍSICA DE PANTALLA DEL NIVEL (hosts, columnas y canastas)
// -----------------------------------------------------------------------------
// Aplica al DOM la decisión PURA de `panelesPortales.ts`:
//   · enciende/apaga los hosts de la cascada y los mueve a su columna,
//   · DOS MODOS DE PANTALLA (ver modosVista.ts):
//       - MODO DISEÑO DE ESPACIOS → dos cuadrantes: izquierdo = plano del nivel
//         superior + tira de minimapas; derecho = editor elástico del nivel.
//       - MODO INVENTARIO / ORGANIZACIÓN (nivel hoja: sin sub-divisiones) → el
//         cuadrante de DISEÑO 2D se RETIRA por completo (no queda una cuadrícula
//         vacía) y el Panel de Contenido ocupa TODO el ancho de la pantalla. La
//         tira de minimapas viaja a la cima del cuadrante derecho para no perder
//         el breadcrumb de la jerarquía,
//   · gobierna la canasta del cuadrante derecho y la del contenedor activo.
//
// Sin estado propio: todo se resuelve con el estado vigente de la cascada.
// =============================================================================

import { refrescarBandeja } from '../../bandejaSinUbicar';
import { nodoActual } from './estadoPortales';
import { el, moverPanel, slotDer, slotIzq } from './domPortales';
import { hostsDe, TODOS_LOS_HOSTS } from './panelesPortales';
import type { Paneles } from './panelesPortales';

/** Aplica la física de pantalla completa del nivel recién resuelto. */
export function aplicarFisicaDePaneles(paneles: Paneles): void {
  // MODO INVENTARIO = el nodo activo es un nivel HOJA (Espacio Final declarado o
  // contenedor sin sub-divisiones): no hay nada que modelar en 2D.
  const enModoInventario = paneles.derecho === 'contenidoFinal';
  // La clase `portales-espacio-final` (styles/almacenamiento-espacio-final.css)
  // aporta el estilo del Panel de Contenido Y el colapso de la grilla a UNA
  // columna cuando el cuadrante de diseño no existe.
  document.documentElement.classList.toggle('portales-espacio-final', enModoInventario);
  // CUADRANTE DE DISEÑO 2D: en el modo diseño se enciende siempre; en el modo
  // inventario se apaga por completo (el mapa vacío no se muestra).
  el('panelIzquierdoCol')?.classList.toggle('hidden', enModoInventario);
  for (const id of TODOS_LOS_HOSTS) el(id)?.classList.add('hidden');
  const [idIzq, idDer] = hostsDe(paneles);
  moverPanel(el(idIzq), slotIzq());
  moverPanel(el(idDer), slotDer());
  // TIRA DE MINIMAPAS: viaja a la cima del cuadrante visible en cualquier nivel.
  // Con el cuadrante de diseño retirado, su lugar es la cima del contenido.
  const tira = el('minimapasAnidados');
  const destinoTira = enModoInventario ? slotDer() : slotIzq();
  if (tira && destinoTira && tira.parentElement !== destinoTira) {
    destinoTira.insertBefore(tira, destinoTira.firstChild);
  }
  aplicarCanastas(paneles);
}

/**
 * LEY 4 · LA CANASTA NUNCA SE APAGA EN EL NIVEL TERMINAL (Lote 29): en el Espacio
 * Final la canasta es la FUENTE del arrastre hacia el Panel de Contenido. Se
 * repinta de forma EXPLÍCITA (llamado directo, sin el latido global que
 * re-dispara el motor) y se INTEGRA al cuadrante derecho (Lote 31) para que haya
 * UNA sola canasta en pantalla. La canasta de la caja abierta se apaga en el
 * nivel terminal (ya está la del cuadrante) y en las habitaciones.
 */
function aplicarCanastas(paneles: Paneles): void {
  document.body.classList.remove('portales-canasta-oculta');
  if (paneles.derecho === 'contenidoFinal') refrescarBandeja();
  document.documentElement.classList.toggle(
    'portales-canasta-cuadrante',
    paneles.derecho === 'contenidoFinal',
  );
  // El host de la canasta del cuadrante se mantiene SIEMPRE último: los hosts de
  // portales se reinsertan con `appendChild` en cada nivel (moverPanel).
  const hostCanastaCuadrante = el('canastaCuadranteDerecho');
  if (hostCanastaCuadrante) slotDer()?.appendChild(hostCanastaCuadrante);
  // CANASTA DEL CONTENEDOR ACTIVO: sólo para CONTENEDORES modelables (la ficha
  // de la caja abierta). Las habitaciones no tienen ficha de caja.
  const nodoDelNivel = nodoActual();
  const mostrarCanastaCaja = Boolean(
    nodoDelNivel && nodoDelNivel.tipo === 'contenedor' && paneles.derecho === 'listaContenedores',
  );
  const hostBandejaCaja = el('bandejaCajaHost');
  if (hostBandejaCaja) {
    hostBandejaCaja.classList.toggle('hidden', !mostrarCanastaCaja);
    // ORDEN DEL CUADRANTE: `moverPanel` reinserta el host activo con
    // `appendChild`, así que la canasta de la caja se re-ancla al FINAL para
    // quedar SIEMPRE debajo de su ficha y del editor (nunca arriba).
    if (mostrarCanastaCaja) slotDer()?.appendChild(hostBandejaCaja);
  }
}
