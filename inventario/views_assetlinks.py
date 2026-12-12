"""Digital Asset Links de la app Android (TWA): /.well-known/assetlinks.json

Chrome/Android verifica este archivo para abrir la TWA instalada desde Play
Store como app (sin barra de navegación) en vez de mandar al navegador. El
estándar exige HTTP 200, `Content-Type: application/json` y el SHA-256 del
certificado con el que se firmó la APK.

La vista es PÚBLICA (sin JWT ni sesión): el verificador de Google la consulta
sin credenciales. Ver frontend/PWA_MOVIL_EMPAQUETADO.md §3.3.

Nota de despliegue: en producción nginx-combined.conf tiene un exact-match
`location = /.well-known/assetlinks.json` que proxyfica a Gunicorn (8001), así
que ESTA vista es la que responde. El resto del prefijo `/.well-known/` sigue
sirviéndose desde el build estático de Astro (frontend/public/.well-known/),
cuyo `package_name` se mantiene alineado por consistencia.
"""

from django.http import JsonResponse

# Package ID de la TWA generada en PWABuilder. Debe coincidir EXACTAMENTE con
# el `applicationId` del proyecto Android y con el de Play Console.
PACKAGE_NAME = 'app.eeestok.twa'

# Huellas SHA-256 de los certificados de firma (una por cada keystore usado:
# el de PWABuilder y, si Play firma por su cuenta, el de "App signing" de Play
# Console).
# PENDIENTE: reemplazar el placeholder por la huella real una vez generado el
# signing.keystore en PWABuilder. Se obtiene con:
#   keytool -list -v -keystore signing.keystore -alias <alias>
# o desde Play Console → Integridad de la app → Certificado de firma de la app.
SHA256_CERT_FINGERPRINTS = [
    '00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00',
]


def assetlinks(request):
    """Sirve /.well-known/assetlinks.json (Digital Asset Links).

    JsonResponse fija `Content-Type: application/json`; como la estructura
    estándar es una LISTA de sentencias, hace falta `safe=False`.
    """
    return JsonResponse(
        [
            {
                'relation': ['delegate_permission/common.handle_all_urls'],
                'target': {
                    'namespace': 'android_app',
                    'package_name': PACKAGE_NAME,
                    'sha256_cert_fingerprints': SHA256_CERT_FINGERPRINTS,
                },
            }
        ],
        safe=False,
    )
