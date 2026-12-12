# Revisión de catálogo, «Para ti» e idiomas

Revisión de los commits 04af55a, caefa32 y 9bab76f y de los cambios locales existentes.

## Catálogo

La proyección de resúmenes, la paginación y las portadas diferidas eran mejoras correctas.
Quedaban problemas que la caché podía ocultar:

- Un conflicto de nombre de índice interrumpía la creación de los siguientes índices de la colección.
- Con la creación automática desactivada, el inicializador omitía índices declarados: texto, unicidad y otros campos.
- Se creaban dos índices por variante de idioma, incluso para idiomas inexistentes en la biblioteca.
  El índice compuesto que comenzaba con un contador consultado con `$gt: 0` no garantizaba la ordenación por nombre.
  Véase la [regla de igualdad, ordenación y rango de MongoDB](https://www.mongodb.com/docs/manual/tutorial/equality-sort-range-guideline/).
- Las consultas bloqueantes competían en el ejecutor común de Java, y los tiempos de conteo registrados medían solamente la espera posterior a la consulta.
- La obtención de idiomas recorría y descomponía todos los libros mediante una agregación.

Ahora se conservan los índices declarados, se reconocen equivalentes con nombres antiguos y se aísla cada error.
Los índices de idiomas se crean para las variantes presentes; no se eliminan índices existentes.
Los idiomas se obtienen mediante `distinct`. Los conteos sin filtro usan el índice `_id_`; la última página evita contar cuando permite deducir el total exacto.
Las consultas del resumen se ejecutan en el hilo de la petición, con tiempos independientes.
El precalentamiento queda desactivado por defecto; si se activa con
`SPRING_DATA_MONGODB_WARM_UP_ON_STARTUP=true`, cuenta antes de completar el arranque.

En autores y categorías se cancelan las peticiones antiguas al cambiar el orden y se impiden peticiones de página simultáneas.

## «Para ti»

La pantalla solicitaba un conteo que descargaba libros completos y después otra consulta que repetía la selección.
El historial repetido amplificaba puntuaciones, las referencias inválidas podían provocar errores y el scroll permitía solicitudes duplicadas.

El nuevo endpoint `GET /api/book/recommendations/user/summary/page` devuelve `items`, `total`, `page` y `size`.
Requiere autenticación y que el usuario consultado coincida con el autenticado.
La selección y el conteo comparten reglas; el resumen excluye imágenes, comentarios y reseñas.
Las portadas y los detalles se solicitan aparte.

La selección:

1. Usa libros distintos del historial Kindle, descartando envíos fallidos.
2. Cuenta una referencia por libro origen, aunque haya reenvíos o referencias duplicadas.
3. Ignora identificadores inválidos y libros eliminados.
4. Excluye libros ya enviados y respeta los idiomas preferidos, con equivalencias ISO de dos y tres letras.
5. Ordena por relevancia o por la opción seleccionada, con desempate estable por identificador.

Sin historial o sin candidatos se devuelve una página vacía. No se inventan preferencias.
No se añade caché de recomendaciones: los cambios de historial, preferencias y metadatos se consultan directamente.
La pantalla hace una petición por página, conserva las tarjetas durante la siguiente carga y usa su propia preferencia de orden.

La consulta utiliza un `$lookup` de igualdad por `_id` (`localField`/`foreignField`),
apoyado en el índice de identificadores, en lugar del subpipeline correlacionado
con `$expr`. Véase la [documentación de rendimiento de `$lookup`](https://www.mongodb.com/docs/manual/reference/operator/aggregation/lookup/).
Las referencias se convierten a ObjectId y se deduplican dentro de cada libro
con `$setUnion` antes de descomponerlas: basta una agrupación global para obtener
la relevancia. Los resúmenes conservan exclusivamente los campos de las tarjetas
y evitan una segunda lectura de los libros. Para el endpoint antiguo, la ordenación
y el conteo transportan únicamente identificadores, puntuaciones y campos de orden;
los libros completos se incorporan después de limitar la página.

El total sigue siendo exacto y se recalcula junto con la selección en cada petición.
La paginación reduce la carga de detalles, pero todavía necesita recorrer los
candidatos para aplicar las exclusiones, los idiomas y el orden por relevancia.
No hay caché que retrase la aplicación de cambios en lecturas o preferencias.

Al regenerar recomendaciones de un libro se ponderan categorías compartidas (3 puntos) y autores compartidos (2 puntos),
con valoración e identificador como desempate. Se guardan hasta 200 candidatos.
La ausencia de fecha o páginas ya no elimina candidatos relacionados.
Un resultado vacío sustituye las recomendaciones antiguas.
Esta regla de generación se aplica cuando el flujo de metadatos recalcula el libro; los identificadores ya guardados siguen siendo utilizables.

## Idiomas y primera puesta en marcha

`es-ES`, `es_AR`, `en-EN`, `pt_BR` y `zh-Hant-TW` pasan a `es`, `es`, `en`, `pt` y `zh`.
Se eliminan espacios, variantes regionales, scripts y sufijos de locale, se pasa a minúsculas y se deduplican las listas.
Los códigos ISO simples existentes, como `spa` o `eng`, se conservan; los filtros reconocen sus equivalencias.

La importación normaliza antes de decidir rutas y duplicados. El guardado de libros y preferencias también normaliza.
Los filtros de catálogo, series y recomendaciones utilizan el mismo criterio.

Al primer arranque, `BookLanguageMigration`:

- Actualiza exclusivamente los campos de idiomas de libros y usuarios, en lotes de 500.
- Recalcula los contadores de autores y categorías a partir de los libros, deduplicando variantes regionales por libro.
- Registra `base-book-languages-v1` en `indigo_migrations` al completar todas las operaciones.

La migración puede reanudarse si se interrumpe antes de registrar la versión. Su primera ejecución recorre la biblioteca
y puede prolongar el arranque. No modifica EPUB, rutas existentes, portadas ni descripciones.
No se ha ejecutado contra la biblioteca real desde esta sesión.

## Validación

Las pruebas con MongoDB 4.0.10 temporal verifican índices con nombres antiguos, conservación de índices únicos y de texto,
planes de consulta indexados, proyecciones ligeras, límites de página, idiomas equivalentes,
relevancia, referencias inválidas, exclusión de enviados y migración idempotente.
Las pruebas de Chrome verifican solicitudes únicas y cancelación de respuestas antiguas al cambiar el orden.

Esto verifica comportamiento y planes de consulta sobre datos de prueba. No demuestra un tiempo concreto sobre la biblioteca real.
Para comprobarlo allí, medir la primera petición después del arranque con el precalentamiento desactivado y revisar
`Author summary`, `Tag summary` y `Recommendation page` en los logs. Las operaciones de al menos un segundo se registran en INFO.

## Corrección de carga y presentación de los catálogos

Autores, categorías y series calculan la primera página con las columnas reales
de la cuadrícula y la altura disponible, incluyendo una fila adicional. El tamaño
se mantiene durante la paginación para evitar saltos al redimensionar. La carga
se vuelve a comprobar tras cada página y cambio de tamaño, aunque el marcador
final no haya salido de la ventana. Una página incompleta detiene la carga incluso
si un contador en caché está desactualizado. Series también cancela respuestas
anteriores al cambiar el orden.

La directiva compartida de imágenes restaura el recurso local por defecto ante
un error HTTP o de decodificación, sin depender de la detección de cambios de la
pantalla. No reintenta si falla el propio recurso por defecto.

Los filtros de autores y categorías pasan de rangos sobre contadores de idiomas
a una lista derivada `catalogLanguages`, con dos índices compuestos: idioma,
nombre e identificador; e idioma, total e identificador. La prueba con pocos
resultados del idioma solicitado detectó que los índices anteriores seguían
produciendo una ordenación de todos los candidatos. Los índices nuevos permiten
filtrar por igualdad y recorrer los resultados en orden.

La migración `catalog-languages-v1` rellena únicamente esa lista en lotes de 500,
tras la migración anterior de idiomas. No lee portadas ni biografías en la aplicación.
Se marca como completada al finalizar y se puede reanudar después de una interrupción.
Un callback de guardado mantiene la lista cuando cambian los contadores. Los índices
se crean al arrancar; la primera actualización necesita tiempo para migrar e indexar.
No se eliminan los índices antiguos.

Series añade un índice de idioma y nombre de serie y excluye `_id` de la proyección
previa a agrupar, permitiendo resolver esa lectura desde el índice. La agrupación
sigue recorriendo los libros coincidentes: no es una consulta de coste constante.

## Comprobaciones de arranque y lectura en MongoDB 4.0.10

Prueba local con 160.000 documentos sintéticos pequeños y `explain("executionStats")`.
Las cifras miden trabajo del motor en una ejecución y excluyen HTTP, imágenes y renderizado.

| Operación | Documentos examinados antes | Después |
| --- | ---: | ---: |
| Primeros 20 de 8.000 libros de un autor, orden descendente por fecha e identificador | 8.000 | 20 |
| Primer lote de 500 con 10.000 libros pendientes de indexar al final de la colección | 10.000 | 500 |
| Comprobación sin libros pendientes | 0 | 0 |
| Historial de recomendaciones con 5.000 notificaciones Kindle válidas | 5.000 | 0 |

El historial todavía recorre 5.000 claves. En esta prueba con documentos pequeños
tardó 13 ms frente a 11 ms antes. Hay que medir la agregación completa con el
historial real antes de atribuir una mejora de latencia a este cambio.

Al desplegar, observar por separado el primer arranque que crea índices y un
segundo arranque con los índices ya creados. Verificar los avisos de creación
de índices y el registro de actualización del índice de búsqueda. Un catálogo
de categorías existente evita la lectura de todos los libros salvo reparación
explícita. Las importaciones siguen recorriendo los libros al cerrar el lote.

Para localizar latencia en una instalación, comparar el tiempo de la petición
en el navegador con los registros de resumen de libros, autores y categorías
(`queryMs`, `countMs`, `mappingMs`) y recomendaciones (`preparationMs`,
`aggregateMs`). Comparar la misma página, usuario, filtros e idioma, separando
la primera petición de las siguientes y las peticiones de portadas.

## Scroll sin recuento en Libros y Para ti

El frontal solicita `slice=true` en `POST /api/book/all/advance/summary/page`
y en `GET /api/book/recommendations/user/summary/page`. Con esta opción,
Libros y las recomendaciones ordenadas por votos (`sort=count`) devuelven
`items`, `page`, `size` y `hasMore`. El servidor consulta una fila adicional
manteniendo el desplazamiento en `page * size`. El cliente indica con «+»
que la cifra corresponde a los libros cargados y quedan más resultados.
Sin la opción, o al ordenar recomendaciones por campos del libro, se conserva
la respuesta con `total`. El frontal acepta las dos respuestas.

Para las búsquedas de texto se intersectan conjuntos de identificadores
obtenidos del índice `book_substring_idx` antes de comprobar el texto real.
Se consultan hasta ocho fragmentos por campo y se descartan los conjuntos de
más de 4.096 identificadores. Si no queda un conjunto completo, se utiliza la
consulta indexada ordinaria. Una consulta muy común puede requerir más trabajo
que antes por estas lecturas adicionales. Conviene comparar búsquedas comunes
y selectivas con datos reales.

La cuadrícula de Series solicita `preview=true` a `GET /api/book/serie`
para obtener hasta cinco libros sin imágenes. Al abrir una serie desde la
cuadrícula se envía `exactSerie=true` junto a `serie`. La búsqueda avanzada
conserva su filtro parcial. Los enlaces de autores utilizan `exactAuthor`.

Para comprobar el despliegue, actualizar primero el backend y después el
frontal. Verificar en la pestaña Red que la primera página de Libros incluye
`hasMore`, que no se solicita un recuento adicional y que una última página
completa con `hasMore=false` detiene el scroll. Medir por separado la apertura
inicial y las repeticiones con el mismo usuario, idiomas, orden y tamaño de
página. El cambio no necesita migrar documentos ni reconstruir índices.
