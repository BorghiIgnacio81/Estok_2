"""
Serializers de Objetos — Taxonomía unificada.

Objeto es la ÚNICA entidad de inventario. La clasificación se hace
exclusivamente a través de la FK `categoria` (las 11 categorías oficiales
de Mercado Libre). Ya NO existen subclases multi-tabla (LibroRevista,
Tecnologia, MuebleArte, Ropa) ni el campo `tipo`.

Todos los campos que antes vivían en las subclases (isbn_issn, marca,
material, tamano, etc.) son ahora campos directos del modelo Objeto.
"""

import logging

from rest_framework import serializers
from rest_framework.exceptions import PermissionDenied

from ...models import Objeto
from ...services import decisiones_service
from ...services.clasificacion_contenedor_objeto import declara_contenedor
from ...services.categorias_clasificacion import normalizar_nombre_categoria
from ...services.transito_interno import esta_en_transito_interno
# Normalización ÚNICA de «Caja llena / lote en foto» (compartida con Contenedor).
from ...services.caja_llena_lote import normalizar_caja_llena_lote
from ...services.ubicacion_objeto import (
    TEXTO_CONTENEDOR_AUSENTE,
    etiqueta_ubicacion_objeto,
    nombre_contenedor_objeto,
    ruta_jerarquica_objeto,
)
from ..exceptions import DecisionDerivadaAVotacion


logger = logging.getLogger(__name__)


def _ruta_ubicacion(obj) -> str:
    """
    RUTA FÍSICA legible del objeto: «Habitación · Mueble · Caja».

    La JERARQUÍA DE FALLBACK (contenedor → espacio lógico → ubicación → aviso
    final «Contenedor ausente») vive en `services/ubicacion_objeto.py`, fuente
    única compartida con las propiedades del modelo `Objeto`. Este wrapper sólo
    conserva el nombre histórico usado por los serializers.
    """
    return etiqueta_ubicacion_objeto(obj)


def _nombre_contenedor(obj) -> str:
    """
    Nombre del contenedor/espacio resuelto con fallback (nunca None).

    Si el objeto no tiene `contenedor` pero sí una ubicación (o un Objeto
    contenedor), devuelve ESE nombre; sólo cae en «Contenedor ausente» cuando
    no hay ninguna referencia espacial.
    """
    return nombre_contenedor_objeto(obj) or TEXTO_CONTENEDOR_AUSENTE


class ObjetoListSerializer(serializers.ModelSerializer):
    """
    Serializer ligero para listar objetos (sin carga pesada).
    """
    foto_principal = serializers.SerializerMethodField()
    ubicacion_nombre = serializers.CharField(source='ubicacion.nombre', read_only=True, default=None)
    # JERARQUÍA DE FALLBACK: contenedor → espacio lógico → ubicación → aviso.
    # Nunca devuelve None en el caso «todo nulo» (devuelve «Contenedor ausente»).
    contenedor_nombre = serializers.SerializerMethodField()
    # RUTA COMPLETA de la ubicación (nunca None si el objeto está ubicado).
    ubicacion_display = serializers.SerializerMethodField()
    categoria_nombre = serializers.CharField(source='categoria.nombre', read_only=True, default=None)
    # NOMBRE NORMALIZADO de la categoría (minúsculas, sin tildes: «Muebles y
    # Estructuras Móviles» → «muebles y estructuras moviles»). Es el «slug»
    # lógico del catálogo (la tabla Categoria no tiene campo slug) y permite
    # que el cliente clasifique los ítems sin depender de coincidencias
    # exactas ni caer en un fallback genérico. `categoria` (PK) y
    # `categoria_nombre` (texto original) viajan SIEMPRE; ambos quedan en null
    # únicamente cuando el Objeto no tiene categoría asignada.
    categoria_slug = serializers.SerializerMethodField()
    # Familia de atributos técnicos de la categoría (libro | tecnologia |
    # mueble_arte | ropa): el frontend la usa para la ficha técnica y para
    # mostrar Talla/Tamaño sin depender del nombre de la categoría.
    categoria_subtipo = serializers.CharField(
        source='categoria.subtipo', read_only=True, default=None,
    )
    objeto_padre_nombre = serializers.CharField(source='objeto_padre.nombre', read_only=True, default=None)
    # MARCA DE DUALIDAD (Contenedor ⇄ Objeto): el árbol de la pestaña Objetos la
    # usa para excluir el espejo del contenido del propio espacio, incluso si el
    # operador le asignó una Categoría (que antes lo hacía indistinguible).
    es_espejo_contenedor = serializers.SerializerMethodField()
    # CONTENEDOR FÍSICO DE LA CAJA: UUID del `Contenedor` (tipo CAJA) que
    # materializa a un Objeto declarado caja/contenedor. Es la FK que reciben los
    # destinos de Drag & Drop, así que el cliente puede enlazar la tarjeta del
    # objeto con su espacio real (`services/contenedor_de_caja_objeto`).
    contenedor_caja = serializers.SerializerMethodField()

    class Meta:
        model = Objeto
        fields = [
            'id', 'nombre', 'estado_conservacion',
            'valor_estimado', 'color', 'foto_principal',
            'ubicacion_nombre', 'contenedor_nombre', 'ubicacion_display',
            'parent_grid_row', 'parent_grid_col',
            'categoria', 'categoria_nombre', 'categoria_slug', 'categoria_subtipo',
            'es_contenedor', 'objeto_padre', 'objeto_padre_nombre',
            # CAJA LLENA / LOTE EN FOTO: alimenta el badge de las tarjetas de
            # la SECCIÓN 1 («Caja llena (~40 objetos)», «Lote foto», etc.).
            'esta_llena', 'cantidad_objetos_lote',
            'estado_carga', 'fecha_registro', 'deleted_at',
            # DESCRIPCIÓN / NOTAS y ÚLTIMA ACTUALIZACIÓN: la tarjeta «Hero
            # Card» del modo «🎬 Slide Show» de /objetos muestra toda la
            # información registrada del objeto (notas, fechas de registro y
            # de actualización) sin pedir el detalle por objeto (cero N+1).
            # Son campos de texto/fecha livianos y aditivos: ningún consumidor
            # previo del serializer cambia su contrato.
            'descripcion', 'updated_at',
            'owner_action', 'en_transito_interno', 'es_espejo_contenedor',
            # Contenedor físico de la caja declarada (id del `Contenedor` CAJA).
            'contenedor_caja',
            # IDs espaciales para el árbol de la Mudanza Inter-Estok
            'estok', 'ubicacion', 'contenedor',
        ]

    def get_es_espejo_contenedor(self, obj):
        """True si el Objeto es el espejo de dualidad de un Contenedor."""
        especificaciones = obj.especificaciones or {}
        return bool(especificaciones.get('es_espejo_contenedor'))

    def get_contenedor_caja(self, obj):
        """
        UUID del Contenedor (tipo CAJA) que materializa al Objeto-caja, o None.

        Sólo devuelve el id cuando la marca de dualidad de caja está presente
        (`especificaciones.caja_contenedor`): una caja legacy que todavía no fue
        convertida no expone el `contenedor` padre como si fuera su propio
        espacio físico. La conversión se ejecuta al guardar (señal post_save) y
        para el padrón histórico con
        `manage.py convertir_cajas_a_contenedor --apply`.
        """
        especificaciones = obj.especificaciones or {}
        return especificaciones.get('caja_contenedor')

    def get_categoria_slug(self, obj):
        """
        Nombre de la categoría normalizado (o None si el Objeto no tiene).

        Fuente ÚNICA de la normalización: `services/categorias_clasificacion`
        (la misma que usa el agrupamiento del listado `/objetos`), para que
        backend y cliente clasifiquen con el MISMO criterio.
        """
        categoria = getattr(obj, 'categoria', None)
        nombre = getattr(categoria, 'nombre', None) if categoria is not None else None
        return normalizar_nombre_categoria(nombre) or None

    def get_contenedor_nombre(self, obj):
        """Contenedor/espacio/ubicación con fallback (nunca None)."""
        return _nombre_contenedor(obj)

    def get_ubicacion_display(self, obj):
        """Ruta física completa: «Habitación · Mueble · Caja» (o el aviso final)."""
        return _ruta_ubicacion(obj)

    def get_foto_principal(self, obj):
        """
        Obtiene la URL de la foto principal si existe.

        Optimizado para cero N+1: consume la caché de `prefetch_related('fotos')`
        (presente en el listado y en el árbol jerárquico). Sin caché, resuelve
        con una única consulta, igual que el comportamiento previo.
        """
        fotos = list(obj.fotos.all())
        if not fotos:
            return None
        principal = next((f for f in fotos if f.es_principal), None)
        foto = principal or fotos[0]
        return foto.imagen.url


class ObjetoDetailSerializer(serializers.ModelSerializer):
    """
    Serializer detallado de un Objeto.
    Incluye los campos específicos migrados (antes subclases) agrupados
    en `datos_especificos` para mantener la compatibilidad con el frontend.
    """
    ubicacion_nombre = serializers.CharField(source='ubicacion.nombre', read_only=True, default=None)
    # JERARQUÍA DE FALLBACK idéntica al listado (contenedor → espacio → ubicación).
    contenedor_nombre = serializers.SerializerMethodField()
    # RUTA COMPLETA de la ubicación (fix «ubicación en None» al salvar en un
    # espacio base): el detalle del objeto la expone igual que el listado.
    ubicacion_display = serializers.SerializerMethodField()
    # RUTA JERÁRQUICA COMPLETA (propiedad raíz → sub-estante final): la ficha del
    # objeto dibuja las migas de pan con esta cadena, no con el padre directo.
    ruta_jerarquica = serializers.SerializerMethodField()
    categoria_nombre = serializers.CharField(source='categoria.nombre', read_only=True, default=None)
    categoria_subtipo = serializers.CharField(
        source='categoria.subtipo', read_only=True, default=None,
    )
    objeto_padre_nombre = serializers.CharField(source='objeto_padre.nombre', read_only=True, default=None)
    dueno_original_nombre = serializers.SerializerMethodField()
    beneficiario_nombre = serializers.SerializerMethodField()
    fotos = serializers.SerializerMethodField()
    datos_especificos = serializers.SerializerMethodField()
    historial_precios = serializers.SerializerMethodField()
    total_objetos_contenidos = serializers.SerializerMethodField()
    distribucion_por_categorias = serializers.SerializerMethodField()
    # ESTADO REAL de la publicación en Mercado Libre (active / paused / closed)
    # para la ficha del objeto: la verificación en vivo la dispara la página con
    # POST /api/mercadolibre/sincronizar_estados/ (objeto_id).
    publicacion_ml = serializers.SerializerMethodField()

    class Meta:
        model = Objeto
        fields = '__all__'

    def _ocultar_nombre_si_borghi(self, request, user):
        """
        REGLA DE PRIVACIDAD (SOLO para SoledadMartinez):
        Si el usuario que CONSULTA es SoledadMartinez, y el usuario
        consultado tiene apellido "Borghi" o nombre "Ignacio",
        se oculta completamente mostrando "Yamza" en lugar del nombre real.
        Para cualquier otro usuario, se muestra el nombre real.
        """
        if request and request.user.username == 'SoledadMartinez':
            if user.username == 'ygumy44':
                return 'Yamza'
            if user.last_name and 'Borghi' in user.last_name:
                return 'Yamza'
            if user.first_name and 'Ignacio' in user.first_name:
                return 'Yamza'
        return None

    def get_ubicacion_display(self, obj):
        """Ruta física completa: «Habitación · Mueble · Caja» (o el aviso final)."""
        return _ruta_ubicacion(obj)

    def get_ruta_jerarquica(self, obj):
        """
        RUTA JERÁRQUICA COMPLETA como migas de pan (propiedad raíz → sub-estante).

        Misma fuente única que el listado
        (`services/ubicacion_objeto.ruta_jerarquica_objeto`): la ficha muestra
        «Casa Federación → Habitación Frente → Ropero Empotrado → Espacio 4 →
        Estante 1» en lugar de sólo el nombre del contenedor padre directo.
        """
        return ruta_jerarquica_objeto(obj)

    def get_contenedor_nombre(self, obj):
        """Contenedor/espacio/ubicación con fallback (nunca None)."""
        return _nombre_contenedor(obj)

    def get_dueno_original_nombre(self, obj):
        if obj.dueno_original:
            request = self.context.get('request')
            oculto = self._ocultar_nombre_si_borghi(request, obj.dueno_original)
            if oculto:
                return oculto
            return str(obj.dueno_original)
        # Dueño EXTERNO (no usuario de la plataforma): metadata plana en texto.
        if (obj.dueno_externo_nombre or '').strip():
            return obj.dueno_externo_nombre.strip()
        return None

    def get_beneficiario_nombre(self, obj):
        if obj.beneficiario:
            request = self.context.get('request')
            oculto = self._ocultar_nombre_si_borghi(request, obj.beneficiario)
            if oculto:
                return oculto
            return str(obj.beneficiario)
        return None

    def get_fotos(self, obj):
        fotos = obj.fotos.all().order_by('-es_principal', 'fecha_subida')
        return [
            {
                "id": str(f.id),
                "imagen": f.imagen.url,
                "descripcion": f.descripcion,
                "es_principal": f.es_principal,
                "fecha_subida": f.fecha_subida.isoformat(),
            }
            for f in fotos
        ]
    def get_publicacion_ml(self, obj):
        """
        Estado REAL de la publicación del objeto en Mercado Libre.

        FUENTE ÚNICA: services/mercadolibre_estado.estado_publicacion(), el
        mismo contrato que consumen las tarjetas de /alertas-stock:
        estado ('publicado' | 'pausada' | 'finalizada' | 'sin_publicar'),
        etiqueta, aviso, item_id y el enlace (None si ya no está vigente).
        """
        from ...services import mercadolibre_estado

        return mercadolibre_estado.estado_publicacion(obj)



    def get_datos_especificos(self, obj):
        """
        Retorna los campos específicos que antes vivían en las subclases
        multi-tabla y ahora son campos directos de Objeto.
        Se agrupan aquí para no romper el contrato del frontend.
        """
        return {
            # Libro / Revista / Cómic
            "autor": obj.autor,
            "edicion": obj.edicion,
            "anio": obj.anio,
            "isbn_issn": obj.isbn_issn,
            "nombre_serie": obj.nombre_serie,
            "titulo_tomo": obj.titulo_tomo,
            "numero_tomo": obj.numero_tomo,
            "editorial": obj.editorial,
            "idioma": obj.idioma,
            # Tecnología / Electrónica
            "marca": obj.marca,
            "modelo": obj.modelo,
            "numero_serie": obj.numero_serie,
            "peso": float(obj.peso) if obj.peso else None,
            "especificaciones": obj.especificaciones,
            # Mueble / Arte / Antigüedad
            "material": obj.material,
            "largo": float(obj.largo) if obj.largo else None,
            "ancho": float(obj.ancho) if obj.ancho else None,
            "alto": float(obj.alto) if obj.alto else None,
            "artista_fabricante": obj.artista_fabricante,
            # Ropa / Accesorio
            "tamano": obj.tamano,
        }

    def get_historial_precios(self, obj):
        historial = obj.historial_precios.all().order_by('-fecha_cambio')[:5]
        return [
            {
                "valor_anterior": float(h.valor_anterior) if h.valor_anterior else None,
                "valor_nuevo": float(h.valor_nuevo),
                "diferencia": float(h.diferencia) if h.diferencia else None,
                "porcentaje_cambio": float(h.porcentaje_cambio) if h.porcentaje_cambio else None,
                "motivo": h.motivo,
                "fecha_cambio": h.fecha_cambio.isoformat(),
            }
            for h in historial
        ]

    def get_total_objetos_contenidos(self, obj):
        """Si el objeto es contenedor, cuenta cuántos objetos contiene (sin soft-delete)."""
        if obj.es_contenedor:
            return obj.objetos_contenidos.filter(deleted_at__isnull=True).count()
        return 0

    def get_distribucion_por_categorias(self, obj):
        """
        Si el objeto es contenedor, devuelve un dict con la distribución
        de categorías de los objetos contenidos.
        Ej: {"Electrónica": 3, "Ropa": 2, None: 1}
        """
        if not obj.es_contenedor:
            return {}
        contenidos = obj.objetos_contenidos.filter(deleted_at__isnull=True)
        distribucion = {}
        for o in contenidos:
            cat_nombre = o.categoria.nombre if o.categoria else "Sin categoría"
            distribucion[cat_nombre] = distribucion.get(cat_nombre, 0) + 1
        return distribucion


class ObjetoCreateSerializer(serializers.ModelSerializer):
    """
    Serializer para crear/actualizar un Objeto con la taxonomía unificada.

    Todos los campos que antes pertenecían a las subclases multi-tabla
    (autor, isbn_issn, marca, material, tamano, etc.) son ahora campos
    directos del modelo Objeto y se reciben sin intermediarios.

    El aislamiento multi-tenant se respeta: `estok` se toma del header
    `X-Estok-Id` del request (nunca se recibe del cliente).

    CLASIFICACIÓN DE CONTENEDOR (regla única, ver `_forzar_marca_contenedor`):
      · `es_contenedor` es **False por defecto** en todo objeto nuevo.
      · Se enciende SOLO si el objeto está marcado como CAJA LLENA / lote en
        foto (`esta_llena=True`), si el operador marcó el disyuntor del alta
        (`especificaciones.alta_rapida = 'caja' | 'mueble'`), si el rótulo
        EMPIEZA por «Caja» o si la categoría es explícitamente de bultos
        contenedores («Cajas y Contenedores», «Cajas», «Baúles»,
        «Organizadores», «Maletas»…). Un objeto de «Muebles», «Materiales» o
        «Herramientas» NUNCA nace contenedor.
    """
    class Meta:
        model = Objeto
        fields = [
            'id', 'nombre', 'descripcion',
            'ubicacion', 'contenedor',
            'parent_grid_row', 'parent_grid_col',
            'categoria', 'es_contenedor', 'objeto_padre',
            # CAJA LLENA / LOTE EN FOTO: el operador fotografía el contenido y
            # declara la cantidad estimada (opcional) en el ALTA y la EDICIÓN.
            'esta_llena', 'cantidad_objetos_lote',
            'estado_conservacion', 'valor_estimado', 'color',
            'dueno_original', 'dueno_externo_nombre', 'beneficiario',
            'autor', 'edicion', 'anio', 'isbn_issn',
            'nombre_serie', 'titulo_tomo', 'numero_tomo', 'editorial', 'idioma',
            'marca', 'modelo', 'numero_serie', 'peso', 'especificaciones',
            'material', 'largo', 'ancho', 'alto', 'artista_fabricante',
            'tamano',
            'estado_carga', 'campos_pendientes',
            'owner_action', 'plataformas_publicadas',
        ]
        read_only_fields = ['id']

    def _forzar_marca_contenedor(self, attrs):
        """
        Resuelve `es_contenedor` en cada guardado (backend = única autoridad).

        REGLA (fuente única en `services/clasificacion_contenedor_objeto.
        declara_contenedor`):
          · Se ENCIENDE cuando el registro declara ser CAJA: CAJA LLENA / lote
            en foto (`esta_llena=True`), categoría «Cajas / Baúles /
            Organizadores», rótulo que EMPIEZA por «Caja» o alta rápida
            marcada como caja.
          · En POST se APAGA cualquier otra marca: el flag sólo puede venir de
            una declaración MANUAL del operador (disyuntores del alta, que
            viajan como `especificaciones.alta_rapida = 'caja' | 'mueble'`).
            Así un cliente —o la IA— no puede convertir una mesa, una escalera
            o una heladera en caja; el DEFAULT de todo objeto nuevo es False.
          · En PUT/PATCH parcial NUNCA se apaga: un guardado que sólo reubica
            la caja no debe degradarla a «Objeto Suelto».

        · En POST resuelve la categoría del propio payload.
        · En PUT/PATCH parcial usa la del registro ya guardado.
        """
        instancia = self.instance
        categoria = attrs.get('categoria', getattr(instancia, 'categoria', None))
        nombre = attrs.get('nombre', getattr(instancia, 'nombre', ''))
        especificaciones = attrs.get(
            'especificaciones', getattr(instancia, 'especificaciones', None),
        )
        # CAJA LLENA / LOTE EN FOTO: `validate` ya normalizó la bandera, así que
        # acá se lee el valor FINAL del guardado (payload o registro existente).
        esta_llena = bool(
            attrs.get('esta_llena', getattr(instancia, 'esta_llena', False))
        )
        # CAJA LLENA / LOTE EN FOTO: un registro con el contenido fotografiado
        # como lote ES SIEMPRE un contenedor. La regla se aplica ANTES de la
        # clasificación general para que ningún payload parcial (o una futura
        # categoría temática) pueda degradarlo a «Objeto Suelto».
        if esta_llena:
            attrs['es_contenedor'] = True
            return attrs

        if declara_contenedor(nombre, categoria, especificaciones, esta_llena):
            attrs['es_contenedor'] = True
            return attrs

        if instancia is None and 'alta_rapida' not in (especificaciones or {}):
            # Objeto NUEVO sin marca manual ni categoría de contenedor:
            # `es_contenedor` es False, lo pida o no el cliente.
            attrs['es_contenedor'] = False

        # CAJA LLENA / LOTE EN FOTO: sólo una caja/contenedor puede declarar un
        # lote. Si la clasificación final es de objeto simple, la bandera y la
        # cantidad se descartan (el badge del listado nunca rotula «llena» un
        # objeto suelto).
        es_contenedor_final = attrs.get(
            'es_contenedor',
            bool(getattr(instancia, 'es_contenedor', False)),
        )
        if not es_contenedor_final:
            attrs['esta_llena'] = False
            attrs['cantidad_objetos_lote'] = None

        return attrs

    def validate(self, attrs):
        """
        Deriva el estado «En Transito Interno» del Drop del objeto.

        REGLA (evento onDrop del backend): si el objeto se suelta dentro de un
        MUEBLE_MOVIL o MUEBLE_INMUEBLE que posee sub-divisiones internas
        (CONJUNTOS) SIN indicar un estante/casillero concreto, queda almacenado
        con su `contenedor` apuntando al mueble raiz y con
        `en_transito_interno = True`: ya reside fisicamente en ese mueble, pero
        esta pendiente de ubicacion fina. Un estante o casillero explicito (o el
        desvinculo del mueble) limpia el flag.

        Se recalcula UNICAMENTE cuando el payload toca la jerarquia espacial,
        para no borrar un estado vigente en un PUT parcial que solo renombra el
        objeto.
        """
        # ------------------------------------------------------------------
        # CAJA LLENA / LOTE EN FOTO
        # ------------------------------------------------------------------
        # Misma normalización que `ContenedorSerializer` (fuente única en
        # services.caja_llena_lote): la cantidad sólo sobrevive con
        # `esta_llena=True` y el 0 se convierte en null.
        normalizar_caja_llena_lote(attrs, self.instance)

        # ------------------------------------------------------------------
        # CLASIFICACIÓN DE CONTENEDOR (`es_contenedor`)
        # ------------------------------------------------------------------
        # El flag NO se hereda de la categoría: la categoría sólo lo enciende
        # cuando es EXPLÍCITAMENTE de bultos contenedores («Cajas y
        # Contenedores», «Cajas», «Baúles», «Organizadores»…). En POST, sin
        # marca manual del operador ni categoría contenedora, queda en False
        # (backend = única autoridad). Ver `_forzar_marca_contenedor`.
        self._forzar_marca_contenedor(attrs)

        # ------------------------------------------------------------------
        # GUARDIA DE DECISIÓN DIRECTA (vender / conservar / tirar) por el CRUD
        # ------------------------------------------------------------------
        # Cierra el bypass de cualquier editor/superusuario (incluido ygumy44):
        # la decisión SOLO la fija el dueño original. Si el dueño es otro
        # usuario del sistema → 403; si es externo/fallecido (sin cuenta) → 202
        # y se deriva a la VOTACIÓN del Estok (período FOMO).
        request = self.context.get('request')
        if (
            self.instance is not None
            and request is not None
            and 'owner_action' in attrs
            and attrs.get('owner_action') != self.instance.owner_action
        ):
            resultado = decisiones_service.validar_decision_directa(
                self.instance, request.user, creado_por=request.user,
            )
            if resultado.estado == decisiones_service.DECISION_PROHIBIDA:
                raise PermissionDenied({'error': resultado.motivo})
            if resultado.estado == decisiones_service.DECISION_DERIVADA:
                raise DecisionDerivadaAVotacion({
                    'requiere_votacion': True,
                    'votacion_id': (
                        str(resultado.votacion.id) if resultado.votacion else None
                    ),
                    'owner_action': None,
                    'error': resultado.motivo,
                })

        # ------------------------------------------------------------------
        # COHERENCIA ESPACIAL (fix «ubicación en None» / «contenedor ausente»)
        # ------------------------------------------------------------------
        # Si el payload trae un CONTENEDOR (mueble o caja) pero NO la ubicación,
        # se deriva la habitación del propio contenedor subiendo por
        # `parent_contenedor`. Así el Objeto queda guardado con AMBAS
        # referencias y ObjetoSerializer puede devolver la ruta completa
        # (`ubicacion_display`) en vez de None.
        if 'contenedor' in attrs and 'ubicacion' not in attrs:
            contenedor = attrs.get('contenedor')
            # Tope de profundidad: la jerarquía real nunca supera 4-5 niveles.
            for _ in range(5):
                if contenedor is None:
                    break
                if contenedor.ubicacion_id:
                    attrs['ubicacion'] = contenedor.ubicacion
                    break
                contenedor = contenedor.parent_contenedor

        claves = ('contenedor', 'parent_grid_row', 'parent_grid_col')
        if not any(clave in attrs for clave in claves):
            return attrs

        # DECLARACIÓN EXPLÍCITA DEL CLIENTE («asignado»): cuando el operador
        # suelta el objeto en un estante/espacio concreto, la petición viaja con
        # `en_transito_interno = False`. Esa intención MANDA sobre la heurística
        # —espejo exacto de `ContenedorSerializer._resolver_transito_interno`—
        # para que el objeto salga del limbo «En Tránsito» en la misma
        # transacción y no figure a la vez dentro del estante y como pendiente.
        if attrs.get('en_transito_interno') is False:
            return attrs

        if 'contenedor' in attrs:
            destino = attrs.get('contenedor')
        else:
            destino = self.instance.contenedor if self.instance is not None else None

        fila = attrs.get(
            'parent_grid_row',
            self.instance.parent_grid_row if self.instance is not None else None,
        )
        col = attrs.get(
            'parent_grid_col',
            self.instance.parent_grid_col if self.instance is not None else None,
        )
        attrs['en_transito_interno'] = esta_en_transito_interno(destino, fila, col)
        return attrs

    def update(self, instance, validated_data):
        """
        Guarda el objeto y, si CAMBIÓ el valor estimado, lo empuja a Mercado
        Libre (PUT /items/{item_id} {"price": nuevo}) para que la publicación
        y el inventario nunca queden desfasados.

        BEST-EFFORT: `sincronizar_precio()` nunca lanza; si Mercado Libre
        falla, el guardado en Estok queda igual de firme. El resultado se deja
        en `instance._ml_precio_sincronizado` para que el ViewSet lo informe en
        la respuesta (`ml_precio_sincronizado`) sin alterar el contrato del
        serializer.
        """
        precio_anterior = getattr(self.instance, 'valor_estimado', None)
        guardado = super().update(instance, validated_data)
        guardado._ml_precio_sincronizado = False

        nuevo_precio = validated_data.get('valor_estimado', precio_anterior)
        if nuevo_precio is None or precio_anterior == nuevo_precio:
            return guardado

        try:
            from ...services import mercadolibre_estado

            request = self.context.get('request')
            guardado._ml_precio_sincronizado = mercadolibre_estado.sincronizar_precio(
                guardado, nuevo_precio,
                usuario=getattr(request, 'user', None),
            )
        except Exception as exc:  # pragma: no cover - defensivo
            logger.warning(
                'No se pudo sincronizar el precio del objeto %s con Mercado '
                'Libre: %s', getattr(guardado, 'pk', '?'), exc,
            )
        return guardado

    def create(self, validated_data):
        # Aislamiento multi-tenant: el estok se asigna desde el header,
        # nunca desde el payload del cliente.
        request = self.context.get('request')
        if request:
            estok_id = request.headers.get('X-Estok-Id')
            if estok_id:
                validated_data['estok_id'] = estok_id

        return Objeto.objects.create(**validated_data)
