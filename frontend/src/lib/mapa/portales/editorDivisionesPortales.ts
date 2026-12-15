// =============================================================================
// EDITOR ELÁSTICO DE DIVISIONES INTERNAS (Panel Derecho, Ley 2 — Nivel N+1…∞)
// -----------------------------------------------------------------------------
// Cuando el nodo activo es una HABITACIÓN viva —o CUALQUIER CONTENEDOR con
// sub-divisiones propias (regla recursiva infinita)— la derecha deja de ser un
// plano mudo: monta el MISMO editor elástico del asistente (renderLienzoElastico
// + conectarLienzoElastico) para modelar su interior con:
//   · «➕ Crear Espacio» → POST /api/contenedores/ (división estructural, sin
//     espejo de stock) → aparece al instante y se arrastra/estira/fusiona.
//   · El disyuntor canónico «Espacio Final» (lib/espacioFinal.ts) que declara al
//     nivel como TERMINAL (sin lienzo 2D) y re-transiciona la cascada (Ley 4).
//   · El PERÍMETRO ÁMBAR redimensionable (lib/perimetroElastico.ts) inyectado con
//     `inyectarPerimetroElastico(..., nodo)` y conectado con
//     `conectarPerimetroElastico(...)`: estirar el marco ensancha los límites
//     físicos de las sub-divisiones en CUALQUIER nivel de la cascada.
// Persistencia 100% delegada a los adaptadores (auth centralizada).
// =============================================================================

import { getAuthHeaders, API_BASE_URL } from '../../../services/auth';
import { escapeHtml, toast } from '../../mapaJerarquico';
import { iconoDeEspacio } from '../../iconosFisicos';
// SEPARACIÓN ESTRICTA PLANO ⇄ CAJAS: el lienzo de la HABITACIÓN dibuja sólo
// arquitectura (divisiones y muebles). Las cajas son CONTENIDO del inventario.
import { esCajaDeContenidoEnPlano } from '../../taxonomiaContenedor';
import { adaptadorContenedores, adaptadorUbicaciones } from '../../lienzoElastico';
import type { AdaptadorEspacios, ItemElastico, ItemNuevoEspacial } from '../../lienzoElastico';
// GENERADOR VISUAL ESPACIAL 2D (Nivel 2 · Habitación / Nivel 3 · Mueble /
// Nivel 4 · Estante): adaptador propio de la cascada de portales.
import { abrirGeneradorDivisiones } from './generadorDivisionesPortales';
import { renderLienzoElastico } from '../../mapaPlantaUnica';
import { conectarLienzoElastico } from '../../plantaUnicaInteractivo';
import { checkboxEspacioFinalHtml, GUIA_ESPACIO_FINAL } from '../../espacioFinal';
// 🎒 Disyuntor de movilidad (Lote 26): SIEMPRE debajo del control «Espacio Final».
import { lineaMuebleMovilHtml } from '../../muebleMovil';
// Propiedades del Objeto declarado (Dueño/Categoría/Estado/Valor estimado).
import { conectarPropiedadesObjetoEspacio } from '../../objetoEspacio';
import {
  conectarPerimetroElastico,
  guardarMedidaCon,
  inyectarPerimetroElastico,
} from '../../perimetroElastico';
import { forzarModelador, reemplazarNodoActual } from './estadoPortales';
import type { NodoPortal } from './estadoPortales';
import { reaccionarEspacioFinal } from './barraComandosPortales';
import { cargarContenedores } from './datosNodosPortales';
// Disyuntores del espacio: persistencia compartida (PUT parcial multi-tenant).
import { guardarDeclaradoMovible, guardarEspacioUnico } from './disyuntoresPersistencia';
import type { InteriorNodo } from './datosNodosPortales';
// «Duplicar» (⧉) del espacio/sub-división: copia exacta contigua en el backend.
import { duplicarDivisionEnNodo } from './duplicarDivisionPortales';
// LATIDO ÚNICO DEL INVENTARIO: evento local + marca cross-tab (localStorage).
import { notificarObjetosCambiados } from '../../latidoInventario';
// «⛓️‍💥 Desvincular del espacio»: corrige asignaciones accidentales sin borrar
// el contenido de la pieza (PUT parcial `parent_contenedor = null`).
import {
  conectarDesvinculacionTarjetas,
  desvincularSubespacioDePadre,
  puedeDesvincularse,
} from './desvincularSubespacio';
// «📦 Objetos guardados»: LISTADO COMPLETO del nodo (objetos sueltos + los de
// cada división interna, con columna «División») + filtro por división.
import {
  contenidoInternoHtml,
  initContenidoInterno,
  selectorPiezasHtml,
} from './contenidoInternoNodo';
// Barra DESTACADA del contenedor activo: «🔎 Abrir ficha completa» del
// inventario interno + la zona de suelta que recibe los objetos arrastrados
// desde la bandeja del mismo panel.
import {
  barraAccionesCajaHtml,
  conectarAccionesCaja,
  zonaDropCajaHtml,
} from './accionesCajaPortales';
// PÍLDORA DEL MODO VISTA (🎨 Diseño de Espacios): fuente ÚNICA del rótulo y del
// markup, compartida con el Panel de Contenido del modo inventario.
import { pillModoHtml } from './modosVista';

/** Ayuda contextual del editor del cuarto (micro-texto en español). */
const TIP_DIVISIONES =
  '🧱 <strong>Divisiones del cuarto</strong> · inyectá cada zona con «➕ Crear Espacio», arrastrala para acomodarla, estirá de su esquina y seleccioná 2+ para fusionarlas. Tocá una silueta para bajar a su interior jerárquico.';

/**
 * Estado del ACORDEÓN «🧱 Divisiones de «X»» entre repintados del nivel.
 *
 * El panel derecho se redibuja por `innerHTML` en cada refresco (geometría,
 * «Espacio Único», movilidad, latido `estok:espacios-cambiados`), así que un
 * `<details>` sin memoria se cerraría solo después de cada guardado. Esta bandera
 * de sesión conserva lo que el operador dejó abierto.
 */
let acordeonDivisionesAbierto = false;

/**
 * Traduce la geometría real de los hijos a los rectángulos elásticos del editor.
 *
 * `soloArquitectura` lo activa el nivel HABITACIÓN: el mapa 2D del cuarto dibuja
 * divisiones físicas y muebles. Las CAJAS DE CONTENIDO (rótulo «Caja…» o CAJA
 * sin geometría propia) quedan fuera del lienzo; siguen visibles y accionables
 * como TARJETAS interactivas en el selector del mismo panel derecho
 * (`selectorPiezasHtml`). EXCEPCIÓN: una CAJA MODELADA con `ui_*` propias es un
 * espacio arquitectónico y se dibuja (ver `esCajaDeContenidoEnPlano`). En los
 * niveles internos de un mueble la regla NO cambia: sus cajas son contenido.
 */
function itemsEditor(interior: InteriorNodo, soloArquitectura = false): ItemElastico[] {
  // Contadores y división interna por pieza: alimentan el badge «📦 N» de cada
  // tarjeta y el aviso exacto al soltar un objeto encima (Drop Target).
  const piezaPorId = new Map(interior.piezas.map((p) => [String(p.id), p]));
  return interior.geometriaHijos
    .filter((g) => {
      if (!soloArquitectura) return true;
      const pieza = piezaPorId.get(String(g.id));
      if (!pieza) return true;
      // La geometría REAL del hijo viaja con el ítem: una CAJA modelada en el
      // cuarto (ui_* propias) es arquitectura y debe dibujarse.
      return !esCajaDeContenidoEnPlano({
        tipo: pieza.tipoFisico,
        es_inmueble: pieza.esInmueble,
        nombre: pieza.nombre,
        ui_left: g.ui_left,
        ui_top: g.ui_top,
        ui_height: g.ui_height,
      });
    })
    .map((g) => {
      const pieza = piezaPorId.get(String(g.id));
      return {
        id: String(g.id),
        nombre: String(g.nombre ?? 'Espacio'),
        icono: iconoDeEspacio(g.nombre),
        ui_left: g.ui_left ?? null,
        ui_top: g.ui_top ?? null,
        ui_width: g.ui_width ?? null,
        ui_height: g.ui_height ?? null,
        fusion_grupo: g.fusion_grupo ?? null,
        // «📦 N» en la tarjeta + «En Tránsito Interno» cuando tiene sub-divisiones.
        objetos_count: pieza?.objetosCount ?? 0,
        contenedores_count: pieza?.subcontenedoresCount ?? 0,
        conDivisiones: Boolean(pieza?.conDivisiones),
        // TIPO FÍSICO REAL: define el `tipo_entidad` del arrastre (CAJA → 'caja').
        tipo_contenedor: pieza?.tipoFisico ?? null,
        protegido: pieza?.esInmueble === true,
        // Arquitectura anclada (CONJUNTO / MUEBLE_INMUEBLE) no se desvincula.
        desvinculable: puedeDesvincularse({
          tipo_contenedor: pieza?.tipoFisico ?? null,
          protegido: pieza?.esInmueble === true,
        }),
      };
    });
}

/**
 * CUERPO del bloque de divisiones: los DOS disyuntores del espacio activo,
 * apilados en este orden EXACTO (Lote 26): «Espacio Final» arriba y «🎒 Declarar
 * como Mueble Móvil / Objeto» justo debajo, para que el operador configure la
 * pieza en caliente MIENTRAS modela los ambientes de la habitación.
 *
 * Vive DENTRO del acordeón y nunca en el `<summary>`: el encabezado plegable sólo
 * admite contenido de tipo phrasing y el tilde debe quedar fuera para que tocar
 * el control no abra/cierre la sección.
 */
function cuerpoDivisionesHtml(nodo: NodoPortal): string {
  return `<div class="portal-grilla-cab">
      ${checkboxEspacioFinalHtml({ id: 'portalEspacioFinalEditor', marcado: nodo.espacioUnico, valor: nodo.id })}
    </div>
    ${lineaMuebleMovilHtml(nodo, 'portalMuebleMovilEditor')}
    <p class="portal-monolitico-guia">${GUIA_ESPACIO_FINAL}</p>`;
}

/**
 * ACORDEÓN «🧱 Divisiones de «X»» · componente COLAPSABLE que se monta JUSTO
 * DEBAJO del mapa principal del nivel (el lienzo elástico). Arranca CERRADO: el
 * mapa manda en pantalla y la configuración del nivel (Espacio Único, movilidad
 * y guía) se despliega sólo cuando el operador la necesita. La persistencia
 * sigue siendo la misma: los listeners se enganchan por `data-*` dentro del host,
 * así que el orden y el plegado no alteran ningún contrato.
 */
function acordeonDivisionesHtml(nodo: NodoPortal): string {
  return `<details class="portal-divisiones-acordeon" data-portal-divisiones>
    <summary class="portal-divisiones-cab" title="Abrir la configuración de este nivel: Espacio Único, movilidad y guía de subdivisiones">
      <span class="portal-grilla-titulo">🧱 Divisiones de «${escapeHtml(nodo.nombre)}»</span>
      <span class="portal-divisiones-chevron" aria-hidden="true">▾</span>
    </summary>
    <div class="portal-divisiones-cuerpo">${cuerpoDivisionesHtml(nodo)}</div>
  </details>`;
}

/**
 * Adaptador REAL del recurso que oficia de DUEÑO del marco ámbar del nodo: una
 * HABITACIÓN persiste su medida en la Ubicación; un CONTENEDOR en sí mismo. Con
 * esto el perímetro es reutilizable de forma idéntica en TODOS los niveles.
 */
function adaptadorDelNodo(nodo: NodoPortal): AdaptadorEspacios {
  return nodo.tipo === 'habitacion' ? adaptadorUbicaciones() : adaptadorContenedores();
}

/**
 * Ubicación FÍSICA (habitación) que EXIGE el serializer de Django: `ubicacion` es
 * un campo OBLIGATORIO del `ContenedorSerializer` (`required=True`,
 * `allow_null=False`). Una HABITACIÓN la aporta por identidad; un CONTENEDOR la
 * hereda del registro real de su padre en el padrón. Sin este campo el POST
 * responde 400 «This field is required» ANTES de que `perform_create` pueda
 * resolverla desde el padre.
 */
async function ubicacionDeNodo(nodo: NodoPortal): Promise<string | null> {
  if (nodo.tipo === 'habitacion') return nodo.id;
  const conts = await cargarContenedores();
  return conts.find((c) => c.id === nodo.id)?.ubicacion ?? null;
}

/**
 * POST de una división interna (estructural: crear_espejo=false). RECURSIVO: la
 * habitación cuelga de su Ubicación (`ubicacion`); un contenedor con sub-divisiones
 * cuelga de su PADRE (`parent_contenedor`) y el backend reafirma la ubicación del
 * padre (ContenedorViewSet.perform_create). El payload viaja SIEMPRE con
 * `ubicacion` (campo obligatorio del serializer) para no romper la validación con
 * un 400. Así el descenso interno es idéntico en CUALQUIER nivel (N+1, N+2, …).
 */
async function crearEspacioEnNodo(
  nodo: NodoPortal,
  n: number,
  nuevo?: ItemNuevoEspacial,
): Promise<boolean> {
  if (!nodo.id) return false;
  const ubicacion = await ubicacionDeNodo(nodo);
  if (!ubicacion) {
    toast('❌ No se pudo resolver la habitación del nivel activo.');
    return false;
  }
  const cuerpo: Record<string, unknown> = {
    nombre: nuevo?.nombre.trim() || `Espacio ${n + 1}`,
    descripcion: '',
    // OBLIGATORIO del serializer: Ubicación física del contenedor padre.
    ubicacion,
    ui_left: nuevo?.ui_left ?? `${6 + (n % 5) * 12}%`,
    ui_top: nuevo?.ui_top ?? `${8 + (n % 4) * 16}%`,
    ui_width: nuevo?.ui_width ?? '28%',
    ui_height: nuevo?.ui_height ?? '24%',
    es_inmueble: false,
    // Subdivisión estructural: geometría del mapa sin stock espejo.
    crear_espejo: false,
    // Una DIVISIÓN interna nunca es monolítica: no nace como «Espacio Único».
    espacio_unico: false,
    // MOVILIDAD EXPLÍCITA (Lote 25/26): la división NACE como ARQUITECTURA del
    // espacio (false). El operador la declara «Mueble Móvil / Objeto» desde el
    // disyuntor del panel, que es el que persiste el flag en caliente.
    declarado_movible: false,
  };
  // El CONTENEDOR cuelga de su PADRE jerárquico (frontera real del nivel N+1).
  if (nodo.tipo !== 'habitacion') cuerpo.parent_contenedor = nodo.id;
  try {
    const res = await fetch(`${API_BASE_URL}/contenedores/`, {
      method: 'POST',
      headers: { ...getAuthHeaders(), 'Content-Type': 'application/json' },
      body: JSON.stringify(cuerpo),
    });
    if (res.status === 401) {
      window.location.href = '/login';
      return false;
    }
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      toast('❌ ' + (err?.detail || err?.error || 'No se pudo crear el espacio.'));
      return false;
    }
    // Las altas de una PLANTILLA se notifican UNA sola vez al terminar el lote
    // (Generador Visual → alInsertar); el alta manual avisa al instante.
    if (!nuevo) toast('✅ Espacio interno creado. Arrastralo para acomodarlo.');
    return true;
  } catch {
    toast('❌ Error de conexión al crear el espacio.');
    return false;
  }
}

/**
 * Persiste el disyuntor «Espacio Final» del nodo activo (Ubicación o Contenedor)
 * y re-transiciona la cascada en caliente (Ley 4). Autoridad ÚNICA del flag: la
 * usan tanto el editor elástico del cuarto como el Panel de Contenido.
 *
 * CONTRATO: el campo persistido sigue siendo `espacio_unico` (backend); este
 * helper es la puerta de la INTERFAZ «Espacio Final».
 */
export async function alternarEspacioFinal(nodo: NodoPortal, valor: boolean): Promise<void> {
  const recurso = nodo.tipo === 'habitacion' ? 'ubicaciones' : 'contenedores';
  const ok = await guardarEspacioUnico(nodo.id, valor, recurso);
  if (!ok) return;
  reemplazarNodoActual({ espacioUnico: valor });
  // OVERRIDE DE SESIÓN: destildar es la declaración EXPLÍCITA de «quiero modelar
  // la geometría de esta pieza». Sobre un contenedor cuyos hijos son todos bultos
  // el nivel seguiría detectándose terminal, así que se fuerza el modelador hasta
  // que el operador lo vuelva a declarar Espacio Final.
  forzarModelador(nodo.id, !valor);
  // 🧱 DISYUNTOR REVERSIBLE EN CALIENTE: al destildar «Espacio Final» el botón
  // «✏️ Editar» reaparece de inmediato (antes de que la cascada repinte el nivel)
  // y al tildarlo se deshabilita + el lienzo vuelve a navegación. El panel de
  // contenido se destruye al re-transicionar la pantalla con el evento de abajo.
  reaccionarEspacioFinal(valor);
  window.dispatchEvent(new CustomEvent('estok:espacios-cambiados'));
}

/**
 * Persiste el disyuntor «🎒 Mueble Móvil / Objeto» del CONTENEDOR activo (PUT
 * parcial multi-tenant: la Ubicación no expone el campo) y refresca el padrón en
 * memoria. El control vive SIEMPRE debajo de «Espacio Final» en el panel del
 * nivel activo, así que la declaración viaja acoplada a esa celda.
 */
export async function alternarMuebleMovil(nodo: NodoPortal, valor: boolean): Promise<void> {
  if (nodo.tipo !== 'contenedor') return;
  const ok = await guardarDeclaradoMovible(nodo.id, valor);
  if (!ok) return;
  reemplazarNodoActual({ declaradoMovible: valor });
  toast(
    valor
      ? '🎒 Mueble / Objeto declarado: se lista en «Elementos por ubicar» y en Objetos.'
      : '🧱 Declaración retirada: la pieza vuelve a ser ARQUITECTURA del espacio.',
  );
  window.dispatchEvent(new CustomEvent('estok:espacios-cambiados'));
}

/**
 * LEY 2 · Despliega el EDITOR ELÁSTICO de divisiones en el Panel Derecho para una
 * habitación viva o un contenedor con sub-divisiones (recursivo ∞): cabecera con
 * «Espacio Final» + lienzo elástico naranja de perímetro ámbar estirable
 * («➕ Crear Espacio», arrastre, resizing y fusión). Idempotente por render.
 */
export function pintarEditorDivisiones(
  host: HTMLElement,
  nodo: NodoPortal,
  interior: InteriorNodo,
): void {
  const items = itemsEditor(interior, nodo.tipo === 'habitacion');
  // PERÍMETRO ÁMBAR UNIVERSAL (reutilización del motor de la Planta): el lienzo
  // del interior se envuelve con `inyectarPerimetroElastico(..., nodo)` para que
  // el marco exterior sea estirable en CUALQUIER nivel de la cascada (habitación
  // o contenedor con sub-divisiones). El dueño persistente del ancho/alto es el
  // PROPIO nodo (`ui_width`/`ui_height`), nunca un contenedor inventado.
  const plano = inyectarPerimetroElastico(
    renderLienzoElastico({
      items,
      etiquetaCrear: 'Crear Espacio',
      textoVacio:
        'Este nivel todavía no tiene divisiones internas. Usá «➕ Crear Espacio» para subdividirlo en zonas físicas.',
      // LEYENDA SÓLO EN MODO EDICIÓN: el cartel «🧱 Divisiones del cuarto …» nace
      // OCULTO y aparece únicamente al presionar «✏️ Editar» (body.modo-edicion,
      // lib/modoLienzo.ts), igual que el cartel «Editor de espacios» del editor de
      // habitaciones. En navegación el mapa queda limpio.
      tip: TIP_DIVISIONES,
      tipSoloEnEdicion: true,
      // ⧉ «Duplicar» en cada tarjeta: copia exacta contigua del cajón/estante.
      permiteDuplicar: true,
      // ⛓️‍💥 «Desvincular» en cada tarjeta: saca la pieza del espacio activo
      // (sólo tiene sentido cuando el nivel activo ES un contenedor padre).
      permiteDesvincular: nodo.tipo === 'contenedor',
      // 📐 LIENZO RÍGIDO (anti-salto · anti-deformación): el mapa de divisiones
      // del nivel activo (habitación, mueble o estante) se monta en una caja de
      // proporción FIJA (styles/portales-recursivos.css §6-bis). Así, agregar,
      // seleccionar o mover líneas divisorias —y el repintado del nivel— no
      // vuelven a calcular su alto/ancho: el plano nunca salta ni se deforma.
      rigido: true,
      // ANTI-DUPLICACIÓN: el id real del nodo que dibuja este plano. El control
      // final compara este `data-mapa-id` con el de la columna secundaria y, si
      // coinciden, retira el de la izquierda (./antiDuplicadoMapas.ts).
      mapaId: nodo.id,
    }),
    nodo,
  );
  host.innerHTML =
    // 0) PÍLDORA DEL MODO VISTA: declara en pantalla que este lienzo es el
    //    MODO DISEÑO DE ESPACIOS (los niveles hoja muestran el Panel de
    //    Contenido con el rótulo de Inventario / Organización).
    pillModoHtml(nodo) +
    // 1) MAPA PRINCIPAL DEL NIVEL: el lienzo elástico de divisiones va PRIMERO.
    plano +
    // 2) ACORDEÓN «🧱 Divisiones de «X»» JUSTO DEBAJO del mapa (colapsado).
    acordeonDivisionesHtml(nodo) +
    barraAccionesCajaHtml(nodo) +
    zonaDropCajaHtml(nodo) +
    // SELECTOR LIMPIO DE CAJAS CONTENIDAS: lista plana de las piezas internas
    // directas. Resuelve el caso de cajas guardadas en el MISMO casillero (se
    // dibujan una encima de otra en el lienzo y sólo la de arriba recibe el
    // clic) y habilita la suelta de objetos sobre la caja elegida.
    selectorPiezasHtml(interior.piezas, {
      permiteDesvincular: nodo.tipo === 'contenedor',
    }) +
    // LISTADO COMPLETO DEL MUEBLE: todos los objetos del subárbol (nodo +
    // divisiones internas) con la columna «División» y el filtro por división.
    contenidoInternoHtml(nodo, interior.objetos, interior.objetosProfundos);
  // FILTRO POR DIVISIÓN del listado: se conecta después del `innerHTML` (los
  // nodos viejos mueren con el repintado, así que no hay listeners acumulados).
  initContenidoInterno(host);
  // ACORDEÓN: repone el estado de plegado que tenía el operador antes del repintado
  // y memoriza cada toggle, para que un guardado no cierre la configuración.
  const acordeon = host.querySelector<HTMLDetailsElement>('[data-portal-divisiones]');
  if (acordeon) {
    acordeon.open = acordeonDivisionesAbierto;
    acordeon.addEventListener('toggle', () => {
      acordeonDivisionesAbierto = acordeon.open;
    });
  }
  host.querySelector<HTMLInputElement>('[data-espacio-final]')?.addEventListener('change', (ev) => {
    void alternarEspacioFinal(nodo, (ev.currentTarget as HTMLInputElement).checked);
  });
  // 🎒 Disyuntor de movilidad: acopla la declaración a la CELDA ACTIVA con PUT
  // parcial (mismo contrato que «Espacio Final») sin recargar la pantalla.
  host.querySelector<HTMLInputElement>('[data-mueble-movil]')?.addEventListener('change', (ev) => {
    void alternarMuebleMovil(nodo, (ev.currentTarget as HTMLInputElement).checked);
  });
  // Propiedades del Objeto espejo: se muestran al tildar el disyuntor y se
  // precargan si la pieza ya estaba declarada (PUT/GET parciales al Contenedor).
  conectarPropiedadesObjetoEspacio(host, nodo);
  // «🔎 Abrir ficha completa» del contenedor activo + zona de suelta.
  conectarAccionesCaja(host, nodo);
  // «⛓️‍💥 Desvincular» de las tarjetas del listado (además del botón del lienzo).
  conectarDesvinculacionTarjetas({ scope: host, padre: nodo });
  conectarLienzoElastico({
    scope: host,
    rooms: () => items,
    adaptador: adaptadorContenedores(),
    crearItem: (nuevo) => crearEspacioEnNodo(nodo, items.length, nuevo),
    // PLANTILLAS 2D DEL NIVEL ACTIVO (adaptador de la cascada) — ACCIÓN
    // SECUNDARIA «🗂️ Usar plantilla»:
    //   · Habitación → 4 disposiciones de muebles dentro del cuarto.
    //   · Mueble     → 4 estructuras de cajones/estantes/barrales/maleteros.
    //   · Estante    → 4 maquetas de cómo acomodar y apilar las cajas.
    // El botón PRINCIPAL «➕ Crear Espacio» NO pasa por acá: crea la división de
    // inmediato (`crearItem` de arriba) y el latido la dibuja en el plano activo.
    // «Crear en blanco» del asistente delega en el alta manual original del nodo.
    abrirGenerador: () =>
      abrirGeneradorDivisiones({
        nodo,
        interior,
        cantidadItems: items.length,
        crear: (nuevo) => crearEspacioEnNodo(nodo, items.length, nuevo),
      }),
    // ⧉ DUPLICAR: copia exacta contigua del espacio/sub-división (mismas
    // dimensiones, tipo y configuración) + nombre incremental. El latido de
    // cambios re-renderiza el nivel con la nueva pieza ya en su lugar.
    duplicarItem: async (item) => {
      const ok = await duplicarDivisionEnNodo(nodo, item);
      if (ok) {
        window.dispatchEvent(new CustomEvent('estok:espacios-cambiados'));
        // LATIDO ÚNICO DEL INVENTARIO: la copia también es una tarjeta del
        // listado de /objetos; el buscador debe encontrarla al instante y en
        // cualquier pestaña (evento local + marca cross-tab).
        notificarObjetosCambiados();
      }
      return ok;
    },
    // ⛓️‍💥 DESVINCULAR: la pieza deja de colgar de «nodo» y pasa a ser raíz de la
    // misma habitación, conservando su contenido (cero pérdida de inventario).
    desvincularItem: async (item) => (await desvincularSubespacioDePadre(nodo, item)).ok,
    notificarCambios: () => window.dispatchEvent(new CustomEvent('estok:espacios-cambiados')),
  });
  // TIRADORES DEL PERÍMETRO (borde derecho / inferior / esquina): al estirar el
  // marco ámbar se ensanchan los límites físicos (%) de las sub-divisiones en
  // CUALQUIER nivel. La medida general se persiste en el recurso del NODO
  // (Ubicación ⇄ Contenedor) y el rebase de las tarjetas internas viaja SIEMPRE
  // por el adaptador de Contenedores (todos los hijos internos son contenedores).
  conectarPerimetroElastico({
    scope: host,
    id: () => nodo.id,
    guardar: guardarMedidaCon(adaptadorDelNodo(nodo)),
    adaptador: adaptadorContenedores(),
    recursoDuenio: adaptadorDelNodo(nodo).recurso,
    // SIN `alGuardar`: el autoguardado del perímetro es silencioso y no
    // re-renderiza los paneles por `innerHTML` ni reemplaza el nodo del lienzo.
  });
}
