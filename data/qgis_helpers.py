"""QGIS helpers for drawing a building's indoor map (BUILD_PLAN.md, Phase 2c).

Run in QGIS's Python console (Plugins > Python Console):

    exec(open('/Users/gagesmith/Documents/CS/CS452/final_project/data/qgis_helpers.py').read())
    setup()      # first time only: makes the three drawing layers and turns on snapping
    floor(1)     # draw on floor 1: new features get level 1, and only floor 1 shows

setup() makes temporary layers, because QGIS can't keep the fields of an empty
GeoJSON file. Draw one feature in each, then right-click it > Make Permanent >
GeoJSON, saved as data/<layer name>.geojson in EPSG:4326, and run floor() again.
"""
from qgis.core import Qgis, QgsDefaultValue, QgsProject, QgsTolerance, QgsVectorLayer

BUILDING = 'JKB'

LAYERS = {
    'indoor_lines': 'LineString?crs=EPSG:4326'
                    '&field=building:string&field=level:integer&field=type:string',
    'indoor_points': 'Point?crs=EPSG:4326'
                     '&field=building:string&field=level:integer&field=type:string'
                     '&field=room:string&field=shaft:string',
    'floor_plans': 'Polygon?crs=EPSG:4326'
                   '&field=building:string&field=level:integer',
}


def _layer(name):
    found = QgsProject.instance().mapLayersByName(name)
    return found[0] if found else None


def setup():
    project = QgsProject.instance()
    for name, uri in LAYERS.items():
        if _layer(name):
            print(f'{name}: already in the project, left as is')
        else:
            project.addMapLayer(QgsVectorLayer(uri, name, 'memory'))
            print(f'{name}: made (temporary until you Make Permanent)')

    # Snap to vertices and segments of every layer, and add shared vertices.
    snapping = project.snappingConfig()
    snapping.setEnabled(True)
    snapping.setMode(Qgis.SnappingMode.AllLayers)
    snapping.setTypeFlag(Qgis.SnappingType.Vertex | Qgis.SnappingType.Segment)
    snapping.setTolerance(12)
    snapping.setUnits(QgsTolerance.UnitType.Pixels)
    project.setSnappingConfig(snapping)
    project.setTopologicalEditing(True)
    print('Snapping (vertex and segment, 12 px) and topological editing are on.')


def floor(level, building=BUILDING):
    layers = [(name, _layer(name)) for name in LAYERS]
    missing = [name for name, layer in layers if layer is None]
    if missing:
        print(f'Not in the project: {", ".join(missing)}. Run setup() first.')
        return
    editing = [name for name, layer in layers if layer.isEditable()]
    if editing:
        print(f'Save your edits and stop editing first: {", ".join(editing)}')
        return
    for name, layer in layers:
        fields = layer.fields()
        layer.setDefaultValueDefinition(fields.indexOf('building'), QgsDefaultValue(f"'{building}'"))
        layer.setDefaultValueDefinition(fields.indexOf('level'), QgsDefaultValue(str(int(level))))
        layer.setSubsetString(f'"building" = \'{building}\' AND "level" = {int(level)}')
    print(f'Drawing {building} floor {level}. Only this floor shows; new features get level {level}.')
