// =============================================================================
// FÍSICA DE PANTALLA DEL NIVEL (hosts, columnas y canastas)
// -----------------------------------------------------------------------------
// Aplica al DOM la decisión PURA de `panelesPortales.ts`:
//   · enciende/apaga los hosts de la cascada y los mueve a su columna,
//   · ESTRUCTURA DE DOS CUADRANTES EN TODA LA JERARQUÍA (ver modosVista.ts):
//       - MODO DISEÑO DE ESPACIOS → izquierdo = plano del nivel superior + tira
//         de minimapas; derecho = editor elástico del nivel.
//       - MODO INVENTARIO / ORGANIZACIÓN (nivel hoja sin sub-divisiones, ej.
//         «Estante 1») → izquierdo = LIENZO DE CONTENIDO del compartimento final
//         (sus cajas y objetos guardados, con Drag & Drop); derecho = canasta
//         «🧺 Elementos por ubicar», lista para arrastrar bultos al cuadrante
//         izquierdo. El lienzo de DISEÑO 2D se retira (no hay nada que modelar)
//         pero los DOS CUADRANTES se conservan: nunca queda una cuadrícula vacía
//         ni una columna huérfana,
//   · gobierna la canasta del cuadrante derecho y la del contenedor activo.
//
// Sin estado propio: todo se resuelve con el estado vigente de la cascada.
// =============================================================================

import { refrescarBandeja } from '../../bandejaSinUbicar';
import { nodoActual } from './estadoPortales';
import { el, moverPanel, slotDer, slotIzq } from './domPortales';
import { hostsDe, HOSTS, TODOS_LOS_HOSTS } from './panelesPortales';
import type { Paneles } from './panelesPortales';
// GUARD ANTI-ESPEJO DEL PLANO IZQUIERDO: la clase de layout que le da el ancho
// principal a la columna central cuando la izquierda muestra la TARJETA de la
// propiedad en lugar del plano 2D (nivel raíz de Planta Única).
import { planoEsInformativo, sincronizarLayoutPlano } from './guardaMapaIzquierda';

/** Aplica la física de pantalla completa del nivel recién resuelto. */
export function aplicarFisicaDePaneles(paneles: Paneles): void {
  // MODO INVENTARIO = el nodo activo es un nivel HOJA (Espacio Final declarado o
  // contenedor sin sub-divisiones): no hay nada que modelar en 2D.
  const enModoInventario = paneles.derecho === 'contenidoFinal';
  // La clase `portales-espacio-final` (styles/almacenamiento-espacio-final.css)
  // aporta el estilo del Panel de Contenido y mantiene la grilla de DOS
  // cuadrantes en escritorio (en celular el cuadrante derecho se oculta porque la
  // canasta viaja a la barra del pie).
  document.documentElement.classList.toggle('portales-espacio-final', enModoInventario);
  // DOS CUADRANTES SIEMPRE: la columna izquierda NUNCA se retira. En el modo
  // inventario aloja el lienzo de contenido del compartimento final; en el modo
  // diseño, el plano del nivel superior.
  el('panelIzquierdoCol')?.classList.remove('hidden');
  for (const id of TODOS_LOS_HOSTS) el(id)?.classList.add('hidden');
  const [idIzq, idDer] = hostsDe(paneles);
  if (enModoInventario) {
    // CUADRANTE IZQUIERDO = LIENZO ACTIVO DEL COMPARTIMENTO FINAL: tarjetas de
    // las cajas y objetos guardados + zona receptora de Drag & Drop. Se mueve el
    // host del Panel de Contenido (mismo nodo, mismos listeners) a la izquierda.
    moverPanel(el(idDer), slotIzq());
  } else {
    moverPanel(el(idIzq), slotIzq());
    moverPanel(el(idDer), slotDer());
  }
  // TIRA DE MINIMAPAS: se ancla a la cima del cuadrante IZQUIERDO, que es el que
  // siempre está visible (plano del padre o lienzo del compartimento final). El
  // breadcrumb de la jerarquía nunca se pierde.
  const tira = el('minimapasAnidados');
  const destinoTira = slotIzq();
  if (tira && destinoTira && tira.parentElement !== destinoTira) {
    destinoTira.insertBefore(tira, destinoTira.firstChild);
  }
  // GUARD ANTI-ESPEJO DEL PLANO IZQUIERDO (nivel raíz): si el plano de la
  // propiedad está mostrando la TARJETA informativa —porque dibujaría el MISMO
  // mapa 2D que la columna central— la grilla le cede el ancho principal a la
  // central. En cualquier nivel interno (`izquierdo !== 'planoPlanta'`) la
  // izquierda vuelve a dibujar el minimapa del padre en dos columnas simétricas.
  sincronizarLayoutPlano(
    paneles.izquierdo === 'planoPlanta' && planoEsInformativo(el(HOSTS.planoPlanta)),
  );
  aplicarCanastas(paneles);
}

/**
 * LEY 4 · LA CANASTA NUNCA SE APAGA EN EL NIVEL TERMINAL (Lote 29): en el
 * compartimento final la canasta es la FUENTE del arrastre hacia el lienzo de
 * contenido del cuadrante izquierdo. Se repinta de forma EXPLÍCITA (llamado
 * directo, sin el latido global que re-dispara el motor) y se INTEGRA al
 * CUADRANTE DERECHO para que haya UNA sola canasta en pantalla: el panel flotante
 * lateral se reubica acá, no se replica. La canasta de la caja abierta se apaga
 * en el nivel terminal (ya está la del cuadrante) y en las habitaciones.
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
