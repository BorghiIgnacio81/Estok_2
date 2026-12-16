// =============================================================================
// MODAL DE DONACIÓN (decisión 🎁 Donar sobre un objeto)
// -----------------------------------------------------------------------------
// Se abre desde el selector de decisiones (tarjetas de /alertas-stock y ficha
// del objeto) al elegir «🎁 Donar». Módulo TS autocontenido: inyecta su propio
// markup, igual que components/GeneradorVisualEspacial.tsx (el proyecto NO usa
// JSX: los .tsx son módulos TypeScript puros que devuelven HTML).
//
// Dos pestañas de DESTINO:
//   👤 Usuario registrado  → desplegable con los miembros del Estok activo
//                            (lib/catalogosEstok.cargarUsuariosEstok). Al
//                            confirmar se TRANSFIERE la propiedad: el receptor
//                            pasa a ser el beneficiario del objeto.
//   📦 Tercero / Externe   → formulario rápido: nombre del destinatario o
//                            entidad, dirección de entrega, email de contacto y
//                            modo de envío (En mano | Paquetería privada).
//
// Persistencia: POST /api/objetos/{id}/tomar_decision/ con action 'donar' y el
// destino en el MISMO request. La validación de negocio vive en el backend
// (inventario/services/donacion_service.py): acá sólo se arma el payload.
//
// Auth 100% centralizada: getAuthHeaders()/API_BASE_URL de services/auth.
// =============================================================================

import { API_BASE_URL, getAuthHeaders } from '../../services/auth';
import { cargarUsuariosEstok } from '../../lib/catalogosEstok';
import { usuarioActualId } from '../../lib/decisionesPropiedad';
import { escapeHtml } from '../../lib/escapeHtml';
import { showToast } from '../../lib/toast';
import { restaurarScrollNativo } from '../../lib/scrollNativo';

/** Objeto mínimo necesario para registrar la donación. */
export interface ObjetoDonacion {
  id: string;
  nombre: string;
}

/** Destino confirmado de la donación (lo devuelve el modal al callar). */
export interface ResultadoDonacion {
  /** Mensaje del backend, listo para mostrar. */
  mensaje: string;
  /** Pestaña elegida: usuario registrado o tercero/externe. */
  destino: PestanaDonacion;
  /** Nombre del destinatario (usuario o entidad). */
  destinatario: string;
  /** 'en_mano' | 'paqueteria' (vacío para usuario registrado). */
  modo_envio: string;
  /** Etiqueta legible del modo de envío. */
  modo_envio_label: string;
}

/** Callbacks del flujo de donación (lo dispara la botonera de la tarjeta). */
export interface OpcionesModalDonacion {
  objeto: ObjetoDonacion;
  /** La donación quedó registrada en el backend. */
  alConfirmar: (resultado: ResultadoDonacion) => void | Promise<void>;
  /** El usuario cerró el modal: se rehabilita la tarjeta. */
  alAbortar?: () => void;
}

/** Modos de envío ofrecidos (mismos valores que el modelo del backend). */
export const MODOS_ENVIO_DONACION: Array<{ valor: string; etiqueta: string; icono: string }> = [
  { valor: 'en_mano', etiqueta: 'En mano', icono: '🤝' },
  { valor: 'paqueteria', etiqueta: 'Paquetería privada', icono: '🚚' },
];

/** Pestañas de destino de la donación. */
type PestanaDonacion = 'usuario' | 'tercero';

const ID_RAIZ = 'modalDonacionRaiz';

/** Quita cualquier instancia previa (el modal es único en el documento). */
function limpiarInstancia(): void {
  document.getElementById(ID_RAIZ)?.remove();
  // Overlay fuera del DOM + body/html de vuelta al scroll nativo (1 dedo).
  restaurarScrollNativo();
}

/** Botón de pestaña (estado activo/inactivo con las clases Tailwind del modal). */
function clasesPestana(activa: boolean): string {
  return activa
    ? 'flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 text-sm font-semibold text-white bg-pink-600 rounded-lg shadow-sm transition-base'
    : 'flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 text-sm font-semibold text-pink-800 bg-white border border-pink-200 hover:bg-pink-50 rounded-lg transition-base';
}


const CLASE_INPUT = 'w-full px-3 py-2 border border-gray-200 rounded-lg text-sm bg-white '
  + 'focus:ring-2 focus:ring-pink-500 focus:border-pink-500 outline-none transition-base';

const CLASE_LABEL = 'text-xs font-semibold text-gray-600 uppercase tracking-wide';

/** Markup del modal (dos pestañas de destino). */
function htmlModal(objeto: ObjetoDonacion): string {
  const nombre = escapeHtml(objeto.nombre);
  return `
  <div class="bg-white rounded-2xl shadow-xl w-full max-w-lg flex flex-col overflow-hidden">
    <header class="flex items-center justify-between px-4 py-3 bg-pink-600">
      <div class="min-w-0">
        <h3 id="donacionTitulo" class="text-lg font-bold text-white">🎁 Donar objeto</h3>
        <p class="text-[11px] text-pink-100 truncate">${nombre}</p>
      </div>
      <button type="button" data-cerrar-donacion aria-label="Cerrar"
        class="text-white/80 hover:text-white text-xl leading-none">✕</button>
    </header>

    <div class="p-4 flex flex-col gap-3">
      <p class="text-sm text-gray-700">
        Elegí el destino de <strong>${nombre}</strong>:
      </p>

      <div class="flex items-stretch gap-2" role="tablist" aria-label="Destino de la donación">
        <button type="button" role="tab" data-pestana="usuario">👤 Usuario registrado</button>
        <button type="button" role="tab" data-pestana="tercero">📦 Tercero / Externe</button>
      </div>

      <!-- Pestaña 1 · usuario registrado (transferencia de propiedad) -->
      <div id="donacionPanelUsuario" class="flex flex-col gap-2">
        <label for="donacionUsuarioSelect" class="${CLASE_LABEL}">Miembro del Estok</label>
        <select id="donacionUsuarioSelect" class="${CLASE_INPUT}">
          <option value="">Cargando miembros del Estok…</option>
        </select>
        <p class="text-[11px] text-gray-500">
          Al confirmar, la propiedad del objeto se transfiere al usuario elegido:
          queda como beneficiario del objeto dentro del Estok.
        </p>
      </div>

      <!-- Pestaña 2 · tercero / externe (formulario rápido) -->
      <div id="donacionPanelTercero" class="hidden flex-col gap-2">
        <label for="donacionDestinatario" class="${CLASE_LABEL}">Nombre del destinatario / Entidad *</label>
        <input id="donacionDestinatario" type="text" maxlength="200"
          placeholder="Ej: Fundación Banco de Alimentos" class="${CLASE_INPUT}" />

        <label for="donacionDireccion" class="${CLASE_LABEL}">Dirección de entrega</label>
        <input id="donacionDireccion" type="text" maxlength="300"
          placeholder="Calle, número, ciudad" class="${CLASE_INPUT}" />

        <label for="donacionEmail" class="${CLASE_LABEL}">Email de contacto</label>
        <input id="donacionEmail" type="email" maxlength="200"
          placeholder="contacto@organizacion.org" class="${CLASE_INPUT}" />

        <p class="${CLASE_LABEL}">Modo de envío *</p>
        <div id="donacionModosEnvio" class="flex flex-wrap gap-2"></div>
        <p class="text-[11px] text-gray-500">
          El destinatario no tiene cuenta: estos datos quedan guardados en la
          ficha del objeto para el seguimiento de la entrega.
        </p>
      </div>

      <p id="donacionError" class="hidden text-sm text-red-700 bg-red-50 border border-red-200 rounded-lg p-2"></p>
    </div>

    <footer class="flex items-center justify-end gap-2 px-4 py-3 border-t border-gray-200">
      <button type="button" data-cerrar-donacion
        class="px-4 py-2 text-sm font-semibold text-gray-700 bg-white border border-gray-200 hover:bg-gray-100 rounded-lg transition-base">
        Cancelar
      </button>
      <button type="button" id="btnConfirmarDonacion"
        class="px-4 py-2 text-sm font-semibold text-white bg-pink-600 hover:bg-pink-700 rounded-lg shadow-sm transition-base disabled:opacity-40 disabled:cursor-not-allowed">
        🎁 Confirmar donación
      </button>
    </footer>
  </div>`;
}

// -----------------------------------------------------------------------------
// Apertura del modal
// -----------------------------------------------------------------------------

/**
 * Abre el modal de donación del objeto.
 * Idempotente: si ya había un modal abierto, lo reemplaza.
 */
export function abrirModalDonacion(opciones: OpcionesModalDonacion): void {
  limpiarInstancia();

  const raiz = document.createElement('div');
  raiz.id = ID_RAIZ;
  raiz.className = 'fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4';
  raiz.setAttribute('role', 'dialog');
  raiz.setAttribute('aria-modal', 'true');
  raiz.setAttribute('aria-labelledby', 'donacionTitulo');
  raiz.innerHTML = htmlModal(opciones.objeto);
  document.body.appendChild(raiz);

  let pestana: PestanaDonacion = 'usuario';
  let modoEnvio = '';
  let enviando = false;

  const buscar = <T extends HTMLElement>(id: string): T | null =>
    raiz.querySelector<T>(`#${id}`);

  const tabs = Array.from(raiz.querySelectorAll<HTMLButtonElement>('[data-pestana]'));
  const panelUsuario = buscar<HTMLDivElement>('donacionPanelUsuario');
  const panelTercero = buscar<HTMLDivElement>('donacionPanelTercero');
  const selectUsuario = buscar<HTMLSelectElement>('donacionUsuarioSelect');
  const inputDestinatario = buscar<HTMLInputElement>('donacionDestinatario');
  const inputDireccion = buscar<HTMLInputElement>('donacionDireccion');
  const inputEmail = buscar<HTMLInputElement>('donacionEmail');
  const contenedorModos = buscar<HTMLDivElement>('donacionModosEnvio');
  const avisoError = buscar<HTMLParagraphElement>('donacionError');
  const btnConfirmar = buscar<HTMLButtonElement>('btnConfirmarDonacion');

  function cerrar(abortado = true): void {
    document.removeEventListener('keydown', alTeclear);
    limpiarInstancia();
    if (abortado) opciones.alAbortar?.();
  }

  function alTeclear(ev: KeyboardEvent): void {
    if (ev.key === 'Escape') cerrar();
  }
  document.addEventListener('keydown', alTeclear);

  // El clic en el fondo oscuro (fuera del panel) cierra el modal.
  raiz.addEventListener('click', (ev) => {
    if (ev.target === raiz) cerrar();
  });
  raiz.querySelectorAll<HTMLElement>('[data-cerrar-donacion]').forEach((boton) => {
    boton.addEventListener('click', () => cerrar());
  });

  /** Pinta las dos pestañas y muestra el panel de la activa. */
  function pintarPestana(): void {
    tabs.forEach((tab) => {
      const activa = tab.dataset.pestana === pestana;
      tab.className = clasesPestana(activa);
      tab.setAttribute('aria-selected', activa ? 'true' : 'false');
    });
    panelUsuario?.classList.toggle('hidden', pestana !== 'usuario');
    panelTercero?.classList.toggle('hidden', pestana !== 'tercero');
    panelTercero?.classList.toggle('flex', pestana === 'tercero');
  }

  /** Selector de modo de envío (2 opciones): En mano | Paquetería privada. */
  function pintarModosEnvio(): void {
    if (!contenedorModos) return;
    contenedorModos.innerHTML = MODOS_ENVIO_DONACION.map((modo) => {
      const activo = modoEnvio === modo.valor;
      const clase = activo
        ? 'inline-flex items-center gap-1.5 px-3 py-2 text-sm font-semibold text-white bg-pink-600 rounded-lg shadow-sm'
        : 'inline-flex items-center gap-1.5 px-3 py-2 text-sm font-semibold text-pink-800 bg-white border border-pink-200 hover:bg-pink-50 rounded-lg';
      return `
        <button type="button" data-modo-envio="${modo.valor}" aria-pressed="${activo}" class="${clase}">
          <span aria-hidden="true">${modo.icono}</span>${modo.etiqueta}
        </button>`;
    }).join('');
  }

  function mostrarError(mensaje: string): void {
    if (!avisoError) return;
    avisoError.textContent = mensaje;
    avisoError.classList.toggle('hidden', !mensaje);
  }

  tabs.forEach((tab) => {
    tab.addEventListener('click', () => {
      pestana = tab.dataset.pestana === 'tercero' ? 'tercero' : 'usuario';
      mostrarError('');
      pintarPestana();
    });
  });

  contenedorModos?.addEventListener('click', (ev) => {
    const boton = (ev.target as HTMLElement | null)?.closest<HTMLElement>('[data-modo-envio]');
    if (!boton?.dataset.modoEnvio) return;
    modoEnvio = boton.dataset.modoEnvio;
    mostrarError('');
    pintarModosEnvio();
  });


  /** Miembros del Estok que pueden recibir la donación (sin el propio usuario). */
  async function cargarUsuarios(): Promise<void> {
    if (!selectUsuario) return;
    try {
      const actual = String(usuarioActualId() || '');
      const usuarios = (await cargarUsuariosEstok()).filter(
        (usuario) => String(usuario.id) !== actual,
      );
      if (!usuarios.length) {
        selectUsuario.innerHTML = '<option value="">No hay otros miembros en el Estok</option>';
        selectUsuario.disabled = true;
        return;
      }
      selectUsuario.innerHTML = [
        '<option value="">Elegí un miembro…</option>',
        ...usuarios.map(
          (usuario) => `<option value="${escapeHtml(usuario.id)}">${escapeHtml(usuario.nombre)}</option>`,
        ),
      ].join('');
    } catch {
      selectUsuario.innerHTML = '<option value="">No se pudieron cargar los miembros</option>';
    }
  }

  /** Payload del POST /tomar_decision/ según la pestaña activa. */
  function payloadDonacion(): Record<string, string> | null {
    if (pestana === 'usuario') {
      const usuarioId = selectUsuario?.value || '';
      if (!usuarioId) {
        mostrarError('Elegí el usuario registrado que recibe el objeto.');
        return null;
      }
      return { action: 'donar', usuario_donacion_id: usuarioId };
    }

    const destinatario = (inputDestinatario?.value || '').trim();
    if (!destinatario) {
      mostrarError('Indicá el nombre del destinatario o de la entidad.');
      return null;
    }
    if (!modoEnvio) {
      mostrarError('Elegí el modo de envío: En mano o Paquetería privada.');
      return null;
    }
    return {
      action: 'donar',
      destinatario_donacion: destinatario,
      direccion_donacion: (inputDireccion?.value || '').trim(),
      email_donacion: (inputEmail?.value || '').trim(),
      modo_envio: modoEnvio,
    };
  }

  async function confirmar(): Promise<void> {
    if (enviando) return;
    mostrarError('');
    const payload = payloadDonacion();
    if (!payload) return;

    enviando = true;
    if (btnConfirmar) {
      btnConfirmar.disabled = true;
      btnConfirmar.textContent = 'Registrando donación…';
    }

    try {
      const res = await fetch(
        `${API_BASE_URL}/objetos/${opciones.objeto.id}/tomar_decision/`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
          body: JSON.stringify(payload),
        },
      );

      if (res.status === 401) {
        window.location.href = '/login';
        return;
      }

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(
          data.error || data.detail || `Error ${res.status} al registrar la donación.`,
        );
      }

      // Destino elegido: se devuelve a quien abrió el modal para que la tarjeta
      // pinte el veredicto (badge 🎁 + destinatario) sin esperar otro fetch.
      const modo = MODOS_ENVIO_DONACION.find((opcion) => opcion.valor === modoEnvio);
      const opcionElegida = selectUsuario?.selectedOptions?.[0];
      const destinatario = pestana === 'usuario'
        ? (opcionElegida?.textContent || '').trim()
        : (inputDestinatario?.value || '').trim();

      const resultado: ResultadoDonacion = {
        mensaje: data.mensaje
          || `🎁 "${opciones.objeto.nombre}" quedó marcado para donar.`,
        destino: pestana,
        destinatario,
        modo_envio: pestana === 'usuario' ? '' : modoEnvio,
        modo_envio_label: pestana === 'usuario' ? '' : (modo?.etiqueta || ''),
      };

      showToast('🎁 Donación registrada', 'success');
      cerrar(false);
      await opciones.alConfirmar(resultado);
    } catch (error) {
      mostrarError(
        error instanceof Error ? error.message : 'No se pudo registrar la donación.',
      );
      enviando = false;
      if (btnConfirmar) {
        btnConfirmar.disabled = false;
        btnConfirmar.textContent = '🎁 Confirmar donación';
      }
    }
  }

  btnConfirmar?.addEventListener('click', () => void confirmar());

  pintarPestana();
  pintarModosEnvio();
  void cargarUsuarios();
}

