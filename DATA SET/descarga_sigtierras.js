// Descarga los predios del catastro rural MAG/SIGTIERRAS (junio 2023) de Chimborazo.
//
// El GeoServer del Geoportal del Agro tiene el WFS deshabilitado y la consulta
// por punto (GetFeatureInfo) redondea a 4 decimales. La unica salida con
// geometria completa es GetMap en KML vectorial (kmscore:100), asi que se pide
// por teselas filtradas por provincia, se extraen atributos del <description>
// y se deduplica por clave catastral + geometria (un predio aparece en todas
// las teselas que toca; el fid NO sirve: el servidor lo regenera en cada consulta).
//
// Uso: node descarga_sigtierras.js <dir_cache> [tesela_grados=0.05]
// Salida: fuentes/MAG SIGTIERRAS catastro rural 2023-06/predios_<canton>.geojson

const fs = require('fs');
const path = require('path');
const http = require('http');

const WMS = 'http://geoportal.agricultura.gob.ec/sigtierras/catastro_rural/wms';
const CAPA = 'vw_predios_jun2023';
// Cantones con catastro "Disponible" (capa vw_cantones_disponibles), bbox WGS84
const CANTONES = {
  RIOBAMBA: [-78.8977, -1.9521, -78.3971, -1.4659],
  COLTA:    [-79.0229, -1.9503, -78.6780, -1.6506],
  CHUNCHI:  [-79.0447, -2.4196, -78.8055, -2.2382],
  GUAMOTE:  [-78.8916, -2.2470, -78.4333, -1.8481],
};
const CACHE = process.argv[2];
const PASO = Number(process.argv[3] || 0.05);
const SALIDA = path.join(__dirname, 'fuentes', 'MAG SIGTIERRAS catastro rural 2023-06');
const PARALELO = 2;
if (!CACHE) { console.error('falta dir_cache'); process.exit(1); }
fs.mkdirSync(CACHE, { recursive: true });
fs.mkdirSync(SALIDA, { recursive: true });

// Teselas sobre la union de bboxes, solo las que tocan algun canton
function teselas() {
  const r = (v) => Math.round(v * 1e6) / 1e6;
  const out = [];
  const bb = Object.values(CANTONES);
  const x0 = Math.floor(Math.min(...bb.map(b => b[0])) / PASO) * PASO;
  const y0 = Math.floor(Math.min(...bb.map(b => b[1])) / PASO) * PASO;
  const x1 = Math.max(...bb.map(b => b[2]));
  const y1 = Math.max(...bb.map(b => b[3]));
  for (let x = x0; x < x1; x += PASO) for (let y = y0; y < y1; y += PASO) {
    const t = [r(x), r(y), r(x + PASO), r(y + PASO)];
    if (bb.some(b => t[0] < b[2] && t[2] > b[0] && t[1] < b[3] && t[3] > b[1])) out.push(t);
  }
  return out;
}

function get(url, intentos = 4) {
  return new Promise((res, rej) => {
    const req = http.get(url, { timeout: 600000 }, (r) => {
      if (r.statusCode !== 200) { r.resume(); return rej(new Error('HTTP ' + r.statusCode)); }
      const ch = []; r.on('data', c => ch.push(c)); r.on('end', () => res(Buffer.concat(ch).toString('utf8')));
      r.on('error', rej);
    });
    req.on('timeout', () => req.destroy(new Error('timeout')));
    req.on('error', rej);
  }).catch(async (e) => {
    if (intentos <= 1) throw e;
    await new Promise(r => setTimeout(r, 5000));
    return get(url, intentos - 1);
  });
}

const desc = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');
const clave = (k) => k.normalize('NFD').replace(/[̀-ͯ]/g, '');
const coords = (txt) => txt.trim().split(/\s+/).map(t => t.split(',').slice(0, 2).map(v => Math.round(Number(v) * 1e7) / 1e7));

function parsear(kml) {
  const feats = [];
  if (!kml.includes('<kml')) throw new Error('respuesta no es KML: ' + kml.slice(0, 300));
  for (const p of kml.split('<Placemark').slice(1)) {
    const id = (p.match(/^ id="([^"]+)"/) || [])[1];
    const d = desc((p.match(/<description>([\s\S]*?)<\/description>/) || [, ''])[1]);
    const props = {};
    for (const m of d.matchAll(/atr-name">([^<]+)<\/span>:<\/strong> <span class="atr-value">([^<]*)/g)) {
      const v = desc(m[2]).trim();
      props[clave(m[1])] = v;
    }
    if (props.superficie_ha !== undefined) props.superficie_ha = Number(props.superficie_ha);
    const polys = [];
    for (const pm of p.matchAll(/<Polygon>([\s\S]*?)<\/Polygon>/g)) {
      const rings = [];
      const ob = pm[1].match(/<outerBoundaryIs>[\s\S]*?<coordinates>([^<]+)<\/coordinates>/);
      if (!ob) continue;
      rings.push(coords(ob[1]));
      for (const ib of pm[1].matchAll(/<innerBoundaryIs>[\s\S]*?<coordinates>([^<]+)<\/coordinates>/g)) rings.push(coords(ib[1]));
      polys.push(rings);
    }
    if (!id || !polys.length) continue;
    feats.push({ type: 'Feature', id, properties: props, geometry: { type: 'MultiPolygon', coordinates: polys } });
  }
  return feats;
}

async function bajarTesela(t) {
  const f = path.join(CACHE, t.join('_') + '.ndjson');
  if (fs.existsSync(f)) return fs.readFileSync(f, 'utf8').split('\n').filter(Boolean).length;
  const url = `${WMS}?service=WMS&version=1.1.1&request=GetMap&layers=${CAPA}&styles=&srs=EPSG:4326` +
    `&bbox=${t.join(',')}&width=1024&height=1024&format=application/vnd.google-earth.kml%2Bxml` +
    `&format_options=kmscore:100;kmattr:true&CQL_FILTER=${encodeURIComponent("nombre_provincia='CHIMBORAZO'")}`;
  const feats = parsear(await get(url));
  fs.writeFileSync(f + '.tmp', feats.map(x => JSON.stringify(x)).join('\n') + '\n');
  fs.renameSync(f + '.tmp', f);
  return feats.length;
}

async function main() {
  const ts = teselas();
  console.log(`${ts.length} teselas de ${PASO} grados`);
  let i = 0, hechas = 0, total = 0;
  const t0 = Date.now();
  async function obrero() {
    while (i < ts.length) {
      const t = ts[i++];
      const n = await bajarTesela(t);
      hechas++; total += n;
      console.log(`[${hechas}/${ts.length}] ${t.join(',')} -> ${n} (${Math.round((Date.now() - t0) / 1000)} s)`);
    }
  }
  await Promise.all(Array.from({ length: PARALELO }, obrero));

  // Unir y deduplicar
  const porId = new Map();
  const crypto = require('crypto');
  for (const t of ts) {
    for (const l of fs.readFileSync(path.join(CACHE, t.join('_') + '.ndjson'), 'utf8').split('\n')) {
      if (!l) continue;
      const ft = JSON.parse(l);
      const k = ft.properties.clave_catastral + '|' + crypto.createHash('md5').update(JSON.stringify(ft.geometry)).digest('hex');
      delete ft.id;
      if (!porId.has(k)) porId.set(k, ft);
    }
  }
  const porCanton = {};
  for (const ft of porId.values()) {
    const c = (ft.properties.nombre_canton || 'SIN_CANTON').trim();
    (porCanton[c] = porCanton[c] || []).push(ft);
  }
  for (const [c, fts] of Object.entries(porCanton)) {
    const f = path.join(SALIDA, `predios_${c.toLowerCase().replace(/\s+/g, '_')}.geojson`);
    const ws = fs.createWriteStream(f);
    ws.write('{"type":"FeatureCollection","name":"' + CAPA + '_' + c + '",' +
      '"crs":{"type":"name","properties":{"name":"urn:ogc:def:crs:OGC:1.3:CRS84"}},"features":[\n');
    fts.forEach((ft, k) => ws.write(JSON.stringify(ft) + (k < fts.length - 1 ? ',\n' : '\n')));
    ws.write(']}\n');
    await new Promise(r => ws.end(r));
    console.log(`${c}: ${fts.length} predios -> ${f}`);
  }
  const claves = new Map();
  for (const ft of porId.values()) claves.set(ft.properties.clave_catastral, (claves.get(ft.properties.clave_catastral) || 0) + 1);
  const rep = [...claves].filter(([, n]) => n > 1);
  console.log(`total unicos: ${porId.size}; claves repetidas con geometria distinta: ${rep.length}`, rep.slice(0, 10));
}

main().catch(e => { console.error(e); process.exit(1); });
