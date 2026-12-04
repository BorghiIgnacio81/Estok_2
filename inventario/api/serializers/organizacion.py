"""
Serializers de Organización Espacial (Ubicaciones y Contenedores).
"""

from uuid import UUID

from django.db.models import Count, Q
from rest_framework import serializers

from ...models import Ubicacion, Contenedor
from ...services.taxonomia_contenedor import (
    TIPO_CAJA,
    TIPO_MUEBLE_INMUEBLE,
    TIPOS,
    TIPOS_ANCLADOS,
    TIPOS_TRANSITO_INTERNO,
    es_anclado,
    es_caja_movil,
)
from ...services.transito_interno import esta_en_transito_interno
# Normalización ÚNICA de «Caja llena / lote en foto» (compartida con Objeto).
from ...services.caja_llena_lote import normalizar_caja_llena_lote
# Nombres canónicos del limbo de mudanza: fuente ÚNICA backend del concepto
# «espacio virtual» que el frontend nunca debe dibujar dentro de un plano.
from ...services.mudanza_service import NOMBRES_LIMBO

# Set normalizado (casefold) para clasificar el limbo sin repetir el cálculo.
_NOMBRES_LIMBO_NORMALIZADOS = {n.strip().casefold() for n in NOMBRES_LIMBO}


class FotoPortadaField(serializers.ImageField):
    """
    FOTO DE PORTADA del contenedor / mueble con BORRADO EXPLÍCITO.

    El multipart no puede transportar un `None` real: cuando el operador pulsa
    «🗑️ Eliminar foto» en el modal de edición, el frontend manda `foto=''`
    (o los alias `'null'` / `'eliminar'` / `'borrar'`). El `ImageField` de DRF
    rechazaría ese payload con HTTP 400 («The submitted data was not a file»)
    porque un string vacío no tiene `.name`.

    Interceptando `validate_empty_values` ANTES de la validación de archivo, el
    valor se traduce a `None`: Django limpia la columna y el serializer devuelve
    `foto: null`, así la portada desaparece de la ficha y del escaneo QR.
    """

    VALORES_BORRAR = frozenset({'', 'null', 'none', 'eliminar', 'borrar', 'quitar'})

    def validate_empty_values(self, data):
        if isinstance(data, str) and data.strip().lower() in self.VALORES_BORRAR:
            return (True, None)
        return super().validate_empty_values(data)


class UbicacionSerializer(serializers.ModelSerializer):
    objetos_count = serializers.SerializerMethodField()
    contenedores_count = serializers.SerializerMethodField()
    # ESPACIO VIRTUAL / DE SISTEMA: el limbo «En Tránsito» (o su alias histórico
    # «Zona de Mudanza») NO es una habitación física del plano. El frontend lo
    # usa para excluirlo del canvas y ofrecerlo como tarjeta externa.
    es_espacio_virtual = serializers.SerializerMethodField()
    # Jerarquía del Mapa Estok: división padre (sub-grilla de Nivel 1) → habitación
    parent_ubicacion = serializers.PrimaryKeyRelatedField(
        queryset=Ubicacion.objects.all(),
        required=False,
        allow_null=True,
    )
    parent_ubicacion_nombre = serializers.CharField(
        source='parent_ubicacion.nombre',
        read_only=True,
        default=None,
    )
    sububicaciones_count = serializers.SerializerMethodField()

    class Meta:
        model = Ubicacion
        fields = '__all__'
        read_only_fields = ['id', 'created_at', 'updated_at']

    def get_objetos_count(self, obj):
        """Cuenta solo objetos NO eliminados (excluye soft-delete)."""
        return obj.objetos.filter(deleted_at__isnull=True).count()

    def get_contenedores_count(self, obj):
        """
        Cantidad de ESPACIOS VISIBLES de esta ubicación (los BLOQUES del mapa).

        Antes contaba TODAS las filas de la base (`obj.contenedores.count()`),
        así que un cuarto con 3 bloques dibujados devolvía 5 cuando dos de sus
        espacios habían sido FUSIONADOS en «L» (mismo `fusion_grupo`) o cuando
        un mueble aportaba sub-divisiones internas.

        Ahora se cuentan los contenedores RAÍZ (los que ningún otro contenedor
        subsume) colapsando cada `fusion_grupo` a UN representante —exactamente
        la misma regla que `fusion_espacial.representantes_de_grupo()` y que el
        lienzo derecho—, en UNA sola query agregada.
        """
        raices = obj.contenedores.filter(parent_contenedor__isnull=True)
        agregado = raices.aggregate(
            sueltos=Count('id', filter=Q(fusion_grupo__isnull=True)),
            grupos=Count('fusion_grupo', filter=Q(fusion_grupo__isnull=False), distinct=True),
        )
        return (agregado['sueltos'] or 0) + (agregado['grupos'] or 0)

    def get_sububicaciones_count(self, obj):
        """Cuenta las habitaciones encastradas dentro de esta división."""
        return obj.sububicaciones.count()

    def get_es_espacio_virtual(self, obj):
        """True para el limbo de mudanza («En Tránsito» / «Zona de Mudanza»)."""
        nombre = (obj.nombre or '').strip().casefold()
        return nombre in _NOMBRES_LIMBO_NORMALIZADOS

    def validate_parent_ubicacion(self, value):
        """Aislamiento multi-tenant estricto: la división padre debe pertenecer
        al mismo Estok que la habitación (o al Estok activo vía X-Estok-Id)."""
        if value is None:
            return value
        instance = self.instance
        if instance is not None and instance.estok_id and value.estok_id != instance.estok_id:
            raise serializers.ValidationError("La división padre no pertenece al mismo Estok.")
        headers = getattr(self.context.get('request'), 'headers', {})
        estok_activo = headers.get('X-Estok-Id')
        if estok_activo and value.estok_id:
            try:
                estok_activo_uuid = UUID(str(estok_activo))
            except (TypeError, ValueError):
                return value
            if value.estok_id != estok_activo_uuid:
                raise serializers.ValidationError("La división padre no pertenece al Estok activo.")
        return value

    def validate_grid_filas_config(self, value):
        """Grilla asimétrica: arreglo de enteros 1..12 (una entrada por fila interna)."""
        if value is None:
            return value
        if not isinstance(value, list) or not value:
            raise serializers.ValidationError("grid_filas_config debe ser un arreglo no vacío.")
        if not all(isinstance(x, int) and 1 <= x <= 12 for x in value):
            raise serializers.ValidationError("grid_filas_config debe contener enteros entre 1 y 12.")
        return value


class ContenedorSerializer(serializers.ModelSerializer):
    ubicacion_nombre = serializers.CharField(source='ubicacion.nombre', read_only=True)
    qr_code_url = serializers.SerializerMethodField()
    objetos_count = serializers.SerializerMethodField()
    # Jerarquía: sub-contenedores (padre auto-referencial)
    parent_contenedor = serializers.PrimaryKeyRelatedField(
        queryset=Contenedor.objects.all(),
        required=False,
        allow_null=True,
    )
    # HERENCIA DINÁMICA DE NOMBRES (sin caché): el nombre del padre jamás se
    # denormaliza ni se lee de un valor estático viejo. Se resuelve EN CALIENTE
    # contra PostgreSQL vía la FK auto-referencial (self.parent_contenedor).
    parent_contenedor_nombre = serializers.SerializerMethodField()
    # Procedencia/ubicación ACTUAL de la pieza: si la caja/estante vive dentro
    # de otro contenedor, devuelve el nombre del PADRE en vivo; si es raíz, la
    # ubicación (habitación). Así, al renombrar el estante ("F2-C3" →
    # "estantería arriba derecha"), las cajas hijas reflejan el nuevo nombre de
    # forma instantánea en todo el sistema.
    procedencia_nombre = serializers.SerializerMethodField()
    subcontenedores_count = serializers.SerializerMethodField()
    # Campos de dimensiones y material (editable desde el frontend)
    largo = serializers.DecimalField(max_digits=8, decimal_places=2, required=False, allow_null=True)
    ancho = serializers.DecimalField(max_digits=8, decimal_places=2, required=False, allow_null=True)
    alto = serializers.DecimalField(max_digits=8, decimal_places=2, required=False, allow_null=True)
    # FOTO DE PORTADA del mueble/caja (la que se ve en la tarjeta, en la ficha
    # del detalle y al escanear el QR). Acepta el archivo multipart y el borrado
    # explícito (`foto=''`) desde el modal de edición.
    foto = FotoPortadaField(required=False, allow_null=True)
    material = serializers.CharField(required=False, allow_blank=True, allow_null=True)
    tipo_madera = serializers.CharField(required=False, allow_blank=True, allow_null=True)

    class Meta:
        model = Contenedor
        fields = '__all__'
        read_only_fields = ['id', 'created_at', 'updated_at', 'qr_code_image']

    def get_qr_code_url(self, obj):
        """Retorna la URL completa del código QR."""
        if obj.qr_code_image:
            request = self.context.get('request')
            if request:
                return request.build_absolute_uri(obj.qr_code_image.url)
            return obj.qr_code_image.url
        return None

    def get_parent_contenedor_nombre(self, obj):
        """
        Nombre del contenedor padre resuelto EN TIEMPO REAL.

        NUNCA lee un valor denormalizado/cacheado: consulta la FK
        `self.parent_contenedor` en PostgreSQL en cada serialización, de modo
        que un renombre del padre se refleja al instante en las cajas hijas.
        """
        return obj.parent_contenedor.nombre if obj.parent_contenedor_id else None

    def get_procedencia_nombre(self, obj):
        """
        Procedencia/ubicación actual de la pieza, resuelta en vivo.

        Regla de herencia dinámica: si el contenedor vive dentro de otro
        (caja dentro de un estante/mueble) devuelve el nombre del PADRE;
        si es raíz, devuelve la ubicación (habitación). Siempre consulta
        PostgreSQL, jamás un campo estático viejo.
        """
        if obj.parent_contenedor_id:
            return obj.parent_contenedor.nombre
        return obj.ubicacion.nombre if obj.ubicacion_id else None

    def get_objetos_count(self, obj):
        """
        Retorna la cantidad de objetos NO eliminados dentro del contenedor.

        Optimizado: en listados, el viewset anota `_objetos_activos_total` con
        un único COUNT agrupado (cero N+1). Fuera del listado, cae al conteo
        relacional clásico.
        """
        total = getattr(obj, '_objetos_activos_total', None)
        if total is not None:
            return total
        return obj.objetos.filter(deleted_at__isnull=True).count()

    def get_subcontenedores_count(self, obj):
        """
        Retorna la cantidad de sub-contenedores directos dentro de este contenedor.

        Optimizado: en listados usa la anotación `_subcontenedores_total`
        (COUNT agrupado, cero N+1). Fuera del listado, cae al conteo clásico.
        """
        total = getattr(obj, '_subcontenedores_total', None)
        if total is not None:
            return total
        return obj.subcontenedores.count()

    def validate(self, attrs):
        """
        BLINDAJE DE INTEGRIDAD TAXONOMICA (5 tipos estrictos de inventario).

        Una CAJA movil (`tipo='CAJA'` y `es_inmueble=False`) es un contenedor
        pequeno de objetos: el Drop / endpoint de traslado NUNCA puede alterar su
        tipo ni su flag `es_inmueble` para convertirla en un espacio FIJO del
        plano (mueble inmueble). Si el payload intenta ese cambio reverso, la
        operacion se rechaza con HTTP 400 en vez de corromper el registro y
        descalzar sus objetos internos.

        REGLA DE FISICA (anclaje): los tipos CONJUNTO (estructura interna del
        mueble) y MUEBLE_INMUEBLE (mueble fijo del cuarto) estan ANCLADOS a su
        cuarto de origen: no pueden convertirse a un tipo movible ni arrastrarse
        a otro contenedor por PUT. El criterio unico vive en
        `services.taxonomia_contenedor.es_anclado`.

        EXCLUSIVIDAD DE DIVISIONES: las divisiones/estantes internos de un
        mueble son exclusivos de ese mueble. Por eso una CAJA movil jamas se
        escribe como una division mas de su cuadricula: el endpoint de
        actualizacion de almacenamiento descarta sus coordenadas de casillero
        (`parent_grid_row/col`) y la registra unicamente como CONTENIDO hijo
        dentro de la division/estante seleccionado. El criterio taxonomico vive
        en un unico lugar: `services.taxonomia_contenedor.es_caja_movil`.

        «EN TRANSITO INTERNO» (evento onDrop): una CAJA u OBJETO soltado dentro
        de un mueble anfitrion CON sub-divisiones internas, sin estante
        concreto, queda marcado con `en_transito_interno=True`.
        """
        instancia = self.instance
        tipo_nuevo = attrs.get('tipo')

        # 1) Whitelist estricta de los 5 tipos fisicos.
        if tipo_nuevo is not None and tipo_nuevo not in TIPOS:
            raise serializers.ValidationError({
                'tipo': "Tipo invalido. Valores admitidos: %s." % ', '.join(TIPOS),
            })

        # 2) Una CAJA movil es inmutable: nunca se vuelve espacio fijo.
        if instancia is not None and es_caja_movil(instancia):
            if attrs.get('es_inmueble') is True:
                raise serializers.ValidationError({
                    'es_inmueble': (
                        "Integridad de tipo: una caja movil (tipo='CAJA') no puede "
                        "convertirse en mueble inmueble (es_inmueble=True). Cree un "
                        "mueble nuevo si necesita un espacio fijo del plano."
                    ),
                })
            if tipo_nuevo and tipo_nuevo != TIPO_CAJA:
                raise serializers.ValidationError({
                    'tipo': (
                        "Integridad de tipo: el tipo de una caja movil (tipo='CAJA') "
                        "es inmutable y no puede pasar a '%s'." % tipo_nuevo
                    ),
                })

        # 3) Regla de fisica: el tipo MUEBLE_INMUEBLE fuerza es_inmueble=True.
        if tipo_nuevo == TIPO_MUEBLE_INMUEBLE:
            attrs['es_inmueble'] = True

        # 4) Anclaje: un elemento anclado no se desancla ni cambia de cuarto.
        if instancia is not None and es_anclado(instancia):
            if tipo_nuevo and tipo_nuevo not in TIPOS_ANCLADOS:
                raise serializers.ValidationError({
                    'tipo': (
                        "Integridad de fisica: '%s' esta ANCLADO a su cuarto de "
                        "origen y no puede pasar a un tipo movible." % instancia.tipo
                    ),
                })
            if (
                'parent_contenedor' in attrs
                and attrs.get('parent_contenedor') != instancia.parent_contenedor
            ):
                raise serializers.ValidationError({
                    'parent_contenedor': (
                        "Integridad de fisica: un elemento anclado ('%s') no puede "
                        "arrastrarse fuera de su cuarto de origen." % instancia.tipo
                    ),
                })

        # 5) Estado «En Transito Interno» derivado del Drop.
        self._resolver_transito_interno(instancia, attrs)
        # 6) Herencia fisica de la HABITACION al guardar DENTRO de un espacio.
        self._heredar_ubicacion_del_padre(attrs)
        return attrs

    def _heredar_ubicacion_del_padre(self, attrs):
        """
        HERENCIA FISICA DE LA HABITACION (Drop de una caja dentro de un espacio).

        Un elemento que vive DENTRO de un contenedor comparte SIEMPRE su
        habitacion: no puede estar «dentro del Ropero Empotrado» y a la vez
        seguir apuntando a la habitacion virtual «En Transito» del limbo de
        mudanza. Cuando el payload mueve la jerarquia (`parent_contenedor`), la
        `ubicacion` se re-ancla a la del PADRE en la MISMA transaccion, de modo
        que el elemento queda con su ubicacion ASIGNADA aunque venia del limbo.

        Solo actua con un padre real: al desvincular la pieza (`parent_contenedor
        = null`) la ubicacion enviada por el cliente se respeta tal cual.
        """
        if 'parent_contenedor' not in attrs:
            return
        padre = attrs.get('parent_contenedor')
        if padre is None or getattr(padre, 'pk', None) is None:
            return
        ubicacion_padre = getattr(padre, 'ubicacion', None)
        if ubicacion_padre is None:
            return
        attrs['ubicacion'] = ubicacion_padre

    def _resolver_transito_interno(self, instancia, attrs):
        """
        Deriva el flag `en_transito_interno` del Drop sobre un mueble anfitrion.

        Se recalcula UNICAMENTE cuando el payload toca la jerarquia
        (`parent_contenedor`) o las coordenadas del casillero
        (`parent_grid_row/col`), para no borrar un estado vigente en un PUT
        parcial que solo renombra la pieza. Solo aplica a CAJA y OBJETO: una
        sub-division (CONJUNTO) no es un elemento pendiente de ubicacion fina.

        DECLARACION EXPLICITA DEL CLIENTE («asignado»): cuando el lienzo de
        Almacenamiento suelta una caja DENTRO de un espacio concreto del mapa,
        la peticion viaja con `en_transito_interno = False` (ver
        frontend/src/lib/dropTarjetasLienzo.ts). Esa intencion MANDA sobre la
        heuristica: el operador ya confirmo la ubicacion, asi que la pieza sale
        del limbo «En Transito» y queda ASIGNADA a ese espacio.
        """
        claves = ('parent_contenedor', 'parent_grid_row', 'parent_grid_col')
        if not any(clave in attrs for clave in claves):
            return

        # Confirmacion explicita de ubicacion: se respeta el False del cliente.
        if attrs.get('en_transito_interno') is False:
            return

        tipo_efectivo = attrs.get('tipo') or getattr(instancia, 'tipo', None)
        if tipo_efectivo not in TIPOS_TRANSITO_INTERNO:
            attrs['en_transito_interno'] = False
            return

        destino = attrs.get('parent_contenedor') or (
            instancia.parent_contenedor if instancia is not None else None
        )
        fila = attrs.get(
            'parent_grid_row',
            instancia.parent_grid_row if instancia is not None else None,
        )
        col = attrs.get(
            'parent_grid_col',
            instancia.parent_grid_col if instancia is not None else None,
        )
        attrs['en_transito_interno'] = esta_en_transito_interno(destino, fila, col)

    def validate(self, attrs):
        """
        CAJA LLENA / LOTE EN FOTO: la cantidad estimada sólo tiene sentido con
        `esta_llena=True`. Al destildar la caja se limpia a null y el 0 se
        normaliza a null (el badge del frontend sólo lee cantidades > 0).

        La regla vive en `services.caja_llena_lote` (fuente ÚNICA, compartida
        con `ObjetoCreateSerializer` para las cajas registradas como Objeto).
        """
        return normalizar_caja_llena_lote(attrs, self.instance)

    def create(self, validated_data):
        """
        Alta de Contenedor con TAXONOMÍA AUTOMÁTICA.

        El `tipo` (CONJUNTO/MUEBLE_INMUEBLE/MUEBLE_MOVIL/CAJA/OBJETO) se infiere
        en `Contenedor.save()` desde `inventario.services.taxonomia_contenedor`
        según el contexto real de creación (es_inmueble, parent_contenedor,
        coordenadas de la grilla y rótulo del modal/botonera). Si el cliente
        envía `tipo` explícito se respeta: la bandera `_tipo_explicito` le
        indica al modelo que no sobrescriba el valor recibido.
        """
        instance = Contenedor(**validated_data)
        datos_iniciales = getattr(self, 'initial_data', None) or {}
        if 'tipo' in datos_iniciales:
            instance._tipo_explicito = True
        instance.save()
        # REGLA DE NEGOCIO «ESPACIO ÚNICO»: una CAJA nace marcada por defecto como
        # bloque monolítico (lista para recibir objetos de forma DIRECTA, sin caer
        # en «En Tránsito Interno»). Se respeta el valor cuando el cliente lo envía
        # explícitamente, lo que permite DESTILDARLO para dividir la caja.
        if instance.tipo == TIPO_CAJA and 'espacio_unico' not in datos_iniciales:
            instance.espacio_unico = True
            instance.save(update_fields=['espacio_unico'])
        return instance
