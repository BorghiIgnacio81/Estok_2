"""
Acciones especializadas del `ContenedorViewSet` (mixin).

Agrupa los `@action` de Contenedor: motor de fusión de espacios en «L»
(`fusionar` / `separar` / `grupo`), árbol jerárquico de inventario (`arbol`) y el
ciclo de vida del código QR (`qr_code` / `regenerar_qr` / `escanear`). Se
compone con `ContenedorViewSet` en `contenedores.py`.
"""

import logging

from django.db import transaction
from rest_framework import status
from rest_framework.decorators import action
from rest_framework.response import Response

from ....models import Contenedor, Estok, Objeto
from ...serializers import ObjetoListSerializer, PropiedadesObjetoEspacioSerializer
from ....services.qr_service import QRService
from ....services.qr_eliminados import estado_qr_eliminado
from ....services.mudanza_service import asegurar_ubicacion_limbo
from ....services.arbol_inventario_service import construir_arbol_estok
from ....services.objeto_espacio import (
    datos_propiedades_objeto,
    guardar_propiedades_objeto as guardar_propiedades_espacio,
    obtener_objeto_espejo,
    propiedades_desde_payload,
)
from ..fusion_espacial import editar_grupo, fusionar_espacios, separar_espacios
from .objeto_espacio_put import aplicar_propiedades_objeto

logger = logging.getLogger(__name__)


def _propagar_ubicacion_limbo(contenedor, limbo, vistos=None):
    """
    Propaga la habitación limbo a TODO el subárbol interno de la pieza.

    Un contenedor que viaja al limbo arrastra su contenido: las sub-cajas
    heredan la ubicación del padre (misma regla que `reparar_caja_descalzada` y
    la mudanza inter-Estok). Las que todavía declaran el cuarto de origen se
    re-anclan al limbo para que el árbol quede coherente y ninguna quede
    inalcanzable desde el plano. `vistos` corta cualquier ciclo jerárquico.
    """
    vistos = vistos if vistos is not None else set()
    if contenedor.id in vistos:
        return
    vistos.add(contenedor.id)
    for sub in Contenedor.objects.filter(parent_contenedor=contenedor):
        if sub.ubicacion_id != limbo.id:
            sub.ubicacion = limbo
            sub.save(update_fields=['ubicacion', 'updated_at'])
        _propagar_ubicacion_limbo(sub, limbo, vistos)


class AccionesContenedorMixin:
    # =====================================================================
    # MOTOR DE FUSIÓN DE ESPACIOS EN "L" (muebles/estantes) - misma lógica
    # genérica que Ubicación: permite unificar dos o más Contenedores en un
    # único rectángulo elástico con geometría irregular (fusion_grupo).
    # =====================================================================

    @action(detail=True, methods=['post'], url_path='fusionar')
    def fusionar(self, request, pk=None):
        """POST /api/contenedores/{id}/fusionar/ con {ubicacion_ids: [uuid, ...]}."""
        base = self.get_object()
        return Response(
            fusionar_espacios(
                Contenedor, base, request.data.get('ubicacion_ids') or [],
                lambda c: c.ubicacion.estok_id if c.ubicacion_id else None,
            )
        )

    @action(detail=True, methods=['post'], url_path='separar')
    def separar(self, request, pk=None):
        """POST /api/contenedores/{id}/separar/ → libera el grupo de fusión."""
        base = self.get_object()
        return Response(separar_espacios(Contenedor, base))

    @action(detail=True, methods=['put', 'patch'], url_path='grupo')
    def grupo(self, request, pk=None):
        """PUT /api/contenedores/{id}/grupo/ → nombre/geometría de todas las partes."""
        base = self.get_object()
        return Response(
            editar_grupo(
                Contenedor, base,
                request.data.get('nombre'), request.data.get('partes'),
            )
        )

    @action(detail=False, methods=['get'])
    def arbol(self, request):
        """
        ÁRBOL JERÁRQUICO DE INVENTARIO (listado de objetos en cascada).

        GET /api/contenedores/arbol/
          ?categoria=<uuid> & decision=vender|conservar|tirar|sin_decision
          & publicado_ml=publicado|no_publicado & search=<texto>

        Retorna SOLO la taxonomía válida del inventario con filtros ORM
        estrictos por tipo: `cajas` (tipo='CAJA', SECCIÓN 1), `estructuras`
        (muebles tipo='MUEBLE_MOVIL' mudables, SECCIÓN 3) y los objetos
        sueltos/sin ubicación en `sueltos` (SECCIÓN 2). `objetos_en_contenedor`
        es la LISTA PLANA de los ítems que viven dentro de un contenedor (con
        su `contenedor_etiqueta`), para que ninguna tarjeta quede oculta al
        quitar los filtros o al filtrar por categoría. `muebles_objetos` son
        los OBJETOS de categoría «Muebles» que NO son cajas
        (`es_contenedor=False`): se pintan en la sección «🗄 Muebles y
        Estructuras Móviles», nunca en la bandeja de sueltos. Los
        `tipo='CONJUNTO'` (estructura interna del mueble) y los
        `tipo='MUEBLE_INMUEBLE'` (fijos) quedan estrictamente EXCLUIDOS de toda
        consulta y renderizado.

        Consulta optimizada para PostgreSQL: 1 query de contenedores
        (select_related) + 1 query de objetos (select_related + prefetch de
        fotos). Cero N+1; los árboles y agrupaciones se resuelven en memoria.
        """
        estok_id = (
            request.headers.get('X-Estok-Id')
            or request.query_params.get('estok_id')
        )
        if not estok_id:
            return Response({
                'estructuras': [],
                'cajas': [],
                'sueltos': [],
                'objetos_en_contenedor': [],
                'muebles_objetos': [],
                'filtros_activos': False,
                'resumen': {
                    'contenedores': 0,
                    'objetos_ubicados': 0,
                    'objetos_sueltos': 0,
                },
            })

        payload = construir_arbol_estok(
            estok_id,
            request=request,
            categoria=request.query_params.get('categoria') or None,
            decision=request.query_params.get('decision') or None,
            publicado_ml=request.query_params.get('publicado_ml') or None,
            search=(request.query_params.get('search') or '').strip() or None,
        )
        return Response(payload)

    # =====================================================================
    # PROPIEDADES DE OBJETO DEL ESPACIO (duality Contenedor ⇄ Objeto)
    # ---------------------------------------------------------------------
    # El panel del editor de espacios despliega estos campos cuando el
    # operador tilda «🎒 Declarar como Mueble / Objeto». Se persisten en el
    # Objeto ESPEJO de la pieza (nunca en una copia nueva) y se precargan al
    # abrir el espacio. Reglas de dominio en services/objeto_espacio.py.
    # =====================================================================

    @action(detail=True, methods=['get'], url_path='propiedades_objeto')
    def propiedades_objeto(self, request, pk=None):
        """GET: propiedades del Objeto espejo + `existe` (false si aún no hay)."""
        contenedor = self.get_object()
        objeto = obtener_objeto_espejo(contenedor, incluir_categoria_nula=False)
        return Response(datos_propiedades_objeto(contenedor, objeto))

    @action(detail=True, methods=['put', 'patch'], url_path='guardar_propiedades_objeto')
    def guardar_propiedades_objeto(self, request, pk=None):
        """
        PUT/PATCH parcial de TODAS las propiedades del espacio declarado como
        objeto: Dueño, Categoría, Estado, Valor, Notas/Descripción, campos
        patrimoniales y fotos (multipart: galería o cámara).
        """
        contenedor = self.get_object()
        # Normaliza el payload (JSON o multipart) con la MISMA frontera que el
        # PUT unificado: vacíos de FK/numéricos → None y fotos → lista.
        datos = propiedades_desde_payload(request.data, prefijo='')
        serializer = PropiedadesObjetoEspacioSerializer(
            data=datos,
            context={'request': request, 'contenedor': contenedor},
        )
        serializer.is_valid(raise_exception=True)
        objeto = guardar_propiedades_espacio(
            contenedor, serializer.validated_data,
        )
        return Response(datos_propiedades_objeto(contenedor, objeto))

    def aplicar_propiedades_objeto_del_put(self, contenedor):
        """
        Persiste el bloque de objeto PREFIJADO (`objeto_*`) del PUT unificado
        del espacio. La regla compartida con la edición de ubicaciones vive en
        `objeto_espacio_put.aplicar_propiedades_objeto`.
        """
        return aplicar_propiedades_objeto(contenedor, self.request)

    # =====================================================================
    # «🚚 PONER CAJA EN TRÁNSITO» (limbo de mudanza del Estok activo)
    # ---------------------------------------------------------------------
    # Saca la pieza (caja / mueble móvil) de su espacio actual y la deja como
    # RAÍZ SUELTA dentro de la habitación limbo «En Tránsito» del inquilinato:
    #   · `parent_contenedor = None` y casillero liberado (deja de colgar de un
    #     mueble o de un estante del plano),
    #   · `ubicacion` = limbo (Contenedor.ubicacion es NOT NULL, por eso el
    #     operador NUNCA puede quedar con una caja sin espacio: el limbo es el
    #     espacio virtual de recuperación que la canasta lista como «suelta»),
    #   · todo su contenido interno viaja intacto (se propaga la ubicación al
    #     subárbol, igual que la mudanza).
    # Desde ahí el operador la reubica arrastrándola desde «🧺 Elementos por
    # ubicar» al plano nuevo. Idempotente: si ya está en el limbo y suelta,
    # devuelve `ya_en_transito = True` sin escribir nada.
    # =====================================================================

    @action(detail=True, methods=['post'], url_path='en_transito')
    def en_transito(self, request, pk=None):
        """POST /api/contenedores/{id}/en_transito/ → caja al limbo de mudanza."""
        contenedor = self.get_object()

        if contenedor.es_inmueble:
            return Response(
                {'detail': 'Este mueble es inmueble fijo del espacio: no puede '
                           'ponerse en tránsito.'},
                status=status.HTTP_400_BAD_REQUEST,
            )

        estok = contenedor.ubicacion.estok if contenedor.ubicacion_id else None
        if estok is None:
            estok_id = (
                request.headers.get('X-Estok-Id')
                or request.query_params.get('estok_id')
            )
            estok = Estok.objects.filter(pk=estok_id).first() if estok_id else None
        if estok is None:
            return Response(
                {'detail': 'No se pudo resolver el Estok activo de la pieza.'},
                status=status.HTTP_400_BAD_REQUEST,
            )

        limbo = asegurar_ubicacion_limbo(estok)
        ya_en_limbo = (
            contenedor.ubicacion_id == limbo.id
            and contenedor.parent_contenedor_id is None
            and contenedor.parent_grid_row is None
            and contenedor.parent_grid_col is None
        )
        if not ya_en_limbo:
            with transaction.atomic():
                contenedor.ubicacion = limbo
                contenedor.parent_contenedor = None
                contenedor.parent_grid_row = None
                contenedor.parent_grid_col = None
                # «EN TRÁNSITO INTERNO» se APAGA: ese flag describe una pieza
                # pendiente de estante fino DENTRO de un mueble. Al irse al limbo
                # de mudanza esa figura ya no aplica y el estado de tránsito lo
                # declara la habitación virtual, no el flag (regla de estado
                # única: parent_contenedor = NULL + ubicación = limbo).
                contenedor.en_transito_interno = False
                contenedor.save(update_fields=[
                    'ubicacion', 'parent_contenedor', 'parent_grid_row',
                    'parent_grid_col', 'en_transito_interno', 'updated_at',
                ])
                _propagar_ubicacion_limbo(contenedor, limbo)

        return Response({
            'mensaje': (
                f'«{contenedor.nombre}» ya estaba en «{limbo.nombre}».'
                if ya_en_limbo else
                f'🚚 «{contenedor.nombre}» quedó en «{limbo.nombre}»: '
                'reubicala desde «Elementos por ubicar».'
            ),
            'contenedor_id': str(contenedor.id),
            'contenedor_nombre': contenedor.nombre,
            'ubicacion_limbo_id': str(limbo.id),
            'ubicacion_limbo_nombre': limbo.nombre,
            'ya_en_transito': bool(ya_en_limbo),
        })

    @action(detail=True, methods=['get'])
    def qr_code(self, request, pk=None):
        """
        Obtiene la URL del codigo QR del contenedor.
        """
        contenedor = self.get_object()
        qr_service = QRService()
        qr_url = qr_service.obtener_qr_url(contenedor)
        return Response({
            "contenedor_id": str(contenedor.id),
            "contenedor_nombre": contenedor.nombre,
            "qr_code_url": qr_url,
            "objetos_count": contenedor.objetos.count(),
        })

    @action(detail=True, methods=['post'])
    def regenerar_qr(self, request, pk=None):
        """
        Regenera el codigo QR del contenedor.
        """
        contenedor = self.get_object()
        qr_service = QRService()
        qr_path = qr_service.regenerar_qr(str(contenedor.id), contenedor.nombre)
        if qr_path:
            contenedor.qr_code_image = qr_path
            contenedor.save(update_fields=['qr_code_image'])
            return Response({
                "mensaje": "QR regenerado correctamente",
                "qr_code_url": qr_service.obtener_qr_url(contenedor),
            })
        return Response(
            {"error": "Error al regenerar el QR"},
            status=status.HTTP_500_INTERNAL_SERVER_ERROR
        )

    @action(detail=False, methods=['get'])
    def escanear(self, request):
        """
        Endpoint para escanear un QR de contenedor.
        Recibe el ID del contenedor (desde el QR escaneado) y
        retorna los objetos dentro de ese contenedor.

        TRAZABILIDAD: si el contenedor ya NO existe pero su QR figura en el
        historial de eliminados, responde 200 con el estado estructurado
        `status: 'eliminado'` (nombre_original / fecha_eliminacion /
        eliminado_por) en lugar del genérico «no se encontró». La etiqueta
        puede seguir pegada en la caja física.
        """
        qr_data = request.query_params.get('qr_data')
        contenedor_id = request.query_params.get('contenedor_id')

        if qr_data:
            contenedor_id = QRService.decode_qr_data(qr_data)

        if not contenedor_id:
            return Response(
                {"error": "Debes proporcionar 'qr_data' o 'contenedor_id'"},
                status=status.HTTP_400_BAD_REQUEST
            )

        contenedor = Contenedor.objects.filter(id=contenedor_id).select_related('ubicacion').first()
        if contenedor is None:
            eliminado = estado_qr_eliminado(contenedor_id)
            if eliminado is not None:
                return Response(eliminado)
            return Response(
                {"status": "no_encontrado", "entidad_id": str(contenedor_id)},
                status=status.HTTP_404_NOT_FOUND,
            )

        try:
            objetos = Objeto.objects.filter(
                contenedor=contenedor,
                deleted_at__isnull=True
            ).select_related('ubicacion')

            serializer = ObjetoListSerializer(objetos, many=True, context={'request': request})

            return Response({
                "status": "activo",
                "contenedor": {
                    "id": str(contenedor.id),
                    "nombre": contenedor.nombre,
                    "ubicacion": contenedor.ubicacion.nombre,
                    "qr_code_url": QRService().obtener_qr_url(contenedor),
                },
                "objetos": serializer.data,
                "total_objetos": len(serializer.data),
            })

        except Exception as e:
            logger.error("Error al escanear QR: %s", e)
            return Response(
                {"error": f"Error al procesar el QR: {str(e)}"},
                status=status.HTTP_400_BAD_REQUEST
            )
