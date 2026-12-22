#!/usr/bin/env python3
"""Genera les dades preparades d'OpenStreetMap de CamperDiscover a partir d'extractes .osm.pbf.

Ús: python3 osm_extract.py <carpeta_sortida> fitxer1.osm.pbf [fitxer2.osm.pbf …]

Escriu, per a cada capa, un fitxer per quadrícula d'1°×1° (<capa>/<lat>_<lon>.json) i un index.json:
  - spots: BTT, escalada, senderisme, trekking, supermercats, àrees camper, càmpings i pàrquings (pestanya Spots)
  - poi:   llocs d'interès turístic (miradors, castells, museus…) al llarg de la ruta
  - rest:  restaurants amb nom (parada per dinar)
Cada element: [tipus ('n'|'w'|'r'), id, lat, lon, {etiquetes útils}]. Els criteris són els mateixos que
les consultes d'Overpass de js/spots.js i js/extras.js, perquè l'app tregui el mateix amb dades preparades.
Els extractes es poden filtrar abans amb osmium tags-filter (vegeu tools/build_osm.sh) perquè vagi ràpid.
"""
import json
import math
import os
import re
import sys
import time

import osmium

KEEP = {
    'name', 'ref', 'brand', 'operator', 'network', 'distance', 'roundtrip', 'mtb:scale', 'ele',
    'route', 'tourism', 'amenity', 'shop', 'historic', 'natural', 'waterway', 'sport', 'climbing', 'leisure', 'indoor',
    'building', 'camp_site', 'climbing:routes', 'climbing:grade:french:min', 'climbing:grade:french:max',
    'fee', 'charge', 'capacity', 'capacity:motorhome', 'capacity:caravans', 'maxheight', 'maxheight:physical',
    'maxlength', 'maxwidth', 'maxweight', 'motorhome', 'caravans', 'overnight', 'maxstay', 'access',
    'opening_hours', 'seasonal', 'drinking_water', 'water_point', 'sanitary_dump_station', 'power_supply',
    'toilets', 'shower', 'internet_access', 'website', 'contact:website', 'phone', 'contact:phone',
    'wikipedia', 'cuisine', 'addr:city',
}
POI_HIST = re.compile(r'^(castle|fort|city_gate|monastery|archaeological_site|ruins|monument|tower)$')


def spot_cat(t, kind):
    """Mateix criteri que CATS + classify() de js/spots.js."""
    r = t.get('route')
    if kind == 'r' and r == 'mtb':
        return 'btt'
    if kind == 'r' and r in ('hiking', 'foot'):
        gr = re.match(r'^(nwn|iwn)$', t.get('network', '')) or re.match(r'^GR', t.get('ref', ''), re.I)
        return 'trekking' if (gr and r == 'hiking') else 'senderisme'
    if r:
        return None
    tour = t.get('tourism', '')
    if tour in ('alpine_hut', 'wilderness_hut'):
        return 'trekking'
    if t.get('sport') == 'climbing' or t.get('climbing') in ('crag', 'area'):
        return 'escalada'
    if t.get('shop') == 'supermarket':
        return 'super'
    if tour == 'caravan_site' or t.get('amenity') == 'sanitary_dump_station':
        return 'area'
    if tour == 'camp_site':
        return 'camping'
    if t.get('amenity') == 'parking' and ('motorhome' in t or 'overnight' in t):
        return 'parking'
    return None


def is_poi(t):
    """Mateix criteri que la consulta de poisAlong() a js/extras.js."""
    tour = t.get('tourism', '')
    if tour in ('attraction', 'viewpoint', 'museum', 'theme_park', 'zoo'):
        return bool(t.get('name')) or tour == 'viewpoint'
    if not t.get('name'):
        return False
    return bool(POI_HIST.match(t.get('historic', ''))) or t.get('waterway') == 'waterfall' \
        or t.get('natural') in ('waterfall', 'cave_entrance')


def layers_of(t, kind):
    out = []
    if spot_cat(t, kind):
        out.append('spots')
    if kind != 'r' or t.get('type') == 'multipolygon':
        if is_poi(t):
            out.append('poi')
        if t.get('amenity') == 'restaurant' and t.get('name'):
            out.append('rest')
    return out


def keep_tags(tags):
    return {k: v for k, v in tags if k in KEEP}


class RelPass(osmium.SimpleHandler):
    """1a passada: relacions que ens interessen i les vies que en formen part."""

    def __init__(self):
        super().__init__()
        self.rels = {}      # id -> (layers, tags, [way ids])
        self.need = set()   # vies de les quals cal la posició

    def relation(self, r):
        t = {k: v for k, v in r.tags}
        if t.get('type') not in ('route', 'multipolygon'):
            return
        ls = layers_of(t, 'r')
        if not ls:
            return
        ways = [m.ref for m in r.members if m.type == 'w']
        if not ways:
            return
        self.rels[r.id] = (ls, keep_tags(r.tags), ways)
        self.need.update(ways)


class GeoPass(osmium.SimpleHandler):
    """2a passada (amb posicions dels nodes): punts i vies amb etiquetes, i caixa de cada via necessària."""

    def __init__(self, need, out):
        super().__init__()
        self.need, self.out, self.wbox = need, out, {}

    def node(self, n):
        if not n.tags:
            return
        t = {k: v for k, v in n.tags}
        ls = layers_of(t, 'n')
        if ls and n.location.valid():
            self.out.append((ls, 'n', n.id, n.location.lat, n.location.lon, keep_tags(n.tags)))

    def way(self, w):
        t = {k: v for k, v in w.tags} if w.tags else {}
        ls = layers_of(t, 'w') if t else []
        if not ls and w.id not in self.need:
            return
        la = lo = 0.0
        s, wst, nn, e, k = 90.0, 180.0, -90.0, -180.0, 0
        for nd in w.nodes:
            if not nd.location.valid():
                continue
            y, x = nd.location.lat, nd.location.lon
            la += y; lo += x; k += 1
            s, nn, wst, e = min(s, y), max(nn, y), min(wst, x), max(e, x)
        if not k:
            return
        if w.id in self.need:
            self.wbox[w.id] = (s, wst, nn, e)
        if ls:
            self.out.append((ls, 'w', w.id, la / k, lo / k, keep_tags(w.tags)))


def main():
    if len(sys.argv) < 3:
        sys.exit(__doc__)
    dst, srcs = sys.argv[1], sys.argv[2:]
    items, seen = [], set()
    for src in srcs:
        t0 = time.time()
        rp = RelPass()
        rp.apply_file(src)
        out = []
        gp = GeoPass(rp.need, out)
        gp.apply_file(src, locations=True, idx='flex_mem')
        for rid, (ls, tags, ways) in rp.rels.items():
            bs = [gp.wbox[w] for w in ways if w in gp.wbox]
            if not bs:
                continue
            s, w_, n, e = min(b[0] for b in bs), min(b[1] for b in bs), max(b[2] for b in bs), max(b[3] for b in bs)
            out.append((ls, 'r', rid, (s + n) / 2, (w_ + e) / 2, tags))
        new = 0
        for it in out:
            key = (it[1], it[2])
            if key in seen:
                continue
            seen.add(key); items.append(it); new += 1
        print(f'{os.path.basename(src)}: {new} elements ({time.time() - t0:.0f} s)', flush=True)

    tiles = {}
    for ls, kind, oid, lat, lon, tags in items:
        tk = f'{math.floor(lat)}_{math.floor(lon)}'
        row = [kind, oid, round(lat, 6), round(lon, 6), tags]
        for layer in ls:
            tiles.setdefault(layer, {}).setdefault(tk, []).append(row)
    index = {'v': 1, 'built': time.strftime('%Y-%m-%d'), 'src': [os.path.basename(s) for s in srcs], 'tiles': {}, 'count': {}}
    for layer, tt in tiles.items():
        os.makedirs(os.path.join(dst, layer), exist_ok=True)
        index['tiles'][layer] = sorted(tt)
        index['count'][layer] = sum(len(v) for v in tt.values())
        for tk, rows in tt.items():
            with open(os.path.join(dst, layer, tk + '.json'), 'w') as fh:
                json.dump({'v': 1, 'e': rows}, fh, ensure_ascii=False, separators=(',', ':'))
    with open(os.path.join(dst, 'index.json'), 'w') as fh:
        json.dump(index, fh, ensure_ascii=False, separators=(',', ':'))
    print('Fet:', json.dumps(index['count']), len(sum(index['tiles'].values(), [])), 'fitxers')


if __name__ == '__main__':
    main()
