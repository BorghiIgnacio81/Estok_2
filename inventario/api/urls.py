"""
Configuración de rutas para la API REST del sistema de inventario.

Registra todos los ViewSets con sus respectivos routers.
"""

from django.urls import path, include
from rest_framework.routers import DefaultRouter

from .viewsets import (
    RoleViewSet,
    UserViewSet,
    UbicacionViewSet,
    ContenedorViewSet,
    ObjetoViewSet,
    FotoObjetoViewSet,
    HistorialPrecioViewSet,
    AlertaStockViewSet,
    DecisionVotacionViewSet,
    EstokViewSet,
    CodigoInvitacionViewSet,
    CambiarEstokActivoView,
    MensajeViewSet,
    VersionViewSet,
    CategoriaViewSet,
    MercadoLibreViewSet,
    SuscripcionViewSet,
    SuperAdminUserViewSet,
    SuperAdminEstokViewSet,
    AiModelsView,
    AdminGlobalPlanesView,
    AdminGlobalFeatureFlagsView,
    AdminGlobalPermisosBotonesView,
)

from .viewsets.mudanza import MudanzaView
from .viewsets.mudanza_masiva import MudanzaMasivaView
from .viewsets.decisiones_publicas import ObjetoRemotoDecisionView
from .viewsets.qr_estado import EstadoQrView




# =============================================================================
# ROUTER PRINCIPAL
# =============================================================================
router = DefaultRouter()

# Registro de ViewSets
router.register(r'roles', RoleViewSet, basename='role')
router.register(r'usuarios', UserViewSet, basename='user')
router.register(r'ubicaciones', UbicacionViewSet, basename='ubicacion')
router.register(r'contenedores', ContenedorViewSet, basename='contenedor')
# ALIAS DE LECTURA `GET /api/espacios/`: apunta al MISMO ContenedorViewSet
# (fuente única del padrón espacial). Lo consume el frontend para pedir los
# sub-espacios DIRECTOS del espacio activo con filtrado estricto:
#   GET /api/espacios/?espacio_padre_id=<UUID>
router.register(r'espacios', ContenedorViewSet, basename='espacio')
router.register(r'objetos', ObjetoViewSet, basename='objeto')
router.register(r'fotos', FotoObjetoViewSet, basename='foto')
router.register(r'historial-precios', HistorialPrecioViewSet, basename='historialprecio')
router.register(r'alertas-stock', AlertaStockViewSet, basename='alertastock')
router.register(r'decisiones', DecisionVotacionViewSet, basename='decision')
router.register(r'estoks', EstokViewSet, basename='estok')
router.register(r'codigos-invitacion', CodigoInvitacionViewSet, basename='codigo-invitacion')
router.register(r'cambiar-estok-activo', CambiarEstokActivoView, basename='cambiar-estok-activo')
router.register(r'mensajes', MensajeViewSet, basename='mensaje')
router.register(r'version', VersionViewSet, basename='version')
router.register(r'categorias', CategoriaViewSet, basename='categoria')
router.register(r'mercadolibre', MercadoLibreViewSet, basename='mercadolibre')
router.register(r'suscripciones', SuscripcionViewSet, basename='suscripcion')

# =============================================================================
# MODO DIOS (Super Admin) - Vista global de auditoría, SOLO 'ygumy44'
# IsYgumyMaster devuelve HTTP 403 para cualquier otro usuario.
# =============================================================================
router.register(r'admin/usuarios', SuperAdminUserViewSet, basename='admin-usuario')
router.register(r'admin/estoks', SuperAdminEstokViewSet, basename='admin-estok')

# =============================================================================

# URL PATTERNS
# =============================================================================
urlpatterns = [
    path('', include(router.urls)),
    # Catálogo simulado de modelos de IA (evita 404 de /api/ai/models/ cuando
    # no hay motor de visión configurado en el servidor)
    path('ai/models/', AiModelsView.as_view(), name='ai-models'),
    # =========================================================================
    # ADMIN GLOBAL (pestañas INTERNAS del panel del frontend) - SOLO 'ygumy44'
    # Alimentan Usuarios (combobox de plan), Permisos por Botón y Feature Flags
    # sin abrir pestañas externas hacia /admin/.
    # =========================================================================
    path('admin/planes/', AdminGlobalPlanesView.as_view(), name='admin-planes'),
    path('admin/feature-flags/', AdminGlobalFeatureFlagsView.as_view(),
         name='admin-feature-flags'),
    path('admin/permisos-botones/', AdminGlobalPermisosBotonesView.as_view(),
         name='admin-permisos-botones'),
    # Mudanza Inter-Estok (transferencia hermética de contenedores/objetos)
    path('inventario/mudanza/', MudanzaView.as_view(), name='mudanza'),
    # Migración MASIVA «Mudar Todo el Stock» (bloque + purga de estructuras)
    path('inventario/mudanza/todo/', MudanzaMasivaView.as_view(), name='mudanza-masiva'),
    # ETIQUETAS QR IMPRIMIBLES (PDF A4) - alias publico del modal Imprimir QRs.
    # Misma accion del ContenedorViewSet (tambien disponible en
    # /api/contenedores/generar_pdf_qr/). Parametros: filtro, ids, formato y
    # marcar_impreso (ver api/viewsets/organizacion/qr_etiquetas_acciones.py).
    path('cajas/generar_pdf_qr/',
         ContenedorViewSet.as_view({'get': 'generar_pdf_qr'}),
         name='cajas-generar-pdf-qr'),
    # LISTADO DE CAJAS del mismo modal (cajas fisicas + cajas registradas como
    # Objeto, sin filtrar por categoria). Fuente unica: services/
    # qr_etiquetas_universo.construir_universo.
    path('cajas/etiquetas_qr/',
         ContenedorViewSet.as_view({'get': 'etiquetas_qr'}),
         name='cajas-etiquetas-qr'),
    # Captura PÚBLICA de decisiones remotas del dueño (puente del 403).
    # AllowAny: la única credencial es el token FIRMADO de un solo uso.
    path('public/objeto-remoto-decision/',
         ObjetoRemotoDecisionView.as_view(), name='objeto-remoto-decision'),
    # ESTADO ESTRUCTURADO DE UN QR ESCANEADO (trazabilidad de eliminados).
    # Lo consulta el escáner cuando la ficha ya no existe y devuelve
    # `status: 'eliminado'` con nombre_original / fecha_eliminacion /
    # eliminado_por (services/qr_eliminados.py).
    path('qr/', EstadoQrView.as_view(), name='qr-estado'),
    path('qr/estado/', EstadoQrView.as_view(), name='qr-estado-alias'),
    path('api-auth/', include('rest_framework.urls')),
]



