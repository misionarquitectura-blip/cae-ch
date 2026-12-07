# DATA SET

```
DATA SET/
├── capas/      Lo que publica el sitio. Se versiona; geovisor.html, el DICAT,
│               la planimetria y las pruebas leen de aqui.
├── fuentes/    Descargas crudas por institucion. No se versiona (.gitignore).
└── build_*     Convierten fuentes/ en capas/.
```

| Capa publicada (`capas/`)           | Se genera con                         | A partir de (`fuentes/`)                      |
|-------------------------------------|---------------------------------------|-----------------------------------------------|
| `Catastro GADMR.geojson`            | `node "DATA SET/build_catastro.js"`   | `GADMR catastro <fecha>/Predios.geojson`      |
| `agua_potable.geojson`, `alcantarillado.geojson` | `node "DATA SET/build_servicios_basicos.js"` | `EP Riobamba agua y alcantarillado/` |
| `telecom/`                          | `python "DATA SET/build_telecom.py"`  | WMS de CNT EP (no queda copia local)          |
| `planimetria/`                      | `node planimetria/preparar_web.js`    | `CERTIFICACION_EJES_VIALES.gdb`, catastro     |
| `eersa.geojson` (postes, transformadores, red MT/BT) | `python "DATA SET/build_eersa.py"` | servicio ArcGIS de la EERSA (cache en `EERSA <fecha>/`) |
| `LINEAS_FABRICA`, `VIALIDAD_TOTAL`, `PUGS Urbano`, `PUGS Rural` | publicadas tal cual | |

`descarga_arcgis.py` baja la vista de publicacion del geoportal del GADMR.
Cada corte nuevo va a `fuentes/GADMR catastro AAAA-MM-DD/` (solo los GeoJSON:
los SHP/GPKG de la descarga repiten los mismos datos).

`descarga_sigtierras.js` baja el catastro rural MAG/SIGTIERRAS (junio 2023) de
Chimborazo desde el Geoportal del Agro a `fuentes/MAG SIGTIERRAS catastro rural
2023-06/predios_<canton>.geojson` (WGS84). Solo hay datos de Riobamba, Colta,
Guamote y Chunchi. El servidor no tiene WFS: se pide GetMap en KML por teselas
de 0,05 grados y se deduplica por clave catastral + geometria (el fid cambia en
cada consulta). `node "DATA SET/descarga_sigtierras.js" <dir_cache>`; el cache
permite reanudar.

Despues de regenerar cualquier capa: `npm test`.
