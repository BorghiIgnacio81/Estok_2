// =============================================================================
// DASHBOARD - AI HEARTBEAT (badge IA Conectada / Modo Manual)
// Extraido de pages/index.astro (Fase A refactor preventivo).
// =============================================================================

// BASE DE LA API + HEADERS: fuentes ÚNICAS del frontend.
// La base SIEMPRE se importa de services/auth/apiBase.ts (normalización anti
// Mixed Content); NO se vuelve a resolver PUBLIC_API_URL acá (auditoría §4.3 #2).
import { API_BASE_URL } from '../../services/auth/apiBase';
import { getAuthHeaders } from '../../services/auth';

  // ===========================================================================
  // AI HEARTBEAT (PROTEGIDO)
  // ---------------------------------------------------------------------------
  // El navegador NO debe hablar directo con el motor de IA: la llamada sale
  // SIEMPRE por el backend (endpoint /objetos/test_ia_stress/) para no exponer
  // credenciales en el cliente ni disparar errores de conexión en bucle.
  //
  // El chequeo usa EXCLUSIVAMENTE la base compartida (API_BASE_URL): hereda la
  // normalización anti Mixed Content y apunta al mismo origen de la página. El
  // endpoint /ai/models/ es público en el backend, así que está siempre
  // disponible; si falla, el badge queda en "Modo Manual". Un fallo acá NUNCA
  // aborta la inicialización del resto del Dashboard.
  // ===========================================================================

  const AI_MODELS_URL = `${API_BASE_URL}/ai/models/`;

  const aiStatusBadge = document.getElementById('aiStatusBadge')!;
  const aiStatusDot = document.getElementById('aiStatusDot')!;
  const aiStatusText = document.getElementById('aiStatusText')!;

  async function checkAIAvailability(): Promise<boolean> {
    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 5000);
      const response = await fetch(AI_MODELS_URL, {
        method: 'GET',
        // Headers centralizados: Authorization + X-Estok-Id + X-CSRFToken.
        headers: getAuthHeaders(),
        signal: controller.signal,
      });
      clearTimeout(timeoutId);
      return response.ok;
    } catch {
      return false;
    }
  }

  async function updateAIStatus() {
    const connected = await checkAIAvailability();
    if (connected) {
      aiStatusBadge.className = 'inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium bg-green-100 text-green-700';
      aiStatusDot.className = 'w-2 h-2 rounded-full bg-green-500';
      aiStatusText.textContent = 'IA Conectada';
    } else {
      aiStatusBadge.className = 'inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium bg-gray-100 text-gray-500';
      aiStatusDot.className = 'w-2 h-2 rounded-full bg-gray-400';
      aiStatusText.textContent = 'Modo Manual';
    }
  }

  // Estado inicial: se pinta "Modo Manual" hasta que responda el chequeo.
  updateAIStatus();
  setInterval(updateAIStatus, 30000);
