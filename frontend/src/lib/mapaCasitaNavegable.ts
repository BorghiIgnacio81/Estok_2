// =============================================================================
// LIENZO NAVEGABLE «MAPA ESTOK» — ORQUESTADOR (Nivel Estok · casa ⇄ habitaciones)
// -----------------------------------------------------------------------------
// Reemplaza el mapa matricial con inputs numéricos por un lienzo puramente
// gráfico, táctil y EDITABLE IN-PLACE por niveles en cascada. Este archivo es
// sólo el ORQUESTADOR (estado + render + interacción + arranque); la física
// vive modularizada en ./mapaCasita/ (límite estricto < 400 líneas por archivo):
//   · estadoCasita.ts  → estado compartido (refs, divisiones, nivel activo…)
//   · dominioCasita.ts → derivaciones PURAS (plantas, habitaciones, nombres…)
//   · renderCasita.ts  → HTML de Nivel 1 (casa) y Nivel 2 (editor elástico)
//   · cargaCasita.ts   → fetch/POST/PATCH contra Ubicaciones (multi-tenant)
//
// NIVEL ESTOK INICIAL (Ignacio · fuelle asimétrico): la navegación NACE en el
// PLANO GENERAL — Panel Izquierdo = silueta perimetral de la casa con la planta
// seleccionada en NARANJA (ancla RÍGIDA: nunca desciende) y Panel Derecho =
// EDITOR ELÁSTICO de Habitaciones (botonera + «➕ Habitación» + disyuntor
// «Espacio Único» + arrastre/fusión). «⬅ Volver» suelta la planta y la derecha
// regresa al estado de espera.
//
// Modo Planta Única (1 sola planta REGISTRADA): perímetro continuo SIN techo.
// Modo Casa (2+ plantas registradas): silueta con techo + selector de plantas.
// =============================================================================

import { fetchEstokConfig } from './mapaJerarquico';
import { renderPlantaUnica } from './mapaPlantaUnica';
import { conectarPlantaUnica } from './plantaUnicaInteractivo';
import { adaptadorUbicaciones } from './lienzoElastico';
import type { ItemNuevoEspacial } from './lienzoElastico';
// GENERADOR VISUAL ESPACIAL 2D (Nivel 1 · Planta / Propiedad): el botón
// «➕ Habitación» abre el modal de 3 pasos con 4 distribuciones de casa/depto.
import { abrirGeneradorVisualEspacial } from '../components/GeneradorVisualEspacial';
import { itemNuevoDesdeElemento } from './generadorVisualEspacial/presetsEspaciales';
import { modoLienzoActual } from './modoLienzo';
// Fix de jitter visual: los refrescos asíncronos conservan la posición de scroll.
import { preservarScroll } from './scrollPreservado';
// Anti-salto: un refresco pesado NUNCA cae con una edición de espacio en curso
// (gesto, nombre a medio escribir o PUT diferido todavía en vuelo).
import { hayEdicionEspacioActiva } from './edicionEspacioActiva';
import { estado } from './mapaCasita/estadoCasita';
// GEOMETRÍA GUARDADA EN SILENCIO: mantiene el estado en memoria al día sin
// re-renderizar el lienzo (el autoguardado ya no emite `estok:espacios-cambiados`).
import { aplicarGeometriaEnObjeto, type DetalleGeometriaGuardada } from './geometriaGuardada';
// Host DOM EXCLUSIVO del Panel Derecho (fuente única de los ids de panel).
import { HOSTS } from './mapa/portales/panelesPortales';
import {
  apartamentoDePlantaUnica,
  esPlantaUnica,
  habitacionesDePlanta,
  idPlantaDeFila,
  idPlantaUnica,
  nombreDePlanta,
  roomsDePlantaUnica,
  totalPlantas,
} from './mapaCasita/dominioCasita';
// GUARD ANTI-ESPEJO DEL PLANO IZQUIERDO (nivel raíz de Planta Única): la
// izquierda NUNCA repite el mapa 2D que ya ocupa la columna central. Módulo de
// decisión pura + la tarjeta compacta de la propiedad.
import {
  mapasEnfrentadosDe,
  marcarPlanoInformativo,
  mostrarMapaIzquierda,
  pintarTarjetaPropiedad,
} from './mapa/portales/guardaMapaIzquierda';
import { renderCasaHtml, renderHabitacionesHtml } from './mapaCasita/renderCasita';
import {
  cargarDatos,
  crearApartamentoSiFalta,
  crearEnDepartamento,
  crearHabitacionEnPlanta,
  guardarEspacioUnicoDivision,
} from './mapaCasita/cargaCasita';

// =============================================================================
// RENDER
// =============================================================================

function render(): void {
  const { refs, estok, divisiones, habitaciones, filaActiva } = estado;
  if (!refs.mapa) return;

  // PANEL IZQUIERDO — ANCLA RÍGIDA: SIEMPRE el plano general del Estok.
  // BIFURCACIÓN DEL MODELADOR (por TOTAL DE PLANTAS REGISTRADAS, no por el dato
  // individual del Estok): 2+ plantas reales → Modo Casa (silueta con techo
  // puntiagudo + selector/minimapa de plantas SIEMPRE visible arriba); 0 o 1
  // planta → Planta Única (rectángulo perimetral continuo SIN techo).
  const plantaUnica = esPlantaUnica(estok, divisiones);
  const apartamento = apartamentoDePlantaUnica(divisiones);
  const idDepartamento = apartamento ? String(apartamento.id) : null;
  const idPlantaUnicaRegistrada = idPlantaUnica(divisiones);
  const roomsPropiedad = plantaUnica ? roomsDePlantaUnica(divisiones, habitaciones) : [];
  const nombrePropiedad = apartamento?.nombre || estok?.nombre || 'Departamento';

  // GUARD ANTI-ESPEJO DEL NIVEL RAÍZ (lib/mapa/portales/guardaMapaIzquierda.ts):
  //   mostrarMapaIzquierda = mapaIzquierdaId && mapaIzquierdaId !== mapaCentroId
  // En Planta ÚNICA la izquierda dibujaría EXACTAMENTE el mismo mapa 2D del
  // departamento que ya ocupa la columna central (no hay jerarquía superior que
  // anclar) → prohibido repetirlo: la izquierda monta sólo la TARJETA COMPACTA
  // de la propiedad y la central se queda con el ancho principal.
  if (
    !mostrarMapaIzquierda(
      mapasEnfrentadosDe({
        plantaUnica,
        idDepartamento,
        idPlantaFijada: idPlantaDeFila(divisiones, filaActiva),
        // En Planta Única la central dibuja UN solo mini-mapa: el del departamento.
        idPlantaUnica: plantaUnica ? idDepartamento : idPlantaUnicaRegistrada,
      }),
    )
  ) {
    pintarTarjetaPropiedad(refs.mapa, {
      nombre: nombrePropiedad,
      habitaciones: roomsPropiedad.length,
    });
    marcarPlanoInformativo(refs.mapa, true);
    if (refs.badge) refs.badge.textContent = `Planta Única · ${nombrePropiedad}`;
    // LA ÚNICA CUADRÍCULA 2D VIVE EN LA COLUMNA CENTRAL: con la planta fijada se
    // monta ahí el MISMO editor elástico (➕ alta, arrastre, estirado, fusión),
    // así el operador no pierde ninguna capacidad de modelado.
    if (filaActiva) montarEditorHabitacionesDerecha();
    return;
  }
  marcarPlanoInformativo(refs.mapa, false);

  if (plantaUnica) {
    refs.mapa.innerHTML = `<div class="casita-raiz">${renderPlantaUnica({
      apartamento,
      rooms: roomsPropiedad,
      etiquetaCrear: 'Habitación',
    })}</div>`;
    if (refs.badge) refs.badge.textContent = `Planta Única · ${estok?.nombre || 'Departamento'}`;
    return;
  }

  const total = totalPlantas(estok, divisiones);
  // El plano general NO cambia al elegir planta: sólo se resalta la planta activa
  // en NARANJA (`casita-piso-activo`). El editor de habitaciones viaja SIEMPRE al
  // Panel Derecho → el espejo de raíz es estructuralmente imposible.
  refs.mapa.innerHTML = `<div class="casita-raiz">${renderCasaHtml({
    total,
    divisiones,
    habitaciones,
    filaActiva,
  })}</div>`;
  if (refs.badge) {
    refs.badge.textContent = filaActiva
      ? `Nivel 2 · ${nombreDePlanta(divisiones, filaActiva)}`
      : `Nivel 1 · ${estok?.nombre || 'Casa de Estok'}`;
  }

  // PANEL DERECHO — EDITOR ELÁSTICO DE HABITACIONES de la planta activa.
  if (filaActiva) montarEditorHabitacionesDerecha();
}

/** Dispara el evento de planta seleccionada para filtrar la cascada en caliente. */
function notificarPlanta(): void {
  const { estok, divisiones, habitaciones, filaActiva } = estado;
  const div = divisiones.find((d) => d.parent_grid_row === filaActiva);
  window.dispatchEvent(
    new CustomEvent('estok:planta-seleccionada', {
      detail: {
        fila: filaActiva,
        nombre: filaActiva ? div?.nombre || nombreDePlanta(divisiones, filaActiva) : null,
        /** Total de plantas del inmueble (para la red de minimapas anidados). */
        total: totalPlantas(estok, divisiones),
        /**
         * Habitaciones REALES de la planta (geometría nativa ui_left/ui_top/
         * ui_width/ui_height): el minimapa anidado dibuja las proporciones
         * verdaderas de cada espacio, tanto en planta alta como en planta baja.
         */
        hermanas: habitacionesDePlanta(divisiones, habitaciones, filaActiva || 1),
      },
    }),
  );
}

/**
 * REPINTADO PÚBLICO DEL LIENZO DE LA PROPIEDAD: repinta la casa / el editor de
 * habitaciones y republica la planta activa. Lo usa «⚡ Usar plantilla» al fijar
 * la planta destino de la maqueta.
 */
export function refrescarLienzoCasita(): void {
  preservarScroll(() => {
    render();
    enlazar();
  });
  notificarPlanta();
}

// =============================================================================
// PANEL DERECHO · EDITOR ELÁSTICO DE HABITACIONES (fuelle asimétrico)
// =============================================================================

/**
 * GENERADOR VISUAL ESPACIAL · NIVEL 1 (Planta / Propiedad).
 * Comparte el mismo contrato con el Modo Casa y el Modo Planta Única: recibe el
 * alta real de habitaciones de la división activa y ofrece las 4 distribuciones
 * según la cantidad de dormitorios, baños, cocina y living elegida.
 * Se exporta para que «⚡ Usar plantilla» (cabecera de /almacenamiento) abra el
 * MISMO asistente sin depender de un botón interno del lienzo.
 */
export function abrirGeneradorPlanta(
  tituloContexto: string,
  crear: (nuevo?: ItemNuevoEspacial) => Promise<boolean>,
): void {
  abrirGeneradorVisualEspacial({
    nivel: 1,
    contexto: {
      titulo: tituloContexto,
      descripcion:
        'Elegí dormitorios, baños, cocina y living: el motor arma 4 distribuciones 2D listas para ajustar.',
    },
    crearElemento: (elemento) => crear(itemNuevoDesdeElemento(elemento)),
    crearEnBlanco: () => crear(),
    alInsertar: () => window.dispatchEvent(new CustomEvent('estok:espacios-cambiados')),
  });
}

/**
 * MONTA EL EDITOR DE HABITACIONES EN EL PANEL DERECHO (host `listaHabitacionesPanel`).
 *
 * Con una planta activa, la IZQUIERDA queda RÍGIDA en el plano general y acá vive
 * la interfaz completa de creación: «➕ Habitación», arrastre libre, resizing
 * elástico, fusión en «L», disyuntor «Espacio Único» y salto de planta desde el
 * minimapa. Reutiliza el MISMO motor 2D de las plantas (`conectarPlantaUnica`).
 * Idempotente: cada refresco re-inyecta el marcado y re-enlaza sus controles.
 */
export function montarEditorHabitacionesDerecha(filaForzada?: number | null): void {
  const host = document.getElementById(HOSTS.habitacionesEnEspera);
  // Si la cascada de portales ya conoce la planta activa, se sincroniza acá para
  // que el editor (y el flujo de fusión) use SIEMPRE la fila correcta.
  if (filaForzada && filaForzada !== estado.filaActiva) estado.filaActiva = filaForzada;
  const fila = estado.filaActiva;
  const div = fila ? estado.divisiones.find((d) => d.parent_grid_row === fila) ?? null : null;
  if (!host || !div || fila === null) return;

  host.innerHTML = renderHabitacionesHtml({
    fila,
    divisiones: estado.divisiones,
    habitaciones: estado.habitaciones,
  });

  // «⬅ Volver»: suelta la planta activa → la derecha vuelve al estado de espera.
  host.querySelectorAll<HTMLElement>('[data-casita-volver]').forEach((el) => {
    el.addEventListener('click', () => {
      estado.filaActiva = null;
      render();
      enlazar();
      notificarPlanta();
    });
  });

  // Disyuntor canónico «Espacio Final» de la planta activa (cabecera).
  host
    .querySelector<HTMLInputElement>('#casitaEspacioUnico')
    ?.addEventListener('change', async (e) => {
      const chk = e.currentTarget as HTMLInputElement;
      chk.disabled = true;
      const ok = await guardarEspacioUnicoDivision(div.id, chk.checked);
      chk.disabled = false;
      if (!ok) {
        chk.checked = !chk.checked;
        return;
      }
      div.espacio_unico = chk.checked;
      window.dispatchEvent(new CustomEvent('estok:espacios-cambiados'));
    });

  // Clic en una habitación (modo NAVEGACIÓN) → abre su interior en la cascada.
  // En MODO EDICIÓN el clic edita in-place (arrastrar/estirar) y NO navega.
  host
    .querySelectorAll<HTMLElement>('[data-lienzo-pu] .pu-celda, [data-lienzo-pu] .pu-grupo')
    .forEach((el) => {
      el.addEventListener('click', () => {
        if (modoLienzoActual() !== 'navegacion') return;
        const id = el.dataset.id;
        if (!id) return;
        const room = estado.habitaciones.find((h) => h.id === id);
        if (!room) return;
        window.dispatchEvent(
          new CustomEvent('estok:habitacion-seleccionada', {
            detail: {
              room,
              hermanas: habitacionesDePlanta(
                estado.divisiones,
                estado.habitaciones,
                estado.filaActiva || 1,
              ),
            },
          }),
        );
      });
    });

  // MOTOR 2D ELÁSTICO UNIFICADO: renombrar al clic, arrastre/reacomodo, estirado
  // por esquina y fusión en «L» sobre el adaptador real de Ubicaciones.
  const crearEnPlanta = (nuevo?: ItemNuevoEspacial) => crearHabitacionEnPlanta(div, nuevo);
  conectarPlantaUnica({
    scope: host,
    rooms: () =>
      habitacionesDePlanta(estado.divisiones, estado.habitaciones, estado.filaActiva || 1),
    adaptador: adaptadorUbicaciones(),
    apartamentoId: () => div.id,
    crearItem: crearEnPlanta,
    // Plantillas 2D del Nivel 1 — ACCIÓN SECUNDARIA «🗂️ Usar plantilla»: 4
    // distribuciones de casa/depto según cuartos. El botón principal «➕ Habitación»
    // crea la habitación de inmediato (`crearEnPlanta`), sin abrir el asistente.
    abrirGenerador: () => abrirGeneradorPlanta(`Distribución de «${div.nombre}»`, crearEnPlanta),
    notificarCambios: () => window.dispatchEvent(new CustomEvent('estok:espacios-cambiados')),
  });
}

// =============================================================================
// INTERACCIÓN (registro de estado activo + conmutación reactiva)
// =============================================================================

function enlazar(): void {
  const { refs } = estado;
  if (!refs.mapa) return;

  // Rama Planta Única: inyección libre, arrastre/resizing elástico y fusión en "L".
  // Se evalúa con las MISMAS plantas registradas que el render: si el Estok sumó
  // una segunda planta, el enlace cae en la rama de Modo Casa (selector de plantas).
  if (esPlantaUnica(estado.estok, estado.divisiones)) {
    // Alta real en el departamento único (garantiza la división raíz). La
    // función vive en cargaCasita.ts: la comparte «⚡ Usar plantilla».
    conectarPlantaUnica({
      scope: refs.mapa,
      rooms: () => roomsDePlantaUnica(estado.divisiones, estado.habitaciones),
      apartamentoId: () => apartamentoDePlantaUnica(estado.divisiones)?.id ?? null,
      asegurarApartamento: crearApartamentoSiFalta,
      crearItem: crearEnDepartamento,
      // Plantillas 2D del Nivel 1 (Modo Planta Única) — ACCIÓN SECUNDARIA
      // «🗂️ Usar plantilla»: 4 distribuciones. El botón principal crea directo.
      abrirGenerador: () =>
        abrirGeneradorPlanta('Distribución del departamento', crearEnDepartamento),
      notificarCambios: () => window.dispatchEvent(new CustomEvent('estok:espacios-cambiados')),
    });
    return;
  }

  // Nivel 1: clic en una planta → sólo registra el estado activo y publica el
  // evento. ASIMETRÍA RÍGIDA (fuelle): la columna izquierda NO desciende —queda
  // clavada en el PLANO GENERAL con la planta elegida en NARANJA
  // (`casita-piso-activo`)—; la cascada de portales despliega las habitaciones en
  // la DERECHA (`listaHabitacionesPanel`). Así se rompe el espejo de raíz.
  refs.mapa.querySelectorAll<HTMLElement>('[data-casita-piso]').forEach((el) => {
    el.addEventListener('click', () => {
      const fila = Number(el.dataset.casitaPiso);
      if (!fila) return;
      estado.filaActiva = fila;
      render();
      enlazar();
      notificarPlanta();
    });
  });

  // Modo Casa: la IZQUIERDA sólo SELECCIONA plantas (ancla rígida en el plano
  // general, planta elegida en NARANJA). El editor de habitaciones vive en la
  // DERECHA y lo monta `montarEditorHabitacionesDerecha` desde `render()`.
}

// =============================================================================
// ENTRADA
// =============================================================================

export function initMapaCasita(opts: {
  mapa?: HTMLElement | null;
  badge?: HTMLElement | null;
}): void {
  estado.refs = { mapa: opts.mapa ?? null, badge: opts.badge ?? null };
  estado.primeraCarga = true;
  if (!estado.refs.mapa) return;

  // GEOMETRÍA GUARDADA EN SILENCIO: el autoguardado no repinta el canvas; sólo
  // se actualizan las referencias en memoria para el próximo render/navegación.
  window.addEventListener('estok:geometria-guardada', (ev) => {
    const detalle = (ev as CustomEvent<DetalleGeometriaGuardada>).detail;
    if (detalle?.recurso !== 'ubicaciones' || !detalle.items?.length) return;
    const porId = new Map<string, Record<string, unknown>>();
    estado.divisiones.forEach((u) =>
      porId.set(String(u.id), u as unknown as Record<string, unknown>),
    );
    estado.habitaciones.forEach((u) =>
      porId.set(String(u.id), u as unknown as Record<string, unknown>),
    );
    for (const { id, valores } of detalle.items) {
      aplicarGeometriaEnObjeto(porId.get(String(id)), valores);
    }
  });

  // SELECCIÓN DE PLANTA DESDE EL PANEL DERECHO (estado de espera): la tarjeta de
  // planta fija la planta activa (NARANJA en el plano general de la izquierda) y
  // notifica a la cascada de portales, que despliega las habitaciones a la DERECHA.
  window.addEventListener('estok:planta-elegida', (e) => {
    const fila = Number((e as CustomEvent<{ fila?: number }>).detail?.fila) || 0;
    // `fila: 0` = SOLTAR la planta activa: «⬅ Volver» desde una planta regresa a
    // la vista GENERAL de Plantas del Estok (mini-mapas independientes).
    estado.filaActiva = fila || null;
    // La izquierda queda RÍGIDA en el plano general: el despliegue de las
    // habitaciones ocurre SIEMPRE en el panel derecho (fuelle asimétrico).
    preservarScroll(() => {
      render();
      enlazar();
    });
    notificarPlanta();
  });

  // Estado inicial de arranque: la casa se pinta de forma SÍNCRONA (el lienzo
  // nunca queda vacío) en la vista general del Estok (Nivel 1). Los datos
  // reales completan la silueta de las DOS plantas y la derecha arma los
  // minimapas independientes, SIN descenso automático (ver cargarYRefrescar).
  estado.filaActiva = null;
  pintarCasaInicial();

  // Carga asíncrona de las macro-divisiones del Estok activo. Si el fetch falla
  // de forma transitoria (p. ej. sesión restaurándose), se reintenta SIN que el
  // lienzo quede vacío: la casa ya quedó pintada por defecto.
  void cargarConReintentos();

  // Refresco en vivo ante mutaciones externas (edición in-place del lienzo,
  // movimientos/eliminaciones): se recarga SIN re-enlazar controles fijos.
  // ANTI-SALTO: si el latido llega con un arrastre/estirado en curso (o con un
  // nombre a medio escribir o un PUT diferido pendiente) se reprograma 250 ms
  // hasta que el operador suelte; reemplazar el DOM del lienzo debajo del puntero
  // es justamente el salto visual que se quiere eliminar.
  window.addEventListener('estok:espacios-cambiados', () => {
    if (hayEdicionEspacioActiva()) {
      window.clearTimeout(temporizadorRefrescoCasita);
      temporizadorRefrescoCasita = window.setTimeout(() => void cargarYRefrescar(), 250);
      return;
    }
    void cargarYRefrescar();
  });
}

/** Temporizador único del refresco diferido por gesto activo (Mapa Estok). */
let temporizadorRefrescoCasita = 0;

/** Pinta el Nivel 1 (casa) de forma síncrona e inmediata con los datos actuales. */
function pintarCasaInicial(): void {
  render();
  enlazar();
}

/** Carga config del Estok + divisiones/habitaciones y re-renderiza. */
async function cargarYRefrescar(): Promise<boolean> {
  const conf = await fetchEstokConfig();
  if (!conf) return false;
  estado.estok = conf;
  await cargarDatos();
  if (estado.primeraCarga) {
    // ESTADO DE ESPERA INICIAL (Nivel Estok puro): SIN descenso automático.
    // La navegación NACE en la vista general del Estok:
    //   · Panel Izquierdo → silueta general de las DOS plantas (Nivel 1).
    //   · Panel Derecho   → minimapas INDEPENDIENTES de cada planta.
    // La planta sólo se fija (y la derecha desciende) cuando el operador la
    // elige, ya sea desde la silueta izquierda o desde su tarjeta derecha.
    estado.primeraCarga = false;
    estado.filaActiva = null;
  }
  // El re-render del lienzo NO debe mover el scroll del navegador (fix de jitter
  // visual): `refrescarLienzoCasita` reafirma la posición vigente tras inyectar
  // el marcado nuevo.
  refrescarLienzoCasita();
  return true;
}

/** Reintentos acotados ante fallos transitorios de la inicialización. */
async function cargarConReintentos(intentosMax = 6, esperaMs = 700): Promise<void> {
  for (let intento = 1; intento <= intentosMax; intento++) {
    if (await cargarYRefrescar()) return;
    await new Promise((resolve) => setTimeout(resolve, esperaMs));
  }
  if (estado.refs.badge) estado.refs.badge.textContent = 'Nivel 1 · Sin datos';
}
