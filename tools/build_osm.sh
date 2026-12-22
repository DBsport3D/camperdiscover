#!/usr/bin/env bash
# Baixa els extractes d'OpenStreetMap de Geofabrik, en treu només el que fa servir CamperDiscover
# (osmium tags-filter) i genera les dades preparades amb tools/osm_extract.py.
# Ús: bash tools/build_osm.sh <carpeta_sortida>
# Requereix: curl, osmium-tool (apt install osmium-tool) i pyosmium (pip install osmium).
set -euo pipefail

OUT="${1:-osmdata}"
HERE="$(cd "$(dirname "$0")" && pwd)"
W="$(mktemp -d)"
trap 'rm -rf "$W"' EXIT

# Regions (identificadors de l'índex de Geofabrik). Els fitxers es busquen a l'índex oficial,
# així no depenem de l'estructura de les adreces, que Geofabrik ha canviat alguna vegada.
IDS="spain andorra canary-islands midi-pyrenees languedoc-roussillon aquitaine"

curl -fsSL --retry 3 https://download.geofabrik.de/index-v1-nogeom.json -o "$W/index.json"

FILTER=(
  nwr/tourism=camp_site,caravan_site,viewpoint,attraction,museum,theme_park,zoo,alpine_hut,wilderness_hut
  nwr/amenity=sanitary_dump_station,restaurant
  nwr/motorhome nwr/overnight
  nwr/shop=supermarket
  nwr/sport=climbing nwr/climbing=crag,area
  r/route=mtb,hiking,foot
  nwr/historic=castle,fort,city_gate,monastery,archaeological_site,ruins,monument,tower
  nwr/waterway=waterfall nwr/natural=waterfall,cave_entrance
)

FILES=()
for id in $IDS; do
  url="$(python3 - "$W/index.json" "$id" <<'PY'
import json, sys
d = json.load(open(sys.argv[1]))
for f in d['features']:
    p = f['properties']
    if p.get('id') == sys.argv[2]:
        print(p['urls']['pbf']); break
PY
)"
  if [ -z "$url" ]; then echo "AVÍS: la regió '$id' no és a l'índex de Geofabrik; se salta." >&2; continue; fi
  echo "Baixant $id: $url"
  curl -fsSL --retry 3 "$url" -o "$W/$id.osm.pbf"
  osmium tags-filter "$W/$id.osm.pbf" "${FILTER[@]}" -o "$W/$id.f.osm.pbf" --overwrite
  rm -f "$W/$id.osm.pbf"
  FILES+=("$W/$id.f.osm.pbf")
done

if [ ${#FILES[@]} -eq 0 ]; then echo "No s'ha pogut baixar cap regió." >&2; exit 1; fi
rm -rf "$OUT"
python3 "$HERE/osm_extract.py" "$OUT" "${FILES[@]}"
du -sh "$OUT"
