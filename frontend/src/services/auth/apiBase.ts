// =============================================================================
// URL BASE DE LA API — FUENTE ÚNICA DE VERDAD (anti Mixed Content)
// -----------------------------------------------------------------------------
// Todas las rutas fetch del frontend deben resolver su base importando
// `API_BASE_URL` desde este módulo (o desde '../services/auth', que la
// re-exporta). Está PROHIBIDO volver a definir `API_BASE_URL` en otro archivo
// (regla de Auth centralizado del proyecto).
//
// POR QUÉ EXISTE LA NORMALIZACIÓN:
// La página se sirve por HTTPS (https://eeestok.app). Si la variable
// PUBLIC_API_URL (env del build/deploy) quedara configurada como URL absoluta
// `http://eeestok.app/api`, cada fetch a /api/objetos/,
// /api/contenedores/, etc. sería Mixed Content: el navegador lo BLOQUEA y la
// bandeja de «elementos por ubicar» termina en 0.
//
// Regla aplicada en el navegador (window disponible):
//   1. Base absoluta del MISMO origen que la página → se reduce a ruta
//      relativa (p.ej. 'http://eeestok.app/api' → '/api'). Mismo
//      origen = cero Mixed Content y cero CORS.
//   2. Base absoluta hacia OTRO host en producción (p. ej. el dominio viejo
//      https://eeestok.duckdns.org/api que quedó cocido en un bundle anterior)
//      → se reduce a su ruta relativa ('/api'): el frontend y la API se sirven
//      desde el mismo origen (Nginx del contenedor), así que el fetch debe
//      salir SIEMPRE por el dominio actual. Los hosts de desarrollo
//      (localhost / 127.0.0.1 / ::1) quedan exceptuados.
//   3. Base relativa (`/api`), vacía o protocolo-relativa (`//host/api`) → se
//      mantiene: hereda el esquema de la página y jamás genera Mixed Content.
//   4. Página HTTPS llamando a un host de desarrollo por http:// → se fuerza
//      `https://` (única vía legal desde una página HTTPS).
// Fuera del navegador (SSR / build) se devuelve el valor configurado tal cual.
// =============================================================================

const PUBLIC_API_URL = (import.meta.env.PUBLIC_API_URL || '').trim();

function esUrlAbsolutaHttp(valor: string): boolean {
  return /^https?:\/\//i.test(valor);
}

function relativaSinTrailingSlash(ruta: string): string {
  const limpia = ruta.replace(/\/+$/, '');
  return limpia.startsWith('/') ? limpia : `/${limpia}`;
}

/**
 * ¿Es un host de DESARROLLO local? (localhost, 127.0.0.0/8, ::1, 0.0.0.0)
 * En desarrollo (`npm run dev` en :4321) el backend puede vivir en OTRO puerto
 * (http://127.0.0.1:8000/api): ahí la base absoluta se respeta tal cual.
 */
function esHostDeDesarrollo(hostname: string): boolean {
  return /^(localhost|127(\.\d{1,3}){3}|0\.0\.0\.0|\[::1\])$/i.test(hostname);
}

/**
 * Normaliza una URL de la API (base o `next` de paginación de DRF) para que
 * NUNCA se dispare un fetch http:// desde una página https://.
 * - URL absoluta del mismo origen que la página → ruta relativa (path + query).
 * - URL absoluta hacia OTRO host en producción → ruta relativa: frontend y API
 *   se sirven desde el MISMO origen (Nginx del contenedor), así que una base
 *   apuntando a otro dominio es un resto de la migración
 *   (eeestok.duckdns.org → eeestok.app) o de un build viejo, y debe salir por
 *   el dominio actual. Los hosts de desarrollo quedan exceptuados.
 * - URL http:// distinta de la página (https) → esquema https://.
 * - Ruta relativa / protocolo-relativa → se devuelve intacta.
 * - null/'' → null (para consumir data.next sin condicionales).
 */
export function normalizarUrlApi(url: string | null | undefined): string | null {
  if (url == null) return null;
  const crudo = String(url).trim();
  if (!crudo) return null;

  // Relativa o protocolo-relativa: ya es segura (hereda el esquema de la página).
  if (!esUrlAbsolutaHttp(crudo)) return crudo;

  try {
    const apiUrl = new URL(crudo);
    const hayNavegador = typeof window !== 'undefined' && !!window.location;
    if (hayNavegador) {
      // Mismo origen → ruta relativa limpia (evita Mixed Content Y CORS).
      if (apiUrl.origin === window.location.origin) {
        return apiUrl.pathname + apiUrl.search + apiUrl.hash;
      }
      // Producción (ni la página ni el destino son hosts locales): la API vive
      // en el mismo origen, así que cualquier host externo se colapsa a la
      // ruta relativa. Nunca se llama a un dominio anterior.
      if (
        !esHostDeDesarrollo(window.location.hostname) &&
        !esHostDeDesarrollo(apiUrl.hostname)
      ) {
        return apiUrl.pathname + apiUrl.search + apiUrl.hash;
      }
      // Página HTTPS nunca debe llamar por HTTP (dev con backend local).
      if (window.location.protocol === 'https:' && apiUrl.protocol === 'http:') {
        apiUrl.protocol = 'https:';
      }
    }
    return apiUrl.toString();
  } catch {
    return crudo;
  }
}

/**
 * Resuelve la URL base (sin trailing slash) de la API de Django.
 * PUBLIC_API_URL vacío → '/api' (mismo origen, vía Nginx interno del contenedor).
 */
export function resolverApiBaseUrl(): string {
  if (!PUBLIC_API_URL) return '/api';

  if (!esUrlAbsolutaHttp(PUBLIC_API_URL)) {
    return relativaSinTrailingSlash(PUBLIC_API_URL);
  }

  const normalizada = normalizarUrlApi(PUBLIC_API_URL) ?? PUBLIC_API_URL;

  if (esUrlAbsolutaHttp(normalizada)) {
    try {
      const u = new URL(normalizada);
      u.pathname = u.pathname.replace(/\/+$/, '') || '/';
      return u.toString().replace(/\/+$/, '');
    } catch {
      return normalizada.replace(/\/+$/, '');
    }
  }

  return relativaSinTrailingSlash(normalizada);
}

/** URL base definitiva: único valor que deben consumir los fetch del frontend. */
export const API_BASE_URL = resolverApiBaseUrl();
