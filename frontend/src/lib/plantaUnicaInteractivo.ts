// =============================================================================
// PLANTA ÚNICA - ORQUESTADOR DE INTERACCIÓN Y PERSISTENCIA EN CALIENTE
// -----------------------------------------------------------------------------
// Une todas las capacidades del Modelador 2D del Modo Planta Única:
//   - Inyección elástica de espacios libres (botón /nueva-ubicacion.webp).
//   - Renombrado in-place con SINCRONIZACIÓN del bloque fusionado: un ÚNICO PUT
//     actualiza el nombre de TODAS las partes de la macro-estructura.
//   - Arrastre + resizing LIBRES (sin bloqueo ni reacomodo en caliente): la
//     física se posterga al «💾 Guardar» → ./plantaUnicaArrastre.
//   - Selección múltiple + motor de fusión ENCADENADA (espacio en "L").
// La geometría pura vive en compactacionPlanta.ts, la traducción DOM↔cajas en
// lienzoCajas.ts y la persistencia consolidada del grupo en plantaUnicaGrupo.ts.
// =============================================================================

import { getAuthHeaders, API_BASE_URL } from '../services/auth';
import { toast } from './mapaJerarquico';
import { conectarRenombradoEnVivo } from './lienzoInteractivo';
import { confirmarEliminacionEstructura } from './confirmacionEliminar';
import { conectarPerimetroElastico } from './perimetroElastico';
import { guardadoEditor } from './debounceGuardado';
import {
  adaptadorDe,
  avisarCambios,
  conectarArrastreLibre,
  conectarResizeLibre,
} from './plantaUnicaArrastre';
import type { OpcionesPlantaUnica } from './plantaUnicaArrastre';
// La TARJETA del lienzo como DESTINO del arrastre: soltar un objeto sobre una
// caja lo guarda adentro (contenedor_id) y sube su contador en el acto.
import { conectarDropTarjetasLienzo } from './dropTarjetasLienzo';
// La TARJETA del lienzo como ORIGEN del arrastre (modelo híbrido unificado): un
// contenedor se arrastra a otro espacio o a la bandeja de reubicación igual que
// un objeto, sin botón «Poner en tránsito».
import { conectarArrastreTarjetasLienzo } from './arrastreTarjetasLienzo';
// «⛓️‍💥 Desvincular del espacio»: acción de las tarjetas del lienzo (módulo aparte
// para sostener el límite de mantenibilidad de este orquestador).
import { conectarDesvinculacionEnLienzo } from './desvinculacionTarjetasLienzo';

export type { OpcionesPlantaUnica } from './plantaUnicaArrastre';

/** POST JSON con auth centralizada (JWT + X-Estok-Id). Devuelve true si fue 2xx. */
async function postJson(url: string, body: Record<string, unknown>): Promise<boolean> {
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { ...getAuthHeaders(), 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (res.status === 401) {
      window.location.href = '/login';
      return false;
    }
    return res.ok;
  } catch {
    return false;
  }
}

/** Conecta TODAS las capacidades de edición de cualquier lienzo elástico 2D. */
export function conectarLienzoElastico(opts: OpcionesPlantaUnica): void {
  conectarRenombrado(opts);
  conectarCreacion(opts);
  conectarDuplicacion(opts);
  conectarArrastreLibre(opts);
  conectarResizeLibre(opts);
  conectarSeleccionYFusion(opts);
  conectarEliminacionItems(opts);
  conectarDesvinculacionEnLienzo(opts);
  conectarPerimetro(opts);
  // DESTINO DEL ARRASTRE (omnipresente en TODOS los niveles): cada tarjeta acepta
  // el bulto que se suelta encima y lo guarda DENTRO de ella. El recurso lo dicta
  // el adaptador del lienzo ('/contenedores' en interiores y habitaciones,
  // '/ubicaciones' en el plano de planta).
  conectarDropTarjetasLienzo({ scope: opts.scope, recurso: adaptadorDe(opts).recurso });
  // ORIGEN DEL ARRASTRE (modelo híbrido unificado): en los lienzos de
  // CONTENEDORES cada tarjeta recibe su asa ⠿ y se puede soltar en otro espacio
  // o en la bandeja de reubicación, exactamente como un objeto.
  conectarArrastreTarjetasLienzo({ scope: opts.scope, recurso: adaptadorDe(opts).recurso });
}

// =============================================================================
// PERÍMETRO ELÁSTICO DEL PLANO (ancho/alto del contenedor completo)
// -----------------------------------------------------------------------------
// El recuadro texturizado que envuelve TODOS los ambientes se estira desde sus
// tiradores (borde derecho, borde inferior y esquina → ver mapaPlantaUnica.ts y
// styles/lienzo-perimetro.css) y persiste su medida general en la Ubicación que
// oficia de perímetro con UN ÚNICO PUT (ui_width/ui_height en px).
// Solo existe en los lienzos que exponen un dueño persistente: el «Departamento»
// de Planta Única y el contenedor padre del plano de habitaciones.
// =============================================================================
function conectarPerimetro(opts: OpcionesPlantaUnica): void {
  if (!opts.apartamentoId && !opts.asegurarApartamento) return;
  conectarPerimetroElastico({
    scope: opts.scope,
    id: opts.apartamentoId,
    asegurar: opts.asegurarApartamento,
    adaptador: adaptadorDe(opts),
    // Refresco diferido: el perímetro ya se aplicó localmente y el operador
    // puede estar por tomar otra pieza; el fetch completo espera la calma.
    alGuardar: () => avisarCambios(opts),
  });
}

/**
 * Alias de compatibilidad: Planta Única (Nivel 1) reutiliza el MISMO motor 2D
 * con el adaptador de Ubicación por defecto.
 */
export const conectarPlantaUnica = conectarLienzoElastico;

// =============================================================================
// CLIC PARA RENOMBRAR (in-place) + SINCRONIZACIÓN DE BLOQUES FUSIONADOS
// =============================================================================

function conectarRenombrado(opts: OpcionesPlantaUnica): void {
  conectarRenombradoEnVivo(opts.scope, async (id, nombre, el) => {
    const grupo = el.closest<HTMLElement>('.pu-grupo');
    // --- Espacio FUSIONADO: un único PUT renombra TODAS las partes. ---
    if (grupo) {
      const baseId = grupo.dataset.id ?? id;
      const grupoId = grupo.dataset.fusionGrupo ?? '';
      const ok = await adaptadorDe(opts).guardarGrupo(baseId, { nombre });
      if (!ok) {
        toast('❌ No se pudo renombrar el espacio fusionado.');
        return false;
      }
      // Sincronizar el estado en memoria de TODAS las partes del grupo.
      opts.rooms()
        .filter((r) => r.fusion_grupo && r.fusion_grupo === grupoId)
        .forEach((r) => {
          r.nombre = nombre;
        });
      // Sin toast de éxito: la confirmación viaja por la capa FLOTANTE de
      // lib/guardadoFlotante.ts (la abre lib/lienzoInteractivo.ts al guardar el
      // nombre). Un segundo mensaje dentro del panel desplazaría el lienzo.
      opts.notificarCambios();
      return true;
    }

    // --- Espacio suelto: PUT individual. ---
    const room = opts.rooms().find((r) => r.id === id);
    if (!room) return false;
    if (nombre === room.nombre) return true;
    const ok = await adaptadorDe(opts).guardarItem(id, { nombre });
    if (!ok) {
      toast('❌ No se pudo renombrar el espacio.');
      return false;
    }
    room.nombre = nombre;
    // Confirmación SILENCIOSA: la pinta la capa flotante del guardado.
    opts.notificarCambios();
    return true;
  });
}

// =============================================================================
// INYECCIÓN ELÁSTICA DE HABITACIONES LIBRES
// =============================================================================

function conectarCreacion(opts: OpcionesPlantaUnica): void {
  // ACCIÓN PRINCIPAL «➕ Crear …» → ALTA DIRECTA DE UN CLIC: el espacio se crea
  // y se dibuja en el plano 2D activo sin asistente, modal ni pantallas
  // intermedias. El nombre por defecto lo aporta el alta del nivel (`crearItem`)
  // y se puede renombrar in-place con un clic sobre la tarjeta.
  opts.scope
    .querySelectorAll<HTMLElement>('[data-nueva-ubicacion],[data-lienzo-crear]')
    .forEach((btn) => {
      // Anti-doble-binding: los visores pueden reconectar el mismo host sin
      // repintarlo; un botón debe disparar UN solo alta por clic.
      if (btn.dataset.gveHandler === '1') return;
      btn.dataset.gveHandler = '1';
      btn.addEventListener('click', () => void onNuevoEspacio(opts, btn));
    });

  // ACCIÓN SECUNDARIA «🗂️ Usar plantilla» → asistente opcional de 4 maquetas 2D.
  // Si el nivel NO registra `abrirGenerador` el botón se RETIRA del DOM: nunca
  // queda un control inerte en la cabecera del lienzo.
  opts.scope.querySelectorAll<HTMLElement>('[data-lienzo-plantilla]').forEach((btn) => {
    if (!opts.abrirGenerador) {
      btn.remove();
      return;
    }
    if (btn.dataset.gveHandler === '1') return;
    btn.dataset.gveHandler = '1';
    btn.addEventListener('click', (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      onUsarPlantilla(opts, btn);
    });
  });
}

/**
 * HANDLER «onNuevoEspacio» · ALTA DIRECTA DEL ESPACIO (1 clic).
 *
 * El botón principal de cada lienzo (`data-lienzo-crear`, `data-nueva-ubicacion`)
 * crea el rectángulo YA: `crearRectangulo` delega en el `crearItem` del nivel
 * (POST real) y el latido de cambios lo dibuja al instante en el plano activo.
 * NO abre el asistente de plantillas: ese camino vive en el botón secundario
 * «🗂️ Usar plantilla» (`onUsarPlantilla`), que es opcional.
 */
async function onNuevoEspacio(opts: OpcionesPlantaUnica, btn: HTMLElement): Promise<void> {
  if (btn.dataset.creando === '1') return;
  btn.dataset.creando = '1';
  btn.classList.add('pu-creando');
  try {
    await crearRectangulo(opts);
  } finally {
    delete btn.dataset.creando;
    btn.classList.remove('pu-creando');
  }
}

/**
 * HANDLER «onUsarPlantilla» · ACCESO SECUNDARIO AL ASISTENTE VISUAL 2D.
 *
 * Abre el Generador Visual Espacial del nivel (`abrirGenerador`) con las 4
 * plantillas + la opción «Crear en blanco». Es el camino alternativo: la acción
 * rápida del operador sigue siendo el botón principal de un clic.
 */
function onUsarPlantilla(opts: OpcionesPlantaUnica, btn: HTMLElement): void {
  if (btn.dataset.creando === '1') return;
  try {
    opts.abrirGenerador?.();
  } catch (error) {
    // Si el modal no puede montarse, el alta directa sigue disponible.
    console.error('No se pudo abrir el Generador Visual Espacial de plantillas.', error);
    toast('⚠️ El asistente de plantillas no está disponible. Usá «➕ Crear …».');
  }
}

/**
 * Crea un rectángulo nuevo en el lienzo. Si el consumidor inyecta `crearItem`
 * (visores de Nivel 2/3/4) se usa ese; si no, se cae al alta de Ubicación de
 * Planta Única (Nivel 1) con el contenedor «Departamento» como padre.
 */
async function crearRectangulo(opts: OpcionesPlantaUnica): Promise<void> {
  if (opts.crearItem) {
    const ok = await opts.crearItem();
    if (ok) {
      toast('✅ Espacio libre inyectado. Arrastralo para acomodarlo.');
      opts.notificarCambios();
    } else {
      toast('❌ No se pudo inyectar el espacio libre.');
    }
    return;
  }

  const apartamento =
    opts.apartamentoId?.() ??
    (opts.asegurarApartamento ? await opts.asegurarApartamento() : null);
  if (!apartamento) {
    toast('⚠️ No se pudo preparar el contenedor del departamento.');
    return;
  }
  const n = opts.rooms().length;
  const izquierda = 6 + (n % 5) * 12;
  const arriba = 8 + (n % 4) * 16;
  const ok = await postJson(`${API_BASE_URL}/ubicaciones/`, {
    nombre: `Espacio ${n + 1}`,
    parent_ubicacion: apartamento,
    piso: 'PLANTA_BAJA',
    ui_left: `${izquierda}%`,
    ui_top: `${arriba}%`,
    ui_width: '28%',
    ui_height: '24%',
  });
  if (!ok) {
    toast('❌ No se pudo inyectar la ubicación libre.');
    return;
  }
  toast('✅ Espacio libre inyectado. Arrastralo para acomodarlo.');
  opts.notificarCambios();
}

// =============================================================================
// DUPLICAR ESPACIO / SUB-DIVISIÓN (⧉)
// -----------------------------------------------------------------------------
// El botón vive DENTRO de la tarjeta arrastrable y navegable: se frenan
// `pointerdown` y `click` para no iniciar el arrastre ni disparar el portal del
// nivel. El consumidor inyecta `duplicarItem`, que crea la copia REAL en el
// backend (mismas dimensiones, tipo y configuración) desplazada al lado. Acá no
// se dibuja nada por mano: el motor re-renderiza con el latido de cambios.
// =============================================================================
function conectarDuplicacion(opts: OpcionesPlantaUnica): void {
  const duplicar = opts.duplicarItem;
  if (!duplicar) return;
  opts.scope.querySelectorAll<HTMLButtonElement>('[data-duplicar-item]').forEach((btn) => {
    btn.addEventListener('pointerdown', (ev) => ev.stopPropagation());
    btn.addEventListener('click', async (ev) => {
      ev.stopPropagation();
      if (btn.disabled) return;
      const id = btn.dataset.id ?? '';
      const card = btn.closest<HTMLElement>('.pu-celda');
      const item = opts.rooms().find((r) => r.id === id);
      if (!id || !card || !item) return;
      btn.disabled = true;
      try {
        await duplicar(item, card);
      } finally {
        btn.disabled = false;
      }
    });
  });
}

// =============================================================================
// SELECCIÓN MÚLTIPLE + MOTOR DE FUSIÓN (espacios en "L")
// =============================================================================

function conectarSeleccionYFusion(opts: OpcionesPlantaUnica): void {
  const seleccion = new Set<string>();
  const btnFusionar = opts.scope.querySelector<HTMLButtonElement>('[data-fusionar]');
  const contador = opts.scope.querySelector<HTMLElement>('[data-fusion-contador]');

  const refrescar = (): void => {
    if (contador) {
      contador.textContent = `${seleccion.size} seleccionado${seleccion.size === 1 ? '' : 's'}`;
    }
    if (btnFusionar) btnFusionar.disabled = seleccion.size < 2;
  };

  opts.scope.querySelectorAll<HTMLInputElement>('[data-fusion-check]').forEach((chk) => {
    chk.addEventListener('change', () => {
      const id = chk.dataset.id ?? '';
      if (!id) return;
      if (chk.checked) seleccion.add(id);
      else seleccion.delete(id);
      refrescar();
    });
  });
  refrescar();

  btnFusionar?.addEventListener('click', async () => {
    const ids = Array.from(seleccion);
    if (ids.length < 2) return;
    // FUSIÓN ENCADENADA: si algún seleccionado ya pertenece a un grupo, se toma
    // como BASE para REUTILIZAR su `fusion_grupo` y EXPANDIR la macro-estructura
    // existente en un mismo POST, sin importar el orden en que se tildaron.
    // El checkbox del bloque fusionado lleva el id de su BASE, de modo que un
    // cuarto espacio puede encadenarse al grupo ya consolidado.
    const rooms = opts.rooms();
    const grupoDe = (id: string): string | null =>
      rooms.find((r) => r.id === id)?.fusion_grupo ?? null;
    const base = ids.find((id) => grupoDe(id)) ?? ids[0];
    const grupoBase = grupoDe(base);
    // Ningún grupo ajeno se PARTE: si se tildó además otro bloque fusionado, se
    // envían TODAS sus partes (nunca un fragmento del macro-espacio).
    const resto = new Set(ids.filter((id) => id !== base && !(grupoBase && grupoDe(id) === grupoBase)));
    const gruposAjenos = new Set(
      ids.map(grupoDe).filter((g): g is string => Boolean(g) && g !== grupoBase),
    );
    rooms.forEach((r) => {
      if (r.fusion_grupo && gruposAjenos.has(r.fusion_grupo) && r.id !== base) resto.add(r.id);
    });
    if (resto.size === 0) return;
    btnFusionar.disabled = true;
    const ok = await adaptadorDe(opts).fusionar(base, Array.from(resto));
    if (!ok) {
      toast('❌ No se pudieron fusionar los espacios.');
      refrescar();
      return;
    }
    toast('🔗 Espacios fusionados en un único espacio en «L».');
    opts.notificarCambios();
  });

  // ===========================================================================
  // BORRADO ATÓMICO DEL MACRO-ESPACIO FUSIONADO (bloque indestructible)
  // Una vez unidos, los cuadrantes son UN SOLO espacio: no existen controles
  // individuales ni separación. El único 🗑️ vive en la esquina superior derecha
  // del bloque unificado y elimina físicamente todas sus partes en el backend.
  // ===========================================================================
  opts.scope.querySelectorAll<HTMLButtonElement>('[data-eliminar-grupo]').forEach((btn) => {
    // El botón vive DENTRO de la tarjeta arrastrable/navegable: se frena el
    // gesto de arrastre (pointerdown) y el clic para no disparar el portal.
    btn.addEventListener('pointerdown', (ev) => ev.stopPropagation());
    btn.addEventListener('click', async (ev) => {
      ev.stopPropagation();
      const id = btn.dataset.id ?? '';
      const card = btn.closest<HTMLElement>('.pu-grupo');
      if (!id || !card) return;
      const nombre = btn.dataset.nombre || 'espacio fusionado';
      // 1) Advertencia unificada de resguardo: frena el flujo ANTES del server.
      if (!confirmarEliminacionEstructura()) return;
      // 2) DELETE atómico del UUID del macro-espacio: el backend borra de
      //    PostgreSQL todas las sub-celdas del grupo y desancla recursivamente
      //    sus objetos hacia la bandeja inferior de disponibles.
      btn.disabled = true;
      const res = await adaptadorDe(opts).eliminar(id);
      if (!res.ok) {
        btn.disabled = false;
        toast(`❌ ${res.error || 'No se pudo eliminar el espacio fusionado.'}`);
        return;
      }
      // El recurso ya no existe: se descarta cualquier PUT pendiente de este id
      // para no disparar un guardado fantasma sobre una fila borrada.
      guardadoEditor.descartar(id);
      // 3) Remoción instantánea del bloque completo en pantalla (sin recargar).
      card.remove();
      toast(`🗑️ «${nombre}» eliminado. Su contenido quedó en la bandeja de «por ubicar».`);
      opts.notificarCambios();
    });
  });
}

// ===========================================================================
// BORRADO DE ESPACIOS INDIVIDUALES (habitaciones comunes, muebles y estantes)
// ---------------------------------------------------------------------------
// OMNIPRESENTE: TODA tarjeta del lienzo elástico (habitación suelta, mueble de
// una habitación o estante de un mueble) expone su «Eliminar» (🗑️) en modo
// edición. El DELETE recorre el subárbol completo en el backend y DESANCLA cada
// objeto hacia la bandeja inferior de «por ubicar» (el stock nunca se pierde).
// Las estructuras protegidas (es_inmueble) no reciben botón: el backend las
// rechaza con 403, por lo que el lienzo no ofrece una acción imposible.
// ===========================================================================
function conectarEliminacionItems(opts: OpcionesPlantaUnica): void {
  opts.scope.querySelectorAll<HTMLButtonElement>('[data-eliminar-item]').forEach((btn) => {
    // El botón vive DENTRO de la tarjeta arrastrable/navegable: se frena el
    // gesto de arrastre (pointerdown) y el clic para no disparar el portal.
    btn.addEventListener('pointerdown', (ev) => ev.stopPropagation());
    btn.addEventListener('click', async (ev) => {
      ev.stopPropagation();
      const id = btn.dataset.id ?? '';
      const card = btn.closest<HTMLElement>('.pu-celda');
      if (!id || !card) return;
      const nombre = btn.dataset.nombre || 'espacio';
      if (!confirmarEliminacionEstructura()) return;
      btn.disabled = true;
      const res = await adaptadorDe(opts).eliminar(id);
      if (!res.ok) {
        btn.disabled = false;
        toast(`❌ ${res.error || 'No se pudo eliminar el espacio.'}`);
        return;
      }
      // El recurso ya no existe: se descarta cualquier PUT pendiente de este id
      // para no disparar un guardado fantasma sobre una fila borrada.
      guardadoEditor.descartar(id);
      card.remove();
      toast(`🗑️ «${nombre}» eliminado. Su contenido quedó en la bandeja de «por ubicar».`);
      opts.notificarCambios();
    });
  });
}
