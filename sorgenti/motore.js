// Schermo del Narratore — motore di calcolo (funzioni pure), testato da test_motore.js.
// Usabile da Node (module.exports) e dalla pagina. Ogni funzione che "cambia" una campagna
// ne restituisce una copia: l'originale non viene toccato. Il caso arriva sempre da `rng`
// (funzione che restituisce un numero in [0,1)), così i test sono ripetibili.
// Tempo: tutto in round assoluti dall'inizio dell'anno di partenza (1 round = 6 s,
// 10 round = 1 minuto, 600 = 1 ora, 14400 = 1 giorno).
'use strict';
const Motore = (() => {
const FORMATO = 'schermo-v1';
const ROUND_MIN = 10, ROUND_ORA = 600, ROUND_GIORNO = 14400;
const clona = o => JSON.parse(JSON.stringify(o));
let STRUMENTI = null; // strumenti.json (Build 3a): fonti di luce e Fiamme, impostato con usaStrumenti()
function usaStrumenti(s) { STRUMENTI = s; }
let PRONT = null; // prontuario.json (Build 3b): viaggi, pericoli, cerusico, erborista, locande, incontri; impostato con usaProntuario()
function usaProntuario(p) { PRONT = p; }
function pront() { if (!PRONT) throw new Error('dati del Prontuario non caricati'); return PRONT; }
const nuovoId = rng => Math.floor(rng() * 36 ** 8).toString(36).padStart(8, '0');
// id interni (PG, righe dell'iniziativa): contatore della campagna, sempre univoci
const prossimoId = (c, pre) => { c.contatore = (c.contatore || 0) + 1; return pre + c.contatore; };

// ------------------------------------------------------------------ dadi
function d(n, rng) { return 1 + Math.floor(rng() * n); }
// d20 della Collana: 20 naturale = 30, 1 naturale = −10 (Vol. 1)
function valoreD20(nat) { return nat === 20 ? 30 : nat === 1 ? -10 : nat; }
// Espressioni semplici: "2d6+3", "1d20-1", "4d6kh3", "d100", "5". Restituisce {totale, dadi, testo}
function tira(espr, rng) {
  const s = String(espr).replace(/\s+/g, '').toLowerCase();
  if (!/^[+-]?(\d*d\d+(k[hl]\d+)?|\d+)([+-](\d*d\d+(k[hl]\d+)?|\d+))*$/.test(s)) throw new Error('Espressione non valida: ' + espr);
  let totale = 0; const dadi = [];
  for (const m of s.matchAll(/([+-]?)(?:(\d*)d(\d+)(?:k([hl])(\d+))?|(\d+))/g)) {
    const segno = m[1] === '-' ? -1 : 1;
    if (m[6] !== undefined) { totale += segno * +m[6]; continue; }
    const n = m[2] ? +m[2] : 1, f = +m[3];
    let r = Array.from({ length: n }, () => d(f, rng));
    let tenuti = r;
    if (m[4]) { const k = +m[5]; tenuti = [...r].sort((a, b) => m[4] === 'h' ? b - a : a - b).slice(0, k); }
    dadi.push({ facce: f, risultati: r, tenuti });
    totale += segno * tenuti.reduce((a, b) => a + b, 0);
  }
  return { totale, dadi, testo: espr };
}

// ------------------------------------------------------------------ calendario
const MESI_REALI = [['gennaio', 31], ['febbraio', 28], ['marzo', 31], ['aprile', 30], ['maggio', 31], ['giugno', 30],
  ['luglio', 31], ['agosto', 31], ['settembre', 30], ['ottobre', 31], ['novembre', 30], ['dicembre', 31]];
const SETTIMANA_REALE = ['lunedì', 'martedì', 'mercoledì', 'giovedì', 'venerdì', 'sabato', 'domenica'];
function calendarioReale() {
  return { tipo: 'reale', mesi: MESI_REALI.map(([nome, giorni]) => ({ nome, giorni })), settimana: SETTIMANA_REALE.slice() };
}
function lunghezzaAnno(cal) { return cal.mesi.reduce((a, m) => a + m.giorni, 0); }
function controllaCalendario(cal) {
  const err = [];
  if (!cal || !Array.isArray(cal.mesi) || !cal.mesi.length) err.push('servono dei mesi');
  else cal.mesi.forEach((m, i) => {
    if (!m.nome || !String(m.nome).trim()) err.push(`mese ${i + 1} senza nome`);
    if (!Number.isInteger(m.giorni) || m.giorni < 1 || m.giorni > 400) err.push(`mese ${m.nome || i + 1}: giorni non validi`);
    if (cal.tipo === 'personalizzato' && !['primavera', 'estate', 'autunno', 'inverno'].includes(m.stagione)) err.push(`mese ${m.nome || i + 1}: stagione mancante`);
  });
  if (cal && cal.settimana && cal.settimana.some(g => !String(g).trim())) err.push('giorno della settimana senza nome');
  return err;
}
// giorno dell'anno (0-based) → {mese (0-based), giorno (1-based)}
function dataDaGiornoAnno(cal, doy) {
  let r = doy;
  for (let i = 0; i < cal.mesi.length; i++) { if (r < cal.mesi[i].giorni) return { mese: i, giorno: r + 1 }; r -= cal.mesi[i].giorni; }
  throw new Error('giorno fuori dall\'anno');
}
function giornoAnnoDaData(cal, mese, giorno) {
  if (mese < 0 || mese >= cal.mesi.length || giorno < 1 || giorno > cal.mesi[mese].giorni) throw new Error('data non valida');
  let n = 0; for (let i = 0; i < mese; i++) n += cal.mesi[i].giorni; return n + giorno - 1;
}
// scompone il tempo assoluto (round) della campagna
function scomponi(camp, R) {
  if (R === undefined) R = camp.tempo.R;
  const cal = camp.calendario, Y = lunghezzaAnno(cal);
  const N = Math.floor(R / ROUND_GIORNO), resto = R - N * ROUND_GIORNO;
  const anno = camp.anno.base + Math.floor(N / Y), doy = ((N % Y) + Y) % Y;
  const { mese, giorno } = dataDaGiornoAnno(cal, doy);
  const minuti = Math.floor(resto / ROUND_MIN);
  const L = cal.settimana && cal.settimana.length ? cal.settimana.length : 0;
  const sett = L ? ((((cal.settimana0 || 0) + N) % L) + L) % L : null;
  return { N, anno, doy, mese, giorno, ore: Math.floor(minuti / 60), min: minuti % 60, round: resto % ROUND_MIN, sett };
}
function tempoAssoluto(camp, anno, mese, giorno, ore = 0, min = 0) {
  const Y = lunghezzaAnno(camp.calendario);
  return ((anno - camp.anno.base) * Y + giornoAnnoDaData(camp.calendario, mese, giorno)) * ROUND_GIORNO + (ore * 60 + min) * ROUND_MIN;
}
const due = n => String(n).padStart(2, '0');
function formatoData(camp, R, conOra = true) {
  const t = scomponi(camp, R), cal = camp.calendario;
  const g = t.sett !== null ? cal.settimana[t.sett] + ' ' : '';
  const anno = t.anno + (camp.anno.etichetta ? ' ' + camp.anno.etichetta : '');
  return `${g}${t.giorno} ${cal.mesi[t.mese].nome} ${anno}` + (conOra ? `, ${due(t.ore)}:${due(t.min)}` : '');
}
function formatoDurata(round) {
  if (round < ROUND_MIN) return `${round} round`;
  if (round < ROUND_ORA) return `${Math.floor(round / ROUND_MIN)} min` + (round % ROUND_MIN ? ` ${round % ROUND_MIN} r` : '');
  if (round < ROUND_GIORNO) { const m = Math.floor(round / ROUND_MIN); return `${Math.floor(m / 60)} h` + (m % 60 ? ` ${m % 60} min` : ''); }
  const g = Math.floor(round / ROUND_GIORNO), h = Math.floor((round % ROUND_GIORNO) / ROUND_ORA);
  return `${g} g` + (h ? ` ${h} h` : '');
}
// durata {n, unita: round|minuti|ore|giorni} → round
function durataInRound(n, unita) {
  const k = { round: 1, minuti: ROUND_MIN, ore: ROUND_ORA, giorni: ROUND_GIORNO }[unita];
  if (!k || !(n >= 0)) throw new Error('durata non valida');
  return Math.round(n * k);
}

// ------------------------------------------------------------------ stagioni e meteo (Tabelle del Tempo Atmosferico v1.0.1, AA1)
function cadeIn(g, m, da, a) { // date [giorno, mese]; l'intervallo può scavalcare l'anno
  const v = m * 100 + g, vda = da[1] * 100 + da[0], va = a[1] * 100 + a[0];
  return vda <= va ? v >= vda && v <= va : v >= vda || v <= va;
}
const ALBA = 6; // ora dell'alba per le durate (inizio di tempeste e piogge forti, Nebbia)
const ZONE_VECCHIE = { temperata: '1', desertica: '10', artica: '9' }; // Build 1–2b → Tabelle del Tempo Atmosferico
const VOCI_VECCHIE = { 'Tempesta di polvere/sabbia': 'Tempesta di sabbia' };
const zonaDi = (meteo, z) => meteo.zone.find(x => x.id === z) || null;
function stagione(camp, meteo, R, zona) {
  zona = zona || camp.zona;
  const st = meteo.stagioni[zona] || [];
  if (!st.length) return null; // Sotterraneo: senza stagione
  const t = scomponi(camp, R === undefined ? camp.tempo.R : R);
  if (camp.calendario.tipo === 'reale') return st.find(s => cadeIn(t.giorno, t.mese + 1, s.da, s.a)).id;
  return meteo.stagione_del_mese[zona][camp.calendario.mesi[t.mese].stagione];
}
// risultato della tabella per un d100 (1–100): {testo, opzioni:[[voce…]…]}
// "A + B" = effetti insieme; "A / B" = alternative a scelta (solo nelle campagne con il meteo della Guida del DM)
function esitoMeteo(meteo, zona, staz, tiro) {
  const riga = meteo.tabelle[zona][staz].find(r => tiro >= r.da && tiro <= r.a);
  return { testo: riga.testo, opzioni: riga.testo.split(' / ').map(alt => alt.split(' + ')) };
}
function effettiMeteo(meteo, voci) {
  const visti = new Set(), out = [];
  for (const v of voci) { const e = meteo.voci[v]; if (e && !visti.has(e)) { visti.add(e); out.push({ nome: e, voce: v, testo: meteo.effetti[e] }); } }
  return out;
}
const eClima = v => /^(Clima |Arsura$|Afa$|Canicola$|Gelo$|Gelo polare$)/.test(v);
const eCaldo = v => ['Clima caldo', 'Arsura', 'Afa', 'Canicola'].includes(v);
const giornoDi = R => Math.floor(R / ROUND_GIORNO);
// varianti di zona (caselle del pannello Viaggio): oltre 4.500 m, steppa fredda, lontano dalla costa
function conVarianti(camp, meteo, voci, zona, staz) {
  const z = zonaDi(meteo, zona); if (!z) return voci;
  let out = voci.slice();
  for (const v of z.varianti || []) {
    if (!(camp.varianti || {})[v.id] || (v.stagione && v.stagione !== staz)) continue;
    out = out.flatMap(x => v.sostituisci[x] || [x]);
  }
  return [...new Set(out)];
}
function vociScelte(m) { return (m.opzioni[m.scelta] || m.opzioni[0]).slice(); }
// durate del giorno: tempeste e piogge forti 2d4 ore dall'alba; Nebbia che si dirada 1d4 ore dopo l'alba
function durateDelGiorno(c, meteo, rng) {
  const m = c.meteo, g0 = m.giorno * ROUND_GIORNO, voci = vociScelte(m);
  delete m.durata; delete m.nebbia;
  const lunghe = voci.filter(v => meteo.durate.lunghe.includes(v));
  if (lunghe.length) { const ore = tira(meteo.durate.dadi, rng).totale, da = g0 + ALBA * ROUND_ORA;
    m.durata = { voci: lunghe, ore, da, a: Math.min(da + ore * ROUND_ORA, g0 + ROUND_GIORNO) }; }
  if (voci.includes(meteo.durate.nebbia.voce)) { const ore = tira(meteo.durate.nebbia.dadi, rng).totale; m.nebbia = { ore, fino: g0 + (ALBA + ore) * ROUND_ORA }; }
}
function testoDurate(c, m) {
  const p = [];
  if (m.durata) p.push(`${m.durata.voci.join(' + ')} ${m.durata.ore} ore, dalle ${formatoOra(c, m.durata.da)} alle ${formatoOra(c, m.durata.a)}`);
  if (m.nebbia) p.push(`Nebbia fino alle ${formatoOra(c, m.nebbia.fino)}`);
  return p.join('; ');
}
function formatoOra(c, R) { const t = scomponi(c, R); return `${String(t.ore).padStart(2, '0')}:${String(t.min).padStart(2, '0')}`; }
function tiraSotterraneo(c, meteo, rng, tiro) {
  const so = meteo.sotterraneo;
  if (tiro === undefined) tiro = d(100, rng);
  const r = so.righe.find(x => tiro >= x.da && tiro <= x.a);
  c.meteo = { giorno: giornoDi(c.tempo.R), zona: c.zona, stagione: null, tiro: null, testo: so.clima, opzioni: [[so.clima]], scelta: 0, manuale: false,
    sotterraneo: { tiro, nome: r.nome } };
  log(c, `Sotterraneo: ${r.nome} (d% ${tiro}); clima base ${so.clima}`);
  return c;
}
function tiraMeteo(camp, meteo, rng, tiro) {
  const c = clona(camp), g = giornoDi(c.tempo.R);
  if (c.previsioni) c.previsioni.giorni = c.previsioni.giorni.filter(x => x.giorno > g || (tiro === undefined && x.giorno === g));
  if (c.zona === meteo.sotterraneo.zona) return tiraSotterraneo(c, meteo, rng, tiro);
  const staz = stagione(c, meteo, c.tempo.R);
  let previsto = false;
  if (tiro === undefined && c.previsioni && c.previsioni.zona === c.zona) { const p = c.previsioni.giorni.find(x => x.giorno === g); if (p) { tiro = p.tiro; previsto = true; } }
  if (c.previsioni) c.previsioni.giorni = c.previsioni.giorni.filter(x => x.giorno > g);
  if (tiro === undefined) tiro = d(100, rng);
  const e = esitoMeteo(meteo, c.zona, staz, tiro);
  c.meteo = { giorno: g, zona: c.zona, stagione: staz, tiro, testo: e.testo, opzioni: e.opzioni, scelta: 0, manuale: false };
  durateDelGiorno(c, meteo, rng);
  const dur = testoDurate(c, c.meteo);
  log(c, `Meteo: ${e.testo} (d% ${tiro}, ${nomeZona(meteo, c.zona)}, ${nomeStagione(meteo, c.zona, staz)}${previsto ? ', previsto' : ''})` + (dur ? ` — ${dur}` : ''));
  return c;
}
function impostaMeteo(camp, meteo, testoRiga, rng) { // scelta a mano di una riga della tabella corrente
  const c = clona(camp);
  if (c.zona === meteo.sotterraneo.zona) { // nel Sotterraneo si sceglie la condizione
    const r = meteo.sotterraneo.righe.find(x => x.nome === testoRiga); if (!r) throw new Error('condizione del sotterraneo sconosciuta');
    const x = tiraSotterraneo(c, meteo, rng || Math.random, r.da); x.meteo.sotterraneo.tiro = null; x.meteo.manuale = true; return x;
  }
  const staz = stagione(c, meteo, c.tempo.R);
  const riga = meteo.tabelle[c.zona][staz].find(r => r.testo === testoRiga);
  if (!riga) throw new Error('voce del meteo non presente nella tabella');
  const e = esitoMeteo(meteo, c.zona, staz, riga.da);
  c.meteo = { giorno: giornoDi(c.tempo.R), zona: c.zona, stagione: staz, tiro: null, testo: e.testo, opzioni: e.opzioni, scelta: 0, manuale: true };
  durateDelGiorno(c, meteo, rng || Math.random);
  const dur = testoDurate(c, c.meteo);
  log(c, `Meteo impostato: ${e.testo}` + (dur ? ` — ${dur}` : ''));
  return c;
}
// inizio della durata (tempeste e piogge forti) scelto dal GM: ora intera del giorno
function impostaInizioDurata(camp, ora) {
  const c = clona(camp), m = c.meteo;
  if (!m || !m.durata) throw new Error('oggi non c\'è un tempo con durata');
  if (!(Number.isInteger(ora) && ora >= 0 && ora <= 23)) throw new Error('ora non valida');
  const g0 = m.giorno * ROUND_GIORNO; m.durata.da = g0 + ora * ROUND_ORA; m.durata.a = Math.min(m.durata.da + m.durata.ore * ROUND_ORA, g0 + ROUND_GIORNO);
  log(c, `${m.durata.voci.join(' + ')}: dalle ${formatoOra(c, m.durata.da)} alle ${formatoOra(c, m.durata.a)}`);
  return c;
}
function scegliOpzioneMeteo(camp, i) {
  const c = clona(camp);
  if (!c.meteo || i < 0 || i >= c.meteo.opzioni.length) throw new Error('opzione del meteo non valida');
  c.meteo.scelta = i; return c;
}
function cambiaZona(camp, meteo, zona) {
  if (!meteo.tabelle[zona] && zona !== meteo.sotterraneo.zona) throw new Error('zona sconosciuta');
  const c = clona(camp); c.zona = zona; log(c, `Zona climatica: ${nomeZona(meteo, zona)}`);
  if (c.previsioni && c.previsioni.giorni.length) log(c, 'Previsioni del tempo cancellate (zona cambiata)');
  c.previsioni = null;
  return c;
}
function impostaVariante(camp, meteo, id, valore) {
  const z = zonaDi(meteo, camp.zona), v = z && (z.varianti || []).find(x => x.id === id);
  if (!v && id !== 'acqua_dolce') throw new Error('variante non valida per questa zona');
  const c = clona(camp); c.varianti = { ...(c.varianti || {}), [id]: !!valore };
  log(c, `${v ? v.nome : 'acqua dolce per pescare'}: ${valore ? 'sì' : 'no'}`);
  return c;
}
// «Nuova zona di gallerie» (Sotterraneo): nuovo tiro della condizione
function nuovaZonaGallerie(camp, meteo, rng, tiro) {
  if (camp.zona !== meteo.sotterraneo.zona) throw new Error('solo nel Sotterraneo');
  return tiraSotterraneo(clona(camp), meteo, rng, tiro);
}
const nomeZona = (meteo, z) => { const x = zonaDi(meteo, z); return x ? `${x.n}. ${x.nome}` : z; };
const nomeStagione = (meteo, z, s) => s === null ? 'senza stagione' : ((meteo.stagioni[z] || []).find(x => x.id === s) || { nome: s }).nome;
// voci in vigore a un'ora del giorno (R): durate finite (clima base = prima riga), Nebbia diradata, Arsura e Canicola
// solo dalle 10 alle 18 (altrimenti Clima caldo), notti fredde dei deserti, varianti di zona
function vociAllOra(camp, meteo, R) {
  const m = camp.meteo; if (!m) return [];
  if (R === undefined) R = camp.tempo.R;
  if (m.sotterraneo) return [...vociScelte(m), m.sotterraneo.nome];
  const tab = m.stagione && meteo.tabelle[m.zona] && meteo.tabelle[m.zona][m.stagione];
  const base = tab ? tab[0].testo.split(' + ') : [];
  let voci = vociScelte(m), via = [];
  if (giornoDi(R) === m.giorno) {
    if (m.durata && !(R >= m.durata.da && R < m.durata.a)) via.push(...m.durata.voci);
    if (m.nebbia && R >= m.nebbia.fino) via.push('Nebbia');
  }
  if (via.length) { voci = voci.filter(v => !via.includes(v)); if (!voci.some(eClima)) voci = [...base.filter(b => !via.includes(b)), ...voci]; }
  const h = scomponi(camp, R).ore, ar = meteo.durate.arsura;
  voci = voci.map(v => (v === ar.voce || v === 'Canicola') && !(h >= ar.da && h < ar.a) ? ar.altrimenti : v);
  const z = zonaDi(meteo, m.zona);
  if (z && z.notti_fredde) {
    const nf = meteo.notti_fredde, notte = h >= nf.notte[0] || h < nf.notte[1], tiepido = nf.tiepido.some(([a, b]) => h >= a && h < b);
    const clima = voci.find(eClima), altri = voci.filter(v => !eClima(v));
    if (notte) voci = ['Clima freddo', ...altri];
    else if (tiepido && (!clima || eCaldo(clima))) voci = ['Clima caldo', ...altri];
  }
  return conVarianti(camp, meteo, [...new Set(voci)], m.zona, m.stagione);
}
function vociDelGiorno(camp, meteo) {
  const m = camp.meteo; if (!m) return [];
  return m.sotterraneo ? [...vociScelte(m), m.sotterraneo.nome] : conVarianti(camp, meteo, vociScelte(m), m.zona, m.stagione);
}
// stato del mare (coste, mare aperto, oceano) dal tempo in vigore
function statoMare(camp, meteo, voci) {
  const z = zonaDi(meteo, camp.zona); if (!z || !z.mare) return null;
  voci = voci || vociAllOra(camp, meteo);
  let s = meteo.mare.find(x => !x.quando.length);
  for (const x of meteo.mare) if (x.quando.some(v => voci.includes(v))) s = x;
  return s;
}
function meteoCorrente(camp, meteo) {
  if (!camp.meteo) return null;
  const voci = vociDelGiorno(camp, meteo), ora = vociAllOra(camp, meteo);
  return { ...camp.meteo, voci, effetti: effettiMeteo(meteo, [...voci, ...ora]), ora, effettiOra: effettiMeteo(meteo, ora), durate: testoDurate(camp, camp.meteo), mare: statoMare(camp, meteo, ora) };
}
// Predire il tempo (Sopravvivenza CD 15, +1 giorno ogni 5 punti oltre): i giorni seguenti si tirano subito
function prediciTempo(camp, meteo, rng, totale) {
  if (!Number.isInteger(totale)) throw new Error('totale non valido');
  if (camp.zona === meteo.sotterraneo.zona) throw new Error('nel Sotterraneo il tempo atmosferico non c\'è');
  const c = clona(camp), p = meteo.predire;
  if (totale < p.cd) { log(c, `Predire il tempo: ${totale}, fallito (CD ${p.cd})`); return c; }
  const n = 1 + Math.floor((totale - p.cd) / p.ogni), g = giornoDi(c.tempo.R);
  const vecchi = c.previsioni && c.previsioni.zona === c.zona ? c.previsioni.giorni : [];
  const giorni = [];
  for (let k = 1; k <= n; k++) {
    const gg = g + k, R = gg * ROUND_GIORNO, staz = stagione(c, meteo, R), es = vecchi.find(x => x.giorno === gg);
    const tiro = es ? es.tiro : d(100, rng);
    giorni.push({ giorno: gg, tiro, stagione: staz, testo: esitoMeteo(meteo, c.zona, staz, tiro).testo });
  }
  for (const v of vecchi) if (!giorni.some(x => x.giorno === v.giorno)) giorni.push(v);
  giorni.sort((a, b) => a.giorno - b.giorno);
  c.previsioni = { zona: c.zona, giorni };
  log(c, `Predire il tempo: ${totale}, ${n} ${n === 1 ? 'giorno' : 'giorni'}: ` + giorni.slice(0, n).map(x => `${formatoData(c, x.giorno * ROUND_GIORNO, false)} ${x.testo}`).join('; '));
  return c;
}
// righe del log quando il tempo cambia durante il giorno (fine della durata, Nebbia diradata)
function cambiMeteoNelGiorno(c, meteo, da, a) {
  const m = c.meteo; if (!m || m.sotterraneo) return;
  if (m.durata && da < m.durata.da && a >= m.durata.da && m.durata.da > m.giorno * ROUND_GIORNO + 0) log(c, `Comincia: ${m.durata.voci.join(' + ')}`);
  if (m.durata && da < m.durata.a && a >= m.durata.a && m.durata.a < (m.giorno + 1) * ROUND_GIORNO) log(c, `Finisce ${m.durata.voci.join(' + ')}: ora ${vociAllOra(c, meteo, m.durata.a).join(' + ')}`);
  if (m.nebbia && da < m.nebbia.fino && a >= m.nebbia.fino) log(c, `La Nebbia si dirada: ora ${vociAllOra(c, meteo, m.nebbia.fino).join(' + ')}`);
}

// ------------------------------------------------------------------ campagne
const IMPOSTAZIONI = { scorte: true, xp: false, pf_nemici: false, timer: false, timer_tv: false, soglia_timer: 0,
  tv_xn: true, tv_fuori: 'barrate', tv_ora: false, tv_meteo: false, tv_solo_combattimento: true, f10: false, tema: 'scuro' };
// dati: {nome, calendario, anno:{numero, etichetta}, partenza:{mese, giorno, ore, min, sett}, zona, pg:[schede], accompagnatori (senza nome),
//        persone:[nomi degli accompagnatori], cibo, acqua, foraggio, impostazioni}
function creaCampagna(dati, meteo, rng, oraReale) {
  const err = [];
  if (!dati.nome || !String(dati.nome).trim()) err.push('nome della campagna mancante');
  const cal = dati.calendario && dati.calendario.tipo === 'personalizzato' ? clona(dati.calendario) : calendarioReale();
  err.push(...controllaCalendario(cal));
  if (!Number.isInteger(dati.anno && dati.anno.numero)) err.push('anno non valido');
  if (ZONE_VECCHIE[dati.zona]) dati = { ...dati, zona: ZONE_VECCHIE[dati.zona] };
  if (!zonaDi(meteo, dati.zona)) err.push('zona climatica non valida');
  if (dati.foraggio === undefined) dati = { ...dati, foraggio: 0 };
  for (const k of ['accompagnatori', 'cibo', 'acqua', 'foraggio']) if (!(Number.isInteger(dati[k]) && dati[k] >= 0)) err.push(`${k}: numero non valido`);
  if (err.length) throw new Error(err.join('; '));
  const p = dati.partenza || {};
  const camp = {
    formato: FORMATO, id: (oraReale || 0).toString(36) + nuovoId(rng), nome: String(dati.nome).trim(), creata: oraReale || 0, modificata: oraReale || 0,
    calendario: cal, anno: { base: dati.anno.numero, etichetta: (dati.anno.etichetta || '').trim() },
    tempo: { R: 0 }, zona: dati.zona, varianti: {}, meteo: null, previsioni: null,
    scorte: { cibo: dati.cibo, acqua: dati.acqua, foraggio: dati.foraggio, cibo_avariato: 0, acqua_impura: 0, recipienti: true }, razionamenti: [], foraggiato: null,
    compagnia: { senza_nome: dati.accompagnatori, persone: [], animali: [] },
    pg: [], combattimento: null, coda: [], log: [], impostazioni: { ...IMPOSTAZIONI, ...(dati.impostazioni || {}) }, png: [], incontri: [],
    modelli: [], luci: [], promemoria: [], tiri: [], eventi: { tabelle: [], schede: [], attesa: [] },
    ...CAMPI_3B(),
  };
  camp.tempo.R = tempoAssoluto(camp, dati.anno.numero, p.mese || 0, p.giorno || 1, p.ore || 0, p.min || 0);
  const L = cal.settimana ? cal.settimana.length : 0;
  if (L) { const N = Math.floor(camp.tempo.R / ROUND_GIORNO); camp.calendario.settimana0 = ((((p.sett || 0) - N) % L) + L) % L; }
  let c = camp;
  for (const s of dati.pg || []) c = aggiungiPG(c, s, rng);
  for (const n of dati.persone || []) if (String(n.nome || n).trim()) c = aggiungiAccompagnatore(c, typeof n === 'string' ? { nome: n } : n);
  log(c, `Campagna creata: ${c.nome}, ${formatoData(c)}`);
  return tiraMeteo(c, meteo, rng);
}
// Build 3b: medicinali ed erbe miste del gruppo (AC3-4, AC4-2), viaggio e marcia (AC5), aree degli incontri casuali (AC6), combattimenti finiti (pronto soccorso)
const AREE_GUIDA = [['Terre selvagge', 20, null], ['Caverne e sotterranei', 15, null], ['Montagna', 10, ['nelle grotte', 20]], ['Bosco', 10, null],
  ['Campagna e colline; strade di collegamento', 5, null], ['Deserto o desolazione', 5, ['in oasi e rovine', 30]]];
function areeGuida() { return AREE_GUIDA.map(([nome, perc, sp], i) => ({ id: 'ar' + (i + 1), nome, perc, speciale: sp ? { nome: sp[0], perc: sp[1] } : null, righe: [] })); }
function CAMPI_3B() { return { medicinali: { attivo: false, n: 0 }, erbe: { attivo: false, n: 0, med_giorno: null, enigma_R: null }, n_comb: 0,
  viaggio: { oggi: null, accumulo: 0, tirato: false, incontro_in: null, area: null, speciale: false, attivo: null, ultima: null }, stallaggio: null }; }
function duplicaCampagna(camp, rng, oraReale) {
  const c = clona(camp); c.id = (oraReale || 0).toString(36) + nuovoId(rng); c.nome = camp.nome + ' (copia)'; c.creata = c.modificata = oraReale || 0; return c;
}
// tipo: 'campagna' (con le schede condivise usate dagli incontri e dai combattimenti), 'tutto' ({campagne, bestiario}), 'bestiario'
// condivise: un elenco di mostri (Build 2b) oppure {mostri, generici} (PNG generici, Build 2b rivista)
function esporta(oggetto, tipo, condivise) {
  const c = Array.isArray(condivise) ? { mostri: condivise } : condivise || {};
  return JSON.stringify({ formato: FORMATO, tipo, dati: oggetto, ...(c.mostri && c.mostri.length ? { mostri: c.mostri } : {}), ...(c.generici && c.generici.length ? { generici: c.generici } : {}) }, null, 1);
}
// schede del bestiario condiviso (fonte 'mostro' o 'generico') a cui la campagna fa riferimento (incontri e righe dell'iniziativa)
function idUsati(camp, fonte) {
  const ids = new Set();
  for (const i of camp.incontri || []) for (const p of i.partecipanti) if (p.rif && p.rif.fonte === fonte) ids.add(p.rif.id);
  if (camp.combattimento) for (const r of Object.values(camp.combattimento.righe)) if (r.rif && r.rif.fonte === fonte) ids.add(r.rif.id);
  return ids;
}
function mostriUsati(camp, bestiario) { const ids = idUsati(camp, 'mostro'); return (bestiario || []).filter(m => ids.has(m.id)); }
function condiviseUsate(camp, best) { const im = idUsati(camp, 'mostro'), ig = idUsati(camp, 'generico');
  return { mostri: ((best && best.mostri) || []).filter(m => im.has(m.id)), generici: ((best && best.generici) || []).filter(m => ig.has(m.id)) }; }
function importa(testo) {
  let j; try { j = JSON.parse(testo); } catch (e) { throw new Error('il file non è un JSON valido'); }
  if (!j || j.formato !== FORMATO) throw new Error('formato non riconosciuto (atteso ' + FORMATO + ')');
  const lista = j.tipo === 'tutto' ? j.dati.campagne : j.tipo === 'campagna' ? [j.dati] : j.tipo === 'bestiario' ? [] : null;
  if (!lista) throw new Error('contenuto non riconosciuto');
  for (const c of lista) if (!c || c.formato !== FORMATO || !c.id || !c.calendario || !c.tempo) throw new Error('campagna non valida nel file');
  const da = k => j.tipo === 'bestiario' ? (j.dati && j.dati[k]) : j.tipo === 'tutto' ? (j.dati.bestiario && j.dati.bestiario[k]) : j[k];
  const mostri = da('mostri'), generici = da('generici');
  for (const [l, n] of [[mostri, 'mostri'], [generici, 'PNG generici']]) if (l && (!Array.isArray(l) || l.some(m => !m || !m.id || !m.nome))) throw new Error(n + ' non validi nel file');
  // AF: PNG delle campagne in un file di solo bestiario: [{ campagna: { id, nome }, schede: [...] }]
  const png = j.tipo === 'bestiario' && j.dati && Array.isArray(j.dati.png) ? j.dati.png : [];
  for (const g of png) if (!g || !g.campagna || !g.campagna.id || !Array.isArray(g.schede) || g.schede.some(m => !m || !m.id || !m.nome)) throw new Error('PNG delle campagne non validi nel file');
  return { tipo: j.tipo, campagne: lista.map(migra), mostri: mostri || [], generici: generici || [], png: clona(png) };
}
// AF «Esporta bestiario»: scelta = { mostri: bool, generici: bool, campagne: [id…] }; campagne = [{ id, nome, png }]
function esportaBestiario(best, campagne, scelta) {
  const dati = {};
  if (scelta.mostri) dati.mostri = clona(best.mostri || []);
  if (scelta.generici) dati.generici = clona(best.generici || []);
  const png = (campagne || []).filter(c => (scelta.campagne || []).includes(c.id) && (c.png || []).length).map(c => ({ campagna: { id: c.id, nome: c.nome }, schede: clona(c.png) }));
  if (png.length) dati.png = png;
  if (!dati.mostri && !dati.generici && !png.length) throw new Error('scegli almeno una raccolta');
  return JSON.stringify({ formato: FORMATO, tipo: 'bestiario', dati }, null, 1);
}
// AF: PNG importati in una campagna (come i mostri: i mancanti entrano, quelli diversi con lo stesso id entrano come copia «(importato)»)
function importaPNG(camp, schede, rng, ora) {
  const c = clona(camp), u = unisciMostri(c.png || [], schede, rng, ora, false, 'p');
  c.png = u.lista; if (u.aggiunti || u.copie) log(c, `PNG importati: ${u.aggiunti} nuovi` + (u.copie ? `, ${u.copie} come copia` : ''));
  return { camp: c, aggiunti: u.aggiunti, copie: u.copie };
}
function migra(c) { // formato versionato: qui le migrazioni future (schermo-v1 → v2…)
  const x = clona(c);
  x.impostazioni = { ...IMPOSTAZIONI, ...(x.impostazioni || {}) };
  x.coda = x.coda || []; x.log = x.log || []; x.razionamenti = x.razionamenti || [];
  // prima versione della Build 1: Fame e Sete del gruppo → a ogni PG (Z1 rivista il 26/10)
  for (const mal of ['fame', 'sete']) {
    const g = x.scorte[mal] || { giorni_senza: 0, penalita: 0 };
    for (const p of x.pg) if (!p.stato[mal]) p.stato[mal] = { ...g };
    delete x.scorte[mal];
  }
  // Build 2a: malus su PG e righe dell'iniziativa, avvisi del turno
  for (const p of x.pg) p.stato.malus = p.stato.malus || [];
  if (x.combattimento) { x.combattimento.avvisi = x.combattimento.avvisi || []; for (const r of Object.values(x.combattimento.righe)) r.malus = r.malus || []; }
  // Build 2b: PNG e incontri della campagna; righe dell'iniziativa con il riferimento alla scheda e i PF (J9)
  x.png = x.png || []; x.incontri = x.incontri || [];
  const accorda = m => { if (m.tipo === 'dita' && m.dita) m.nome = `Dita perse: ${m.dita.n} (${m.dita.parte}${conLato(m.dita.parte, m.dita.lato)})`;
    if (m.tipo === 'amputazione') m.nome = m.nome.replace(/\b(Mano|Gamba) (sinistr|destr)o\b/, '$1 $2a'); }; // «mano sinistra» (Build 2b)
  for (const p of x.pg) p.stato.malus.forEach(accorda);
  if (x.combattimento) for (const r of Object.values(x.combattimento.righe)) (r.malus || []).forEach(accorda);
  if (x.combattimento) { const cb = x.combattimento; cb.promemoria = cb.promemoria || []; cb.incontro = cb.incontro || null;
    for (const r of Object.values(cb.righe)) { if (r.rif === undefined) r.rif = null; if (r.pf === undefined) r.pf = null; if (r.faticaFinita === undefined) r.faticaFinita = false; } }
  // Build 2c: zone delle Tabelle del Tempo Atmosferico (temperata → 1, desertica → 10, artica → 9) e voci con il nome nuovo
  if (ZONE_VECCHIE[x.zona]) x.zona = ZONE_VECCHIE[x.zona];
  if (x.meteo) { if (ZONE_VECCHIE[x.meteo.zona]) x.meteo.zona = ZONE_VECCHIE[x.meteo.zona];
    x.meteo.opzioni = x.meteo.opzioni.map(o => o.map(v => VOCI_VECCHIE[v] || v));
    for (const [a, b] of Object.entries(VOCI_VECCHIE)) x.meteo.testo = x.meteo.testo.split(a).join(b); }
  x.varianti = x.varianti || {}; if (x.previsioni === undefined) x.previsioni = null; if (x.foraggiato === undefined) x.foraggiato = null;
  // Build 2c: compagnia (gli accompagnatori come numero diventano «senza nome») e scorte nuove
  if (!x.compagnia) x.compagnia = { senza_nome: (x.scorte && x.scorte.accompagnatori) || 0, persone: [], animali: [] };
  delete x.scorte.accompagnatori;
  for (const [k, v] of [['foraggio', 0], ['cibo_avariato', 0], ['acqua_impura', 0], ['recipienti', true]]) if (x.scorte[k] === undefined) x.scorte[k] = v;
  for (const r of x.razionamenti) { if (r.k === undefined) r.k = 1; if (r.gratis === undefined) r.gratis = null; }
  if (x.combattimento) for (const r of Object.values(x.combattimento.righe)) if (r.alleato === undefined) r.alleato = false;
  // Build 3a: modelli della finestra Malus/Bonus, fonti di luce, promemoria, storico dei dadi
  for (const k of ['modelli', 'luci', 'promemoria', 'tiri']) x[k] = x[k] || [];
  // Build 3b: medicinali, erbe miste, viaggio, aree degli incontri casuali (spenti finché il GM non li accende)
  const n3 = CAMPI_3B(); for (const k of Object.keys(n3)) if (x[k] === undefined) x[k] = n3[k];
  // Build 5a: classi del PG, riserva del Rifiatare per dado, contatori
  x.contatori = x.contatori || [];
  for (const p of x.pg) { sincronizzaClassi(p.scheda); riservaRif(p); p.contatori = p.contatori || []; }
  // Build 5b: descrizione e ricompense degli incontri, ordine
  for (const i of x.incontri || []) migraIncontro(i); if (!x.ordine_incontri) x.ordine_incontri = 'manuale';
  for (const p of x.pg) for (const [k, v] of [['cerusico', 0], ['erborista', false], ['erborista_gradi', 0]]) if (p.scheda[k] === undefined) p.scheda[k] = v;
  migraEventi(x); // Build 5c
  x.contatori_tv = x.contatori_tv || []; // AH
  return x;
}
function log(c, testo) { c.log.push({ R: c.tempo.R, testo }); if (c.log.length > 5000) c.log.splice(0, c.log.length - 5000); }

// ------------------------------------------------------------------ PG
const SCHEDA_VUOTA = { nome: '', giocatore: '', razza: '', classe: '', livello: 1, classi: [], fatica_max: 0, ferita_max: 0,
  rif_dadi: 1, rif_tipo: 8, rif_ripete: false, ca: 10, ca_contatto: 10, ca_sprovvista: 10, dmc: 10, rd: '', resistenze: '', immunita: '',
  tempra: 0, riflessi: 0, volonta: 0, ts_note: '', percezione: 0, intuizione: 0, furtivita: 0,
  abilita_libere: [{ nome: '', valore: 0 }, { nome: '', valore: 0 }], iniziativa: 0, imp_pen: 6, velocita: '', sensi: '', note: '',
  cerusico: 0, erborista: false, erborista_gradi: 0 }; // Build 3b: gradi in Professione (cerusico) ed (erborista)
function controllaScheda(s0) {
  const s = sincronizzaClassi(clona(s0)), err = erroriClassi(s.classi);
  if (!s.nome || !String(s.nome).trim()) err.push('nome mancante');
  for (const k of ['livello', 'fatica_max', 'ferita_max', 'rif_dadi']) if (!(Number.isInteger(s[k]) && s[k] >= (k === 'livello' ? 1 : 0))) err.push(`${k} non valido`);
  if (![4, 6, 8, 10, 12].includes(s.rif_tipo)) err.push('dado del Rifiatare non valido');
  if (![6, 3, 0].includes(s.imp_pen)) err.push('penalità da impreparato: 6, 3 o 0');
  for (const k of ['cerusico', 'erborista_gradi']) if (s[k] !== undefined && !(Number.isInteger(s[k]) && s[k] >= 0)) err.push(`${k === 'cerusico' ? 'gradi in Professione (cerusico)' : 'gradi in Professione (erborista)'} non validi`);
  return err;
}
function aggiungiPG(camp, scheda, rng) {
  const s = sincronizzaClassi({ ...clona(SCHEDA_VUOTA), ...clona(scheda) });
  const err = controllaScheda(s); if (err.length) throw new Error(err.join('; '));
  const c = clona(camp);
  const p = { id: prossimoId(c, 'p'), scheda: s, stato: { fatica: s.fatica_max, ferita: s.ferita_max, temp: [], nonletali: 0, eroe: 1, rif_riserva: s.rif_dadi,
    fame: { giorni_senza: 0, penalita: 0 }, sete: { giorni_senza: 0, penalita: 0 }, malus: [] }, contatori: [] };
  riservaPiena(p); c.pg.push(p);
  log(c, `PG aggiunto: ${s.nome}`);
  return c;
}
// modifica della scheda: i valori correnti restano, limitati ai nuovi massimi
function modificaPG(camp, id, scheda) {
  const c = clona(camp), p = trova(c, id);
  const s = { ...p.scheda, ...clona(scheda) };
  if (!('classi' in scheda) && ('classe' in scheda || 'livello' in scheda || 'rif_tipo' in scheda)) delete s.classi; // chiamate col formato vecchio
  sincronizzaClassi(s);
  const err = controllaScheda(s); if (err.length) throw new Error(err.join('; '));
  const mxPrima = riserveMax(p.scheda), corr = riservaRif(p), mxDopo = riserveMax(s); // AG1-B: i dadi nuovi arrivano pieni
  const st = p.stato;
  if (st.fatica === p.scheda.fatica_max) st.fatica = s.fatica_max;
  if (st.ferita === p.scheda.ferita_max) st.ferita = s.ferita_max;
  st.fatica = Math.min(st.fatica, s.fatica_max); st.ferita = Math.min(st.ferita, s.ferita_max);
  st.rif = Object.fromEntries(Object.keys(mxDopo).map(dv => [dv, Math.min(mxDopo[dv], (corr[dv] || 0) + Math.max(0, mxDopo[dv] - (mxPrima[dv] || 0)))]));
  p.scheda = s; riservaRif(p); return c;
}
function rimuoviPG(camp, id) {
  const c = clona(camp); const p = trova(c, id); c.pg = c.pg.filter(x => x.id !== id); log(c, `PG rimosso: ${p.scheda.nome}`); return c;
}
function trova(c, id) { const p = c.pg.find(x => x.id === id); if (!p) throw new Error('PG non trovato'); return p; }
const totTemp = st => st.temp.reduce((a, t) => a + t.valore, 0);

// Danno: prima i PF temporanei (prima la fonte che scade per prima), poi i Fatica, poi i Ferita.
// Restituisce {camp, feritaGrave: {riga} | null}: la ferita grave si apre ogni volta che i Ferita scendono sotto 0.
function danno(camp, id, n) {
  if (!(Number.isInteger(n) && n > 0)) throw new Error('danno non valido');
  const c = clona(camp), p = trova(c, id), st = p.stato;
  let r = n;
  st.temp.sort((a, b) => (a.scade === null ? Infinity : a.scade) - (b.scade === null ? Infinity : b.scade));
  for (const t of st.temp) { const x = Math.min(t.valore, r); t.valore -= x; r -= x; }
  st.temp = st.temp.filter(t => t.valore > 0);
  const f = Math.min(Math.max(st.fatica, 0), r); st.fatica -= f; r -= f;
  const prima = st.ferita; st.ferita -= r;
  let fg = null;
  if (r > 0 && st.ferita < 0) fg = { riga: Math.max(-15, st.ferita) };
  log(c, `${p.scheda.nome}: ${n} danni` + (fg ? ` — Ferite ${prima} → ${st.ferita}, ferita grave riga ${fg.riga}` : ''));
  return { camp: c, feritaGrave: fg };
}
function dannoNonLetale(camp, id, n) {
  if (!(Number.isInteger(n) && n > 0)) throw new Error('danno non valido');
  const c = clona(camp), p = trova(c, id); p.stato.nonletali += n;
  log(c, `${p.scheda.nome}: ${n} danni non letali (totale ${p.stato.nonletali})`); return c;
}
// stato dei danni non letali rispetto ai Ferita attuali
function statoNonLetali(p) {
  const nl = p.stato.nonletali, fe = p.stato.ferita;
  if (nl <= 0) return null;
  if (nl > fe) return 'Privo di Sensi';
  if (nl === fe) return 'Barcollante';
  return null;
}
// Cura magica o alchemica: prima i Ferita fino al massimo, poi i Fatica. Cura anche altrettanti danni non letali (PF1e).
function cura(camp, id, n) {
  if (!(Number.isInteger(n) && n > 0)) throw new Error('cura non valida');
  const c = clona(camp), p = trova(c, id), st = p.stato, s = p.scheda, mx = massimi(c, p);
  let r = n;
  const fe = Math.min(r, Math.max(0, mx.ferita - st.ferita)); st.ferita += fe; r -= fe;
  const fa = Math.min(r, Math.max(0, mx.fatica - st.fatica)); st.fatica += fa;
  st.nonletali = Math.max(0, st.nonletali - n);
  log(c, `${s.nome}: cura ${n} (Ferite +${fe}, Fatica +${fa})`);
  return c;
}
// PF temporanei: stessa fonte → resta il valore più alto; fonti diverse si sommano. durata in round (null = finché non si usano)
function pfTemporanei(camp, id, fonte, valore, durata) {
  if (!(Number.isInteger(valore) && valore > 0)) throw new Error('valore non valido');
  fonte = String(fonte || '').trim() || 'senza fonte';
  const c = clona(camp), p = trova(c, id), st = p.stato;
  const scade = durata === null || durata === undefined ? null : c.tempo.R + durata;
  const es = st.temp.find(t => t.fonte.toLowerCase() === fonte.toLowerCase());
  if (es) { if (valore > es.valore) { es.valore = valore; es.scade = scade; } }
  else st.temp.push({ fonte, valore, scade });
  log(c, `${p.scheda.nome}: PF temporanei ${valore} (${fonte})` + (es && valore <= es.valore && es.valore !== valore ? ' — resta il valore più alto della stessa fonte' : ''));
  return c;
}
// Rifiatare: n dadi della riserva, solo ai Fatica; con la spunta ripete 1 e 2 quante volte serve (Vol. 1).
function rifiatare(camp, id, n, rng) {
  const c = clona(camp), p = trova(c, id), st = p.stato, s = p.scheda, ris = riservaRif(p);
  let scelta;
  if (typeof n === 'number') {
    if (!(Number.isInteger(n) && n > 0)) throw new Error('numero di dadi non valido');
    if (n > st.rif_riserva) throw new Error('dadi insufficienti nella riserva');
    scelta = sceltaRifiatare(p, n);
  } else {
    scelta = {};
    for (const [dv, k] of Object.entries(n || {})) { if (!(Number.isInteger(k) && k >= 0)) throw new Error('numero di dadi non valido'); if (k > (ris[dv] || 0)) throw new Error('dadi insufficienti nella riserva'); if (k) scelta[dv] = k; }
    if (!sommaRif(scelta)) throw new Error('numero di dadi non valido');
  }
  if (statoNonLetali(p) === 'Privo di Sensi') throw new Error('per Rifiatare il personaggio deve essere cosciente');
  const dadi = [], tipi = Object.keys(scelta).map(Number).sort((a, b) => b - a);
  for (const dv of tipi) for (let i = 0; i < scelta[dv]; i++) { let x = d(dv, rng); if (s.rif_ripete && dv > 2) while (x <= 2) x = d(dv, rng); dadi.push(x); }
  const tirati = dadi.reduce((a, b) => a + b, 0), div = divisoreOrgano(p), tot = Math.floor(tirati / div);
  const prima = st.fatica; st.fatica = Math.min(massimi(c, p).fatica, st.fatica + tot);
  for (const dv of tipi) ris[dv] -= scelta[dv]; st.rif_riserva = sommaRif(ris);
  log(c, `${s.nome}: Rifiatare ${tipi.map(dv => `${scelta[dv]}d${dv}`).join(' + ')} = ${tirati} [${dadi.join(', ')}]` + (div > 1 ? ` ÷ ${div} (organo compromesso) = ${tot}` : '') + ` — Fatica ${prima} → ${st.fatica}`);
  return { camp: c, dadi, totale: tot, tirati, divisore: div };
}
function puntoEroe(camp, id, valore) {
  const c = clona(camp), p = trova(c, id); p.stato.eroe = valore ? 1 : 0; return c;
}
// ------------------------------------------------------------------ tempo
// Avanza l'orologio di `dR` round: scadenze dei PF temporanei, recupero dei non letali (1 all'ora),
// cambi di giorno (scorte e meteo). Gli avvisi che chiedono un'azione del GM vanno in camp.coda.
function avanza(camp, dR, meteo, rng, motivo, opz) {
  if (!(Number.isInteger(dR) && dR >= 0)) throw new Error('avanzamento non valido');
  let c = clona(camp);
  const R0 = c.tempo.R, R1 = R0 + dR;
  // cambi di giorno nell'ordine, ognuno con il suo istante
  const g0 = Math.floor(R0 / ROUND_GIORNO), g1 = Math.floor(R1 / ROUND_GIORNO);
  const istanti = [];
  for (let g = g0 + 1; g <= g1; g++) istanti.push(g * ROUND_GIORNO);
  istanti.push(R1);
  let prec = R0;
  for (const t of istanti) {
    c.tempo.R = t;
    scadenzeTemp(c, prec, t);
    recuperoNonLetali(c, prec, t);
    cambiMeteoNelGiorno(c, meteo, prec, t);
    tempoMalus(c, prec, t, rng, !!(opz && opz.daTurno));
    luciTempo(c, meteo, STRUMENTI, prec, t, rng);
    promemoriaTempo(c, prec, t);
    contatoriTempo(c, prec, t); // AG1-D
    contatoriTVTempo(c, prec, t, !!(opz && opz.daTurno)); // AH
    eventiTempo(c, prec, t, rng, !!(opz && opz.marcia)); // AG4-B
    if (t % ROUND_GIORNO === 0 && t > prec) { c = cambioGiorno(c, meteo, rng); }
    prec = t;
  }
  if (motivo) log(c, `${motivo}: +${formatoDurata(dR)} → ${formatoData(c)}`);
  return c;
}
function scadenzeTemp(c, da, a) {
  for (const p of c.pg) {
    const scaduti = p.stato.temp.filter(t => t.scade !== null && t.scade <= a);
    for (const t of scaduti) log(c, `${p.scheda.nome}: scadono i PF temporanei (${t.fonte}, ${t.valore})`);
    p.stato.temp = p.stato.temp.filter(t => !(t.scade !== null && t.scade <= a));
  }
}
function recuperoNonLetali(c, da, a) {
  const ore = Math.floor(a / ROUND_ORA) - Math.floor(da / ROUND_ORA);
  if (ore > 0) for (const p of c.pg) p.stato.nonletali = Math.max(0, p.stato.nonletali - ore);
}
function vaiA(camp, R, meteo, rng, motivo) {
  if (R < camp.tempo.R) throw new Error('il tempo non torna indietro');
  return avanza(camp, R - camp.tempo.R, meteo, rng, motivo);
}
// Riposo 8 ore: avanza l'orologio, poi Fatica al massimo, +1 Ferita per livello, riserva del Rifiatare piena. Il Punto eroe non cambia.
// Un solo riposo nelle 24 ore (Massy, 26/10): il successivo si può fare 24 ore dopo l'inizio del precedente;
// se il precedente è passato a cavallo di due giorni, il giorno dopo anche prima, ma non prima di 12 ore dalla sua fine.
const DURATA_RIPOSO = 8 * ROUND_ORA;
function riposoPossibileDa(p) {
  const u = p.stato.ultimo_riposo; if (!u) return null;
  const aCavallo = Math.floor(u.inizio / ROUND_GIORNO) !== Math.floor((u.fine - 1) / ROUND_GIORNO);
  return aCavallo ? Math.min(u.inizio + ROUND_GIORNO, u.fine + 12 * ROUND_ORA) : u.inizio + ROUND_GIORNO;
}
function puoRiposare(camp, p, R) {
  const da = riposoPossibileDa(p); if (R === undefined) R = camp.tempo.R;
  return { ok: da === null || R >= da, da };
}
function riposo(camp, meteo, rng, ids, opz) {
  opz = opz || {};
  const totale = !!opz.totale, DUR = totale ? ROUND_GIORNO : DURATA_RIPOSO, k = totale ? 2 : 1;
  const scelti = camp.pg.filter(p => !ids || ids.includes(p.id));
  if (!scelti.length) throw new Error('nessun PG scelto per il riposo');
  for (const p of scelti) { const r = puoRiposare(camp, p);
    if (!r.ok) throw new Error(`${p.scheda.nome} ha già riposato: di nuovo da ${formatoData(camp, r.da)}`); }
  const as = opz.assistenza && Object.keys(opz.assistenza.esiti || {}).length ? opz.assistenza : null;
  if (as) { // AC3-3 assistenza continua del cerusico: fino a 5 pazienti fra chi riposa, non sé stesso
    const paz = Object.keys(as.esiti), P3 = pront().cerusico.assistenza;
    if (!trova(camp, as.chi)) throw new Error('chi assiste?');
    if (paz.includes(as.chi)) throw new Error('un cerusico non può assistere sé stesso');
    if (paz.length > P3.massimo) throw new Error(`al massimo ${P3.massimo} pazienti`);
    for (const x of paz) { if (!scelti.some(p => p.id === x)) throw new Error('i pazienti devono riposare'); if (!Number.isInteger(as.esiti[x])) throw new Error('risultato della prova mancante'); }
  }
  const inizio = camp.tempo.R;
  // AG4-B: un tiro per ogni riposo sulle tabelle con i tiri automatici; se esce un evento il riposo si ferma a quell'ora
  const c0 = clona(camp), ev = riposoEventi(c0, rng, DUR / ROUND_ORA);
  if (ev) {
    let c = avanza(c0, ev.h * ROUND_ORA, meteo, rng, `${totale ? 'Riposo totale' : 'Riposo'} fermato alla ${ev.h}ª ora`);
    const q = avvisoEvento(c, ev.t, rng, c.tempo.R, 'riposo');
    c.riposo_sospeso = { ids: scelti.map(p => p.id), opz: { totale, assistenza: opz.assistenza || null, stanze: opz.stanze || null }, inizio, resta: DUR - ev.h * ROUND_ORA, q: q.id };
    c.coda.push({ id: prossimoId(c, 'q'), R: c.tempo.R, tipo: 'riposo', testo: `Riposo fermato dall'evento alla ${ev.h}ª ora (${scelti.map(p => p.scheda.nome).join(', ')}): riprendilo per il recupero, oppure interrompilo.` });
    return c;
  }
  let c = avanza(c0, DUR, meteo, rng, totale ? 'Riposo totale (24 ore)' : 'Riposo 8 ore');
  return concludiRiposo(c, scelti.map(p => p.id), opz, inizio, DUR, k, as, rng);
}
function concludiRiposo(c, ids, opz, inizio, DUR, k, as, rng) {
  const totale = !!opz.totale, scelti = c.pg.filter(p => ids.includes(p.id));
  const assistiti = new Set(), recCar = {};
  if (as) {
    const paz = Object.keys(as.esiti), cd = pront().cerusico.assistenza.cd_base + paz.length, med = usaMedicinali(c, paz.length);
    for (const x of paz) { const ok = as.esiti[x] >= cd; if (ok) assistiti.add(x);
      log(c, `Assistenza continua di ${trova(c, as.chi).scheda.nome} a ${trova(c, x).scheda.nome}: Professione (cerusico) ${as.esiti[x]} su CD ${cd} ${ok ? 'riuscita' : 'fallita'}`); }
    log(c, `Assistenza continua: ${med}`);
  }
  for (const p of c.pg) {
    if (!scelti.some(x => x.id === p.id)) continue;
    const s = p.scheda, st = p.stato, mx = massimi(c, p), div = divisoreOrgano(p);
    st.fatica = div > 1 ? Math.min(mx.fatica, st.fatica + Math.floor(Math.max(0, mx.fatica - st.fatica) / div)) : mx.fatica;
    const kk = k * (assistiti.has(p.id) ? 2 : 1); recCar[p.id] = kk;
    st.ferita = Math.min(mx.ferita, st.ferita + s.livello * kk); riservaPiena(p);
    if (div > 1) log(c, `${s.nome}: organo compromesso, Punti Fatica recuperati ÷ ${div}`);
    st.ultimo_riposo = { inizio, fine: inizio + DUR };
    for (const m of st.malus.filter(m => m.finoRiposo)) togliDaElenco(c, st.malus, m, `${s.nome}: ${m.nome} fa effetto al risveglio (${m.mods && m.mods.altro ? m.mods.altro : 'prima di coricarsi'})`);
    for (const m of st.malus.filter(m => m.tipo === 'condizione' && ['Affaticato', 'Esausto'].includes(m.nome) && !daFameSete(m)))
      togliDaElenco(c, st.malus, m, `${s.nome}: il riposo toglie ${m.nome}`);
  }
  log(c, `Riposo${totale ? ' totale' : ''} (${scelti.map(p => p.scheda.nome).join(', ')}): Fatica al massimo, +${k} Ferita per livello${assistiti.size ? ` (×2 con l'assistenza: ${[...assistiti].map(x => trova(c, x).scheda.nome).join(', ')})` : ''}, riserva del Rifiatare piena`);
  // AC3-9 danni alle caratteristiche: l'app non tiene i punteggi, il log dice quanto si recupera
  const gruppi = {}; for (const p of scelti) (gruppi[recCar[p.id]] = gruppi[recCar[p.id]] || []).push(p.scheda.nome);
  log(c, 'Danni alle caratteristiche: ' + Object.entries(gruppi).map(([n, nomi]) => `${nomi.join(', ')} recupera${nomi.length > 1 ? 'no' : ''} ${n} a ciascuna caratteristica`).join('; '));
  ricaricaContatori(c, 'riposo', scelti.map(p => p.id)); // AG1-C
  if (opz.stanze) stanzeLocanda(c, opz.stanze, rng);
  return c;
}
// Z8-8: «Riprendi il riposo» (finisce le ore che mancano, recupero pieno) · «Interrompi» (niente recupero, non conta per il limite)
function riprendiRiposo(camp, meteo, rng) {
  const s = camp.riposo_sospeso; if (!s) throw new Error('nessun riposo fermato');
  let c = clona(camp); c.riposo_sospeso = null; c.coda = c.coda.filter(q => q.tipo !== 'riposo');
  const DUR = s.opz.totale ? ROUND_GIORNO : DURATA_RIPOSO, k = s.opz.totale ? 2 : 1;
  c = avanza(c, s.resta, meteo, rng, 'Il riposo riprende');
  const as = s.opz.assistenza && Object.keys(s.opz.assistenza.esiti || {}).length ? s.opz.assistenza : null;
  return concludiRiposo(c, s.ids.filter(id => c.pg.some(p => p.id === id)), s.opz, s.inizio, DUR, k, as, rng);
}
function interrompiRiposo(camp) {
  if (!camp.riposo_sospeso) throw new Error('nessun riposo fermato');
  const c = clona(camp); c.riposo_sospeso = null; c.coda = c.coda.filter(q => q.tipo !== 'riposo'); log(c, 'Riposo interrotto: nessun recupero'); return c;
}

// ------------------------------------------------------------------ scorte (Tabelle del Tempo Atmosferico, Cap. 4; AA2) e compagnia (AA3)
const STATO_FS = () => ({ fame: { giorni_senza: 0, penalita: 0 }, sete: { giorni_senza: 0, penalita: 0 } });
function compagnia(c) { return c.compagnia || { senza_nome: 0, persone: [], animali: [] }; }
// accompagnatori (con e senza nome): mangiano e bevono come i PG; contano per gli XP «con gli accompagnatori»
function numeroAccompagnatori(c) { const k = compagnia(c); return k.senza_nome + k.persone.length; }
function consumoGiornaliero(camp) { return camp.pg.length + numeroAccompagnatori(camp); } // persone che mangiano (senza gli animali)
// moltiplicatore dell'acqua del giorno (Arsura o Afa ×2, Canicola ×3)
function moltiplicatoreAcqua(camp, meteo) {
  const voci = vociDelGiorno(camp, meteo); let k = 1;
  for (const v of voci) k = Math.max(k, meteo.acqua.moltiplicatori[v] || 1);
  return k;
}
// chi consuma una scorta: [{chiave, nome, tipo, n, bisogno (per unità), stato}]
function consumatori(c, scorta, k, giorno) {
  const out = [], kc = compagnia(c), g = giorno === undefined ? giornoDi(c.tempo.R) : giorno;
  const pasto = (st, cosa) => st && st.pasto && st.pasto.giorno === g && (cosa === 'cibo' || st.pasto.bere);
  const stalla = a => c.stallaggio && c.stallaggio.giorno === g && c.stallaggio.ids.includes(a.id);
  if (scorta !== 'foraggio') {
    const b = scorta === 'acqua' ? k : 1;
    for (const p of c.pg) if (!pasto(p.stato, scorta)) out.push({ chiave: 'pg:' + p.id, nome: p.scheda.nome, tipo: 'pg', n: 1, bisogno: b, stato: p.stato });
    for (const a of kc.persone) out.push({ chiave: 'acc:' + a.id, nome: a.nome, tipo: 'acc', n: 1, bisogno: b, stato: a.stato });
    if (kc.senza_nome) out.push({ chiave: 'senza', nome: 'accompagnatori senza nome', tipo: 'senza', n: kc.senza_nome, bisogno: b, stato: null });
  }
  for (const a of kc.animali) {
    if (stalla(a)) continue;
    if (scorta === 'acqua' && !a.trova_acqua && a.acqua > 0) out.push({ chiave: 'ani:' + a.id, nome: a.nome, tipo: 'animale', n: 1, bisogno: a.acqua * k, stato: a.stato });
    if (scorta !== 'acqua' && !a.trova_cibo && a.cibo > 0 && (a.mangia === 'razioni') === (scorta === 'cibo')) out.push({ chiave: 'ani:' + a.id, nome: a.nome, tipo: 'animale', n: 1, bisogno: a.cibo, stato: a.stato });
  }
  return out;
}
function fabbisogno(c, scorta, k) { return consumatori(c, scorta, k || 1).reduce((s, x) => s + x.bisogno * x.n, 0); }
function bastanoPer(camp, chi, k) { const f = fabbisogno(camp, chi, k); return f ? Math.floor(camp.scorte[chi] / f) : Infinity; }
const NOMI_SCORTA = { cibo: 'cibo', acqua: 'acqua', foraggio: 'foraggio', cibo_avariato: 'cibo avariato', acqua_impura: 'acqua da purificare' };
function modificaScorta(camp, chi, delta) {
  if (!NOMI_SCORTA[chi] || !Number.isInteger(delta)) throw new Error('scorta non valida');
  const c = clona(camp); c.scorte[chi] = Math.max(0, (c.scorte[chi] || 0) + delta);
  log(c, `Scorta di ${NOMI_SCORTA[chi]}: ${delta > 0 ? '+' : ''}${delta} → ${c.scorte[chi]}`); return c;
}
function impostaAccompagnatori(camp, n) { // accompagnatori senza nome
  if (!(Number.isInteger(n) && n >= 0)) throw new Error('numero non valido');
  const c = clona(camp); c.compagnia = compagnia(c); c.compagnia.senza_nome = n; return c;
}
function impostaRecipienti(camp, si) { const c = clona(camp); c.scorte.recipienti = !!si; log(c, `Recipienti per la pioggia: ${si ? 'sì' : 'no'}`); return c; }
// ---- compagnia: accompagnatori con nome e animali
function pulisciRif(r) { return r && r.fonte && r.id ? { fonte: r.fonte, id: r.id } : null; }
function aggiungiAccompagnatore(camp, d) {
  if (!d || !String(d.nome || '').trim()) throw new Error('nome mancante');
  const c = clona(camp); c.compagnia = compagnia(c);
  const a = { id: prossimoId(c, 'a'), nome: String(d.nome).trim(), ruolo: String(d.ruolo || '').trim(), rif: pulisciRif(d.rif), stato: STATO_FS() };
  c.compagnia.persone.push(a); log(c, `Compagnia: ${a.nome}${a.ruolo ? ` (${a.ruolo})` : ''} si unisce`); return c;
}
function modificaAccompagnatore(camp, id, d) {
  const c = clona(camp), a = compagnia(c).persone.find(x => x.id === id); if (!a) throw new Error('accompagnatore non trovato');
  if (d.nome !== undefined) { if (!String(d.nome).trim()) throw new Error('nome mancante'); a.nome = String(d.nome).trim(); }
  if (d.ruolo !== undefined) a.ruolo = String(d.ruolo).trim();
  if (d.rif !== undefined) a.rif = pulisciRif(d.rif);
  return c;
}
function togliAccompagnatore(camp, id, motivo) {
  const c = clona(camp), k = compagnia(c), a = k.persone.find(x => x.id === id); if (!a) throw new Error('accompagnatore non trovato');
  k.persone = k.persone.filter(x => x !== a);
  for (const an of k.animali) if (an.padrone === 'acc:' + id) an.padrone = '';
  log(c, `Compagnia: ${a.nome} lascia il gruppo${motivo ? ` (${motivo})` : ''}`); return c;
}
const TIPI_ANIMALE = { cavalcatura: 'cavalcatura', compagno: 'compagno animale' };
function controllaAnimale(c, d) {
  if (!String(d.nome || '').trim()) throw new Error('nome mancante');
  if (!TIPI_ANIMALE[d.tipo]) throw new Error('tipo non valido');
  if (!['foraggio', 'razioni'].includes(d.mangia)) throw new Error('scegli se mangia foraggio o razioni');
  for (const k of ['cibo', 'acqua']) if (!(Number.isInteger(d[k]) && d[k] >= 0 && d[k] <= 20)) throw new Error(`razioni di ${k} non valide`);
  if (d.padrone && !(d.padrone.startsWith('pg:') ? c.pg.some(p => 'pg:' + p.id === d.padrone) : compagnia(c).persone.some(a => 'acc:' + a.id === d.padrone))) throw new Error('padrone non trovato');
}
function aggiungiAnimale(camp, d) {
  const c = clona(camp); c.compagnia = compagnia(c);
  const x = { tipo: 'cavalcatura', mangia: 'foraggio', cibo: 1, acqua: 1, trova_cibo: false, trova_acqua: false, padrone: '', ...d };
  controllaAnimale(c, x);
  const a = { id: prossimoId(c, 'b'), nome: String(x.nome).trim(), tipo: x.tipo, padrone: x.padrone || '', rif: pulisciRif(x.rif), mangia: x.mangia,
    cibo: x.cibo, acqua: x.acqua, trova_cibo: !!x.trova_cibo, trova_acqua: !!x.trova_acqua, stato: STATO_FS() };
  c.compagnia.animali.push(a); log(c, `Compagnia: ${a.nome} (${TIPI_ANIMALE[a.tipo]})`); return c;
}
function modificaAnimale(camp, id, d) {
  const c = clona(camp), a = compagnia(c).animali.find(x => x.id === id); if (!a) throw new Error('animale non trovato');
  const x = { ...a, ...d }; controllaAnimale(c, x);
  for (const k of ['tipo', 'padrone', 'mangia', 'cibo', 'acqua']) a[k] = x[k];
  a.nome = String(x.nome).trim(); a.rif = pulisciRif(x.rif); a.trova_cibo = !!x.trova_cibo; a.trova_acqua = !!x.trova_acqua;
  return c;
}
function togliAnimale(camp, id, motivo) {
  const c = clona(camp), k = compagnia(c), a = k.animali.find(x => x.id === id); if (!a) throw new Error('animale non trovato');
  k.animali = k.animali.filter(x => x !== a); log(c, `Compagnia: ${a.nome} lascia il gruppo${motivo ? ` (${motivo})` : ''}`); return c;
}
function nomePadrone(c, chiave) {
  if (!chiave) return '';
  if (chiave.startsWith('pg:')) { const p = c.pg.find(x => 'pg:' + x.id === chiave); return p ? p.scheda.nome : ''; }
  const a = compagnia(c).persone.find(x => 'acc:' + x.id === chiave); return a ? a.nome : '';
}
// partecipante all'iniziativa per un membro della compagnia con la scheda (alleato: niente XP)
function partecipanteCompagnia(camp, chiave, schedaDi, pfDa) {
  const k = compagnia(camp), id = chiave.slice(4);
  const x = chiave.startsWith('acc:') ? k.persone.find(a => a.id === id) : k.animali.find(a => a.id === id);
  if (!x) throw new Error('membro della compagnia non trovato');
  const s = x.rif && schedaDi ? schedaDi(x.rif) : null;
  const bonus = s && s.iniziativa !== null && s.iniziativa !== undefined ? (+s.iniziativa || 0) : 0;
  return { tipo: 'nemico', nome: x.nome, bonus, n: 1, modo: 'tipo', rif: x.rif || null, pf: s && pfDa ? pfDa(s) : null, alleato: true };
}

// ---- consumo giornaliero
// Al cambio di giorno ognuno consuma 1 razione di cibo e 1 d'acqua (×2 con Arsura o Afa, ×3 con Canicola, dal meteo
// del giorno che finisce); gli animali le loro razioni (foraggio o razioni) se non trovano da sé cibo o acqua.
// Pioggia con i recipienti (o Stillicidio nel Sotterraneo): l'acqua del giorno non si consuma.
// Se una scorta basta per tutti si consuma da sola; se non c'è nulla (nemmeno avariato) nessuno la usa; altrimenti
// il GM sceglie chi la usa (Z1, AA3-4): il giorno resta in sospeso in camp.razionamenti finché non si chiama risolviRazionamento.
// Cibo avariato e acqua da purificare si usano solo se le buone non bastano (AA2-5, AA2-6).
const SCORTE = [['acqua', 'sete'], ['cibo', 'fame'], ['foraggio', 'fame']];
const CATTIVA = { cibo: 'cibo_avariato', acqua: 'acqua_impura' };
function cambioGiorno(camp, meteo, rng) {
  const c = camp; // già clonata da avanza
  const N = giornoDi(c.tempo.R);
  if (c.impostazioni.scorte !== false) {
    const k = moltiplicatoreAcqua(c, meteo), voci = vociDelGiorno(c, meteo);
    const pioggia = c.scorte.recipienti !== false && voci.find(v => meteo.acqua.pioggia.includes(v));
    const stilli = c.meteo && c.meteo.sotterraneo && c.meteo.sotterraneo.nome === 'Stillicidio';
    for (const [chi, mal] of SCORTE) {
      if (!consumatori(c, chi, k, N - 1).length) continue;
      const gratis = chi === 'acqua' ? (pioggia ? `${pioggia}: acqua raccolta con i recipienti` : stilli ? 'Stillicidio: acqua senza prova' : null) : null;
      const r = { id: prossimoId(c, 'z'), R: c.tempo.R, giorno: N, scorta: chi, mal, k: chi === 'acqua' ? k : 1, gratis };
      c.razionamenti.push(r);
      risolviAutomatici(c, chi, meteo);
    }
  }
  if (c.erbe && c.erbe.attivo) for (const p of c.pg) if (p.scheda.erborista)
    c.coda.push({ id: prossimoId(c, 'q'), R: c.tempo.R, tipo: 'erbe', pg: p.id, testo: `${p.scheda.nome}: raccolta delle erbe (${pront().erborista.raccolta.base + (p.scheda.erborista_gradi || 0)}%) per il giorno che finisce.` });
  return tiraMeteo(c, meteo, rng);
}
function risolviAutomatici(c, chi, meteo) {
  for (;;) {
    const r = c.razionamenti.find(x => x.scorta === chi);
    if (!r) return;
    const cons = consumatori(c, chi, r.k, r.giorno - 1), T = cons.reduce((s, x) => s + x.bisogno * x.n, 0), q = c.scorte[chi], qb = CATTIVA[chi] ? c.scorte[CATTIVA[chi]] || 0 : 0;
    const tutti = { buone: cons.filter(x => x.tipo !== 'senza').map(x => x.chiave), cattive: [], senza_buone: compagnia(c).senza_nome, senza_cattive: 0 };
    if (r.gratis) applicaRazionamento(c, r, tutti, meteo, true);
    else if (q >= T) applicaRazionamento(c, r, tutti, meteo);
    else if (q + qb === 0) applicaRazionamento(c, r, { buone: [], cattive: [], senza_buone: 0, senza_cattive: 0 }, meteo);
    else {
      if (!c.coda.some(x => x.razionamento === r.id)) {
        const nomi = { acqua: 'Acqua', cibo: 'Cibo', foraggio: 'Foraggio' }, verbo = chi === 'acqua' ? 'beve' : 'mangia';
        c.coda.push({ R: r.R, tipo: 'razionamento', razionamento: r.id,
          testo: `${nomi[chi]} insufficiente: ${q} razioni${qb ? ` (+${qb} ${NOMI_SCORTA[CATTIVA[chi]]})` : ''} per un fabbisogno di ${T} (${formatoData(c, r.R, false)}). Scegli chi ${verbo}.` });
      }
      return;
    }
  }
}
function applicaRazionamento(c, r, sc, meteo, gratis) {
  const regola = meteo.fame_sete[r.mal], verbo = r.scorta === 'acqua' ? 'beve' : 'mangia', cons = consumatori(c, r.scorta, r.k, r.giorno - 1), kc = compagnia(c);
  let usateB = 0, usateC = 0;
  const senza = [], prove = [], avariati = [];
  for (const x of cons) {
    if (x.tipo === 'senza') continue;
    const buona = sc.buone.includes(x.chiave), cattiva = !buona && sc.cattive.includes(x.chiave);
    if (!gratis) { if (buona) usateB += x.bisogno; if (cattiva) usateC += x.bisogno; }
    const m = x.stato[r.mal];
    if (buona || cattiva || gratis) {
      const prima = { ...m };
      if (m.penalita > 0) { m.penalita -= 1; log(c, `${x.nome} ${verbo}: ${regola.nome} ${m.penalita + 1} → ${m.penalita}`); }
      m.giorni_senza = 0;
      if (cattiva) avariati.push({ x, prima });
    } else {
      m.giorni_senza += 1; m.penalita += 1; senza.push(`${x.nome} ${m.penalita}`);
      if (m.giorni_senza >= regola.giorno_prova) prove.push(`${x.nome} (giorno ${m.giorni_senza})`);
    }
  }
  const ks = cons.find(x => x.tipo === 'senza');
  if (ks && !gratis) { usateB += sc.senza_buone * ks.bisogno; usateC += sc.senza_cattive * ks.bisogno; }
  c.scorte[r.scorta] -= usateB; if (usateC) c.scorte[CATTIVA[r.scorta]] -= usateC;
  const restano = ks ? ks.n - sc.senza_buone - sc.senza_cattive : 0;
  if (gratis) log(c, `${r.gratis}: la scorta d'acqua non scende`);
  else if (usateB + usateC) log(c, `Scorta di ${NOMI_SCORTA[r.scorta]}: −${usateB} → ${c.scorte[r.scorta]}` + (usateC ? `; ${NOMI_SCORTA[CATTIVA[r.scorta]]} −${usateC} → ${c.scorte[CATTIVA[r.scorta]]}` : '') + (r.k > 1 ? ` (acqua ×${r.k})` : '') + (restano > 0 ? `; ${restano} accompagnatori senza` : ''));
  if (senza.length) {
    log(c, `${regola.nome}: ${senza.join(', ')}`);
    c.coda.push({ R: r.R, tipo: r.mal, testo: `${regola.nome}: ${senza.join(', ')} (−N ai tiri per colpire, ai TS e alle prove).` });
  }
  if (prove.length) c.coda.push({ R: r.R, tipo: r.mal, testo: `${regola.nome}: prova di Costituzione CD ${regola.cd} per ${prove.join(', ')}. Se fallisce: privo di sensi, morte entro 1d12 ore.` });
  if (!senza.length && restano > 0) c.coda.push({ R: r.R, tipo: r.mal, testo: `${regola.nome}: ${restano} accompagnatori senza razione.` });
  const av = meteo.foraggiare.avariato, cosa = r.scorta === 'acqua' ? 'acqua non purificata' : 'cibo avariato';
  for (const { x, prima } of avariati) {
    if (x.tipo === 'pg') c.coda.push({ id: prossimoId(c, 'q'), R: r.R, tipo: 'ts', chi: { pg: x.chiave.slice(3) }, avariato: { mal: r.mal, prima },
      testo: `${x.nome}: ${cosa}, tira ${av.ts} CD ${av.cd} (fallito: ${av.condizione} ${av.durata} e il giorno conta senza).` });
    else c.coda.push({ R: r.R, tipo: r.mal, testo: `${x.nome}: ${cosa} — ${av.ts} CD ${av.cd} (lo tira il GM; fallito: ${av.condizione} ${av.durata}).` });
  }
  if (sc.senza_cattive) c.coda.push({ R: r.R, tipo: r.mal, testo: `${sc.senza_cattive} accompagnatori senza nome: ${cosa} — ${av.ts} CD ${av.cd} (lo tira il GM).` });
  c.razionamenti = c.razionamenti.filter(x => x.id !== r.id);
  c.coda = c.coda.filter(x => x.razionamento !== r.id);
}
// dati per la finestra «Scegli chi»
function datiRazionamento(camp, id) {
  const r = camp.razionamenti.find(x => x.id === id); if (!r) throw new Error('razionamento non trovato');
  return { r, consumatori: consumatori(camp, r.scorta, r.k, r.giorno - 1), buone: camp.scorte[r.scorta], cattive: CATTIVA[r.scorta] ? camp.scorte[CATTIVA[r.scorta]] || 0 : 0, nomeCattive: CATTIVA[r.scorta] ? NOMI_SCORTA[CATTIVA[r.scorta]] : '' };
}
// scelta del GM per un giorno in sospeso: {buone:[chiavi], cattive:[chiavi], senza_buone, senza_cattive}
// (forma della Build 1: risolviRazionamento(camp, id, [id dei PG], accompagnatori, meteo))
function risolviRazionamento(camp, id, scelta, acc, meteo) {
  if (Array.isArray(scelta)) scelta = { buone: scelta.map(x => 'pg:' + x), cattive: [], senza_buone: acc, senza_cattive: 0 };
  else meteo = acc;
  const c = clona(camp), r = c.razionamenti.find(x => x.id === id);
  if (!r) throw new Error('razionamento non trovato');
  if (c.razionamenti.find(x => x.scorta === r.scorta).id !== id) throw new Error('prima va deciso il giorno precedente');
  const sc = { buone: [...new Set(scelta.buone || [])], cattive: [...new Set(scelta.cattive || [])], senza_buone: scelta.senza_buone || 0, senza_cattive: scelta.senza_cattive || 0 };
  const cons = consumatori(c, r.scorta, r.k, r.giorno - 1), chiavi = cons.map(x => x.chiave);
  for (const x of [...sc.buone, ...sc.cattive]) if (!chiavi.includes(x) || x === 'senza') throw new Error(x.startsWith('pg:') ? 'PG non trovato' : 'voce non trovata');
  if (sc.buone.some(x => sc.cattive.includes(x))) throw new Error('una voce non può avere tutte e due');
  const ks = cons.find(x => x.tipo === 'senza'), nS = ks ? ks.n : 0;
  for (const k of ['senza_buone', 'senza_cattive']) if (!(Number.isInteger(sc[k]) && sc[k] >= 0)) throw new Error('numero di accompagnatori non valido');
  if (sc.senza_buone + sc.senza_cattive > nS) throw new Error('numero di accompagnatori non valido');
  const bis = ch => cons.find(x => x.chiave === ch).bisogno, kb = ks ? ks.bisogno : 0;
  const B = sc.buone.reduce((s, x) => s + bis(x), 0) + sc.senza_buone * kb, C = sc.cattive.reduce((s, x) => s + bis(x), 0) + sc.senza_cattive * kb;
  if (B > c.scorte[r.scorta]) throw new Error(`ci sono solo ${c.scorte[r.scorta]} razioni`);
  if (C > (CATTIVA[r.scorta] ? c.scorte[CATTIVA[r.scorta]] || 0 : 0)) throw new Error(`ci sono solo ${c.scorte[CATTIVA[r.scorta]] || 0} razioni di ${NOMI_SCORTA[CATTIVA[r.scorta]] || 'scorta cattiva'}`);
  applicaRazionamento(c, r, sc, meteo);
  risolviAutomatici(c, r.scorta, meteo);
  return c;
}
function razionamentoAperto(camp) {
  const z = camp.razionamenti || [];
  return z.length ? z.slice().sort((a, b) => a.R - b.R)[0] : null;
}
// esito del TS per il cibo avariato o l'acqua non purificata (AA2-5)
function esitoAvariato(c, q, superato, rng) {
  const p = trova(c, q.chi.pg), a = q.avariato, av = { ts: 'Tempra', cd: 12 };
  if (superato) { log(c, `${p.scheda.nome}: ${av.ts} CD ${av.cd} superato (cibo avariato)`); return c; }
  const m = p.stato[a.mal], regola = a.mal === 'sete' ? 'Sete' : 'Fame';
  m.penalita = a.prima.penalita + 1; m.giorni_senza = a.prima.giorni_senza + 1;
  const ore = d(4, rng);
  log(c, `${p.scheda.nome}: ${av.ts} CD ${av.cd} fallito — Nauseato ${ore} ore e il giorno conta senza (${regola} ${m.penalita})`);
  nuovoMalus(c, { pg: p.id }, { tipo: 'condizione', nome: 'Nauseato', durata: { n: ore, unita: 'ore' }, fonte: 'cibo avariato' }, rng);
  if (m.giorni_senza >= (a.mal === 'sete' ? 4 : 7)) c.coda.push({ R: c.tempo.R, tipo: a.mal, testo: `${regola}: prova di Costituzione CD 10 per ${p.scheda.nome} (giorno ${m.giorni_senza}). Se fallisce: privo di sensi, morte entro 1d12 ore.` });
  return c;
}

// ---- Foraggiare (AA2-4), neve, bollire, purificare
function quattroStagioni(meteo, z) { return (meteo.stagioni[z] || []).length === 4; }
function infoForaggiare(camp, meteo, R) {
  if (R === undefined) R = camp.tempo.R;
  const z = zonaDi(meteo, camp.zona), f = z.foraggiare, mod = meteo.foraggiare.modificatori;
  const staz = stagione(camp, meteo, R), voci = vociAllOra(camp, meteo, R), mods = [];
  const povera = quattroStagioni(meteo, z.id) ? mod.povera.quattro_stagioni : mod.povera[z.id];
  if (povera && staz === povera) mods.push({ motivo: `stagione povera (${nomeStagione(meteo, z.id, staz)})`, cd: mod.povera_cd });
  const p5 = voci.filter(v => mod.piu5.includes(v)), p2 = voci.filter(v => mod.piu2.includes(v));
  if (p5.length) mods.push({ motivo: p5.join(', '), cd: 5 }); else if (p2.length) mods.push({ motivo: p2.join(', '), cd: 2 });
  const imp = voci.find(v => v.startsWith('Tempesta') || v === 'Tormenta' || v === 'Uragano');
  const a = f.acqua; let acqua = { tipo: a.tipo, cd: a.cd || null, purificare: a.purificare || null, testo: a.testo };
  const sott = camp.meteo && camp.meteo.sotterraneo ? camp.meteo.sotterraneo.nome : null;
  if (a.neve_variante && (camp.varianti || {})[a.neve_variante]) acqua = { tipo: 'neve', motivo: a.note[0].testo };
  if (a.neve_stagione && staz === a.neve_stagione) acqua = { tipo: 'neve', motivo: a.note.find(n => n.segno === '²').testo };
  if (a.stagione_cd && a.stagione_cd[staz]) acqua = { ...acqua, tipo: 'cd', cd: a.stagione_cd[staz], motivo: a.note.find(n => n.segno === '³').testo };
  if (a.senza_prova && sott === a.senza_prova) acqua = { tipo: 'libera', motivo: a.note.find(n => n.segno === '⁴').testo };
  const pesca = meteo.foraggiare.pesca.zone.includes(z.id) || !!(camp.varianti || {}).acqua_dolce;
  const forz = camp.viaggio && camp.viaggio.oggi && camp.viaggio.oggi.giorno === giornoDi(R) && camp.viaggio.oggi.forzata;
  return { zona: z.id, cd: f.cd + mods.reduce((s, m) => s + m.cd, 0), base: f.cd, ogni: f.ogni, mods, impossibile: imp ? `${imp} in corso` : forz ? 'marcia forzata oggi' : null,
    acqua, avariato: f.avariato, pesca, voci };
}
const resaForaggiare = (tot, cd, ogni) => tot >= cd ? 1 + Math.floor((tot - cd) / ogni) : 0;
function haForaggiato(camp, id) { const f = camp.foraggiato; return !!(f && f.giorno === giornoDi(camp.tempo.R) && f.ids.includes(id)); }
// quota di cibo trovato che va al foraggio per difetto: animali che mangiano foraggio e non lo trovano da sé
function quotaForaggio(camp) { return compagnia(camp).animali.filter(a => a.mangia === 'foraggio' && !a.trova_cibo).reduce((s, a) => s + a.cibo, 0); }
// prove: [{pg, abilita:'sopravvivenza'|'pescatore', totale, totale_acqua}]; opz: {ore: true (2 ore), foraggio: razioni di cibo al foraggio}
function esitoForaggiare(camp, meteo, prove, opz = {}) {
  const info = infoForaggiare(camp, meteo), righe = [];
  let cibo = 0, acqua = 0, avariato = 0;
  for (const x of prove) {
    if (!Number.isInteger(x.totale)) throw new Error('totale della prova mancante');
    const p = trova(camp, x.pg), pesca = x.abilita === 'pescatore';
    if (pesca && !info.pesca) throw new Error('qui non si può pescare');
    const rc = resaForaggiare(x.totale, info.cd, info.ogni);
    let ra = 0;
    if (!pesca && info.acqua.tipo === 'inclusa') ra = rc;
    if (info.acqua.tipo === 'cd' && Number.isInteger(x.totale_acqua)) ra = resaForaggiare(x.totale_acqua, info.acqua.cd, info.ogni);
    const av = info.avariato && !rc && x.totale <= info.cd - meteo.foraggiare.avariato.fallimento ? 1 : 0;
    cibo += rc; acqua += ra; avariato += av;
    righe.push({ pg: p.id, nome: p.scheda.nome, abilita: pesca ? 'Professione (pescatore)' : 'Sopravvivenza', totale: x.totale, cibo: rc, acqua: ra, avariato: av });
  }
  const alForaggio = Math.max(0, Math.min(cibo, opz.foraggio === undefined ? quotaForaggio(camp) : opz.foraggio));
  return { info, righe, cibo, acqua, avariato, alForaggio, impura: !!info.acqua.purificare };
}
function foraggia(camp, meteo, rng, prove, opz = {}) {
  if (camp.impostazioni.scorte === false) throw new Error('le scorte sono spente');
  if (!prove.length) throw new Error('nessun PG foraggia');
  const info = infoForaggiare(camp, meteo);
  if (info.impossibile) throw new Error(`Foraggiare impossibile: ${info.impossibile}`);
  for (const x of prove) if (haForaggiato(camp, x.pg)) throw new Error(`${trova(camp, x.pg).scheda.nome} ha già foraggiato oggi`);
  const e = esitoForaggiare(camp, meteo, prove, opz);
  let c = clona(camp);
  const g = giornoDi(c.tempo.R);
  c.foraggiato = c.foraggiato && c.foraggiato.giorno === g ? c.foraggiato : { giorno: g, ids: [] };
  c.foraggiato.ids.push(...prove.map(x => x.pg));
  c.scorte.cibo += e.cibo - e.alForaggio; c.scorte.foraggio = (c.scorte.foraggio || 0) + e.alForaggio;
  if (e.impura) c.scorte.acqua_impura = (c.scorte.acqua_impura || 0) + e.acqua; else c.scorte.acqua += e.acqua;
  c.scorte.cibo_avariato = (c.scorte.cibo_avariato || 0) + e.avariato;
  log(c, `Foraggiare (CD ${info.cd}${info.mods.length ? ': ' + info.mods.map(m => `+${m.cd} ${m.motivo}`).join(', ') : ''}): ` +
    e.righe.map(r => `${r.nome} ${r.totale} → cibo ${r.cibo}${r.acqua ? `, acqua ${r.acqua}` : ''}${r.avariato ? ', 1 avariato' : ''}`).join('; ') +
    ` — cibo +${e.cibo - e.alForaggio}` + (e.alForaggio ? `, foraggio +${e.alForaggio}` : '') + (e.acqua ? `, ${e.impura ? 'acqua da purificare' : 'acqua'} +${e.acqua}` : '') + (e.avariato ? `, cibo avariato +${e.avariato}` : ''));
  if (opz.ore !== false) c = avanza(c, 2 * ROUND_ORA, meteo, rng, 'Foraggiare');
  return c;
}
// neve da sciogliere: zona «solo neve», oltre 4.500 m, autunno-inverno con la nota ², Neve/Neve fitta/Tormenta nel giorno, Grotte gelate
function motivoNeve(camp, meteo) {
  const z = zonaDi(meteo, camp.zona); if (!z) return null;
  const a = z.foraggiare.acqua, staz = stagione(camp, meteo);
  if (a.tipo === 'neve') return a.note.length ? a.note[0].testo : 'solo neve';
  if (a.neve_variante && (camp.varianti || {})[a.neve_variante]) return a.note[0].testo;
  if (a.neve_stagione && staz === a.neve_stagione) return a.note.find(n => n.segno === '²').testo;
  const voci = vociDelGiorno(camp, meteo), v = voci.find(x => ['Neve', 'Neve fitta', 'Tormenta', 'Grotte gelate'].includes(x));
  return v ? `${v} nel giorno` : null;
}
function sciogliNeve(camp, meteo, rng, n) {
  if (!(Number.isInteger(n) && n > 0 && n <= 24)) throw new Error('numero di razioni non valido');
  if (!motivoNeve(camp, meteo)) throw new Error('qui non c\'è neve da sciogliere');
  let c = clona(camp); c.scorte.acqua += n;
  log(c, `Sciogli neve: acqua +${n} → ${c.scorte.acqua} (1 razione all'ora, al fuoco)`);
  return avanza(c, n * meteo.acqua.sciogliere_ore * ROUND_ORA, meteo, rng, 'Sciogli neve');
}
function bolliAcqua(camp, meteo, rng, n) {
  if (!(Number.isInteger(n) && n > 0)) throw new Error('numero di razioni non valido');
  const z = zonaDi(meteo, camp.zona); if (z.foraggiare.acqua.purificare !== 'bollire') throw new Error('qui la bollitura non basta: Tavoletta purificante o Purificare cibo e bevande');
  if (n > (camp.scorte.acqua_impura || 0)) throw new Error(`ci sono solo ${camp.scorte.acqua_impura || 0} razioni da purificare`);
  let c = clona(camp); c.scorte.acqua_impura -= n; c.scorte.acqua += n;
  log(c, `Bollire: ${n} razioni d'acqua purificate (${meteo.acqua.bollire_min} minuti per razione)`);
  return avanza(c, n * meteo.acqua.bollire_min * ROUND_MIN, meteo, rng, 'Bollire l\'acqua');
}
// Purifica: «tavoletta» (n tavolette, 3 razioni ciascuna) o «incantesimo» (n razioni)
function purificaAcqua(camp, meteo, come, n) {
  if (!(Number.isInteger(n) && n > 0)) throw new Error('numero non valido');
  const q = camp.scorte.acqua_impura || 0; if (!q) throw new Error('non c\'è acqua da purificare');
  const r = Math.min(q, come === 'tavoletta' ? n * meteo.acqua.tavoletta : n);
  const c = clona(camp); c.scorte.acqua_impura -= r; c.scorte.acqua += r;
  log(c, `Purificare (${come === 'tavoletta' ? `${n} Tavolett${n === 1 ? 'a' : 'e'} purificant${n === 1 ? 'e' : 'i'}` : 'Purificare cibo e bevande'}): ${r} razioni d'acqua`);
  return c;
}
function togliDallaCoda(camp, i) {
  if (camp.coda[i] && camp.coda[i].tipo === 'razionamento') throw new Error('prima scegli chi usa la scorta');
  if (camp.coda[i] && ['ts', 'veleno'].includes(camp.coda[i].tipo)) throw new Error('rispondi Superato o Fallito');
  if (camp.coda[i] && camp.coda[i].tipo === 'morte') throw new Error('scegli cosa succede');
  if (camp.coda[i] && camp.coda[i].tipo === 'riposo') throw new Error('riprendi o interrompi il riposo');
  const c = clona(camp); c.coda.splice(i, 1); return c;
}

// ------------------------------------------------------------------ iniziativa
// partecipanti: [{tipo:'pg', pgId, totale | d20, impreparato} | {tipo:'nemico', nome, bonus, n, modo:'tipo'|'singolo', impreparato, imp_pen, nomeTv, nascosto}]
function tiroIniziativa(nat, bonus, pen) { return valoreD20(nat) + bonus - pen; }
function avviaCombattimento(camp, partecipanti, rng, oraReale, opz = {}) {
  const c = clona(camp);
  if (c.combattimento) throw new Error('c\'è già un combattimento in corso');
  const righe = [];
  for (const x of partecipanti) righe.push(...righeDa(c, x, rng));
  if (!righe.length) throw new Error('nessun partecipante');
  ordina(righe);
  c.combattimento = { round: 1, ordine: righe.map(r => r.id), righe: Object.fromEntries(righe.map(r => [r.id, r])), turno: 0,
    attesa: [], avvisi: [], inizioR: c.tempo.R, storia: [], timer: c.impostazioni.timer ? nuovoTimer(oraReale) : null,
    incontro: opz.incontro || null, promemoria: clona(opz.promemoria || []) };
  log(c, 'Inizio del combattimento' + (opz.titolo ? ` (${opz.titolo})` : '') + ': ' + righe.map(r => `${etichetta(r)} ${r.totale}`).join(', '));
  for (const t of promemoriaRound(c)) log(c, `Round 1: ${t}`);
  for (const k of opz.contatoriTV || []) aggiungiCTV(c, k); // AH: contatori TV salvati nell'incontro
  saltaFuori(c.combattimento);
  return c;
}
function righeDa(c, x, rng) {
  if (x.tipo === 'pg') {
    const p = trova(c, x.pgId), s = p.scheda, pen = x.impreparato ? s.imp_pen : 0, ini = valoriPG(c, p).iniziativa.valore;
    let totale, nat = null;
    if (x.d20 !== undefined && x.d20 !== null) { nat = x.d20; if (!(nat >= 1 && nat <= 20)) throw new Error('d20 non valido'); totale = tiroIniziativa(nat, ini, pen); }
    else { if (!Number.isInteger(x.totale)) throw new Error(`${s.nome}: totale dell'iniziativa mancante`); totale = x.totale - pen; }
    return [{ id: prossimoId(c, 'r'), tipo: 'pg', pgId: p.id, nome: s.nome, bonus: ini, nat, totale, n: 1, spareggio: d(20, rng), stato: 'attivo', prepara: null, nascosta: false, nomeTv: '', malus: [] }];
  }
  const n = x.n || 1, pen = x.impreparato ? (x.imp_pen === undefined ? 6 : x.imp_pen) : 0, out = [];
  if (!String(x.nome || '').trim()) throw new Error('nemico senza nome');
  const pf = x.pf && c.impostazioni.pf_nemici ? x.pf : null; // J9: PF dei nemici solo con l'impostazione accesa
  const riga = (nome, k) => { const nat = d(20, rng); return { id: prossimoId(c, 'r'), tipo: 'nemico', nome, bonus: x.bonus || 0, nat, totale: tiroIniziativa(nat, x.bonus || 0, pen), n: k, spareggio: d(20, rng), stato: 'attivo', prepara: null, nascosta: !!x.nascosto, nomeTv: x.nomeTv || '', malus: [],
    rif: x.rif ? clona(x.rif) : null, pf: pf ? Array.from({ length: k }, () => clona(pf)) : null, faticaFinita: false, alleato: !!x.alleato }; };
  if (n === 1) out.push(riga(x.nome, 1));
  else if (x.modo === 'singolo') for (let i = 1; i <= n; i++) { const r = riga(`${x.nome} ${i}`, 1); if (r.nomeTv) r.nomeTv = `${r.nomeTv} ${i}`; out.push(r); }
  else out.push(riga(x.nome, n));
  return out;
}
// ordine: totale, poi bonus più alto, poi tiro di spareggio
function confronta(a, b) { return b.totale - a.totale || b.bonus - a.bonus || b.spareggio - a.spareggio; }
function ordina(righe) { righe.sort(confronta); }
const etichetta = r => r.n > 1 ? `${r.nome} ×${r.n}` : r.nome;
function attuale(comb) { return comb.righe[comb.ordine[comb.turno]] || null; }
function saltaFuori(comb) { // se tocca a una creatura fuori combattimento si passa oltre (senza girare il round)
  let k = 0;
  const salta = r => r.stato === 'fuori' || r.salta === comb.round;
  while (comb.ordine.length && attuale(comb) && salta(attuale(comb)) && k++ < comb.ordine.length) comb.turno++;
}
function istantanea(c) { const x = { ...c, png: undefined, incontri: undefined }; x.combattimento = c.combattimento ? { ...c.combattimento, storia: [] } : null; return JSON.stringify(x); }
// esegue un comando del combattimento salvando lo stato per «Indietro»
function comando(camp, nome, args, meteo, rng, oraReale) {
  if (!camp.combattimento) throw new Error('nessun combattimento in corso');
  const prima = istantanea(camp);
  let c = clona(camp);
  c = COMANDI[nome](c, args || {}, meteo, rng, oraReale);
  if (c.combattimento) { c.combattimento.storia.push(prima); if (c.combattimento.storia.length > 200) c.combattimento.storia.shift(); }
  return c;
}
function indietro(camp) {
  const st = camp.combattimento && camp.combattimento.storia;
  if (!st || !st.length) throw new Error('niente da annullare');
  const c = JSON.parse(st[st.length - 1]);
  c.combattimento.storia = st.slice(0, -1);
  c.png = clona(camp.png || []); c.incontri = clona(camp.incontri || []); // PNG e incontri non tornano indietro
  return c;
}
const COMANDI = {
  avanti(c, a, meteo, rng, ora) {
    const cb = c.combattimento; if (!cb.ordine.length) return c;
    const uscente = attuale(cb);
    timerFineTurno(cb, uscente, ora);
    if (uscente) fineTurno(c, uscente.id, rng);
    cb.turno++;
    saltaFuori(cb);
    if (cb.turno >= cb.ordine.length) { // giro completo = 1 round
      cb.turno = 0; cb.round++;
      c = avanza(c, 1, meteo, rng, undefined, { daTurno: true });
      saltaFuori(c.combattimento);
      for (const t of promemoriaRound(c)) log(c, `Round ${c.combattimento.round}: ${t}`);
    }
    const nuovo = attuale(c.combattimento);
    c.combattimento.avvisi = nuovo ? inizioTurno(c, nuovo.id, rng) : [];
    if (nuovo) inizioTurnoCTV(c, nuovo.id);
    return c;
  },
  ritardare(c, a, meteo, rng, ora) { // esce dall'ordine ed è «in attesa» finché non entra
    const cb = c.combattimento, r = attuale(cb); if (!r) return c;
    timerFineTurno(cb, r, ora);
    cb.ordine.splice(cb.turno, 1); cb.attesa.push(r.id); r.stato = 'attesa';
    log(c, `${etichetta(r)} ritarda`);
    if (cb.turno >= cb.ordine.length) { cb.turno = 0; cb.round++; c = avanza(c, 1, meteo, rng, undefined, { daTurno: true }); }
    saltaFuori(c.combattimento);
    const nuovo = attuale(c.combattimento);
    c.combattimento.avvisi = nuovo ? inizioTurno(c, nuovo.id, rng) : [];
    if (nuovo) inizioTurnoCTV(c, nuovo.id);
    return c;
  },
  entraOra(c, a) { // chi ritardava si inserisce prima di chi sta agendo e agisce ora
    const cb = c.combattimento, i = cb.attesa.indexOf(a.id); if (i < 0) throw new Error('la creatura non è in attesa');
    cb.attesa.splice(i, 1); cb.ordine.splice(cb.turno, 0, a.id); cb.righe[a.id].stato = 'attivo';
    log(c, `${etichetta(cb.righe[a.id])} entra nell'iniziativa`); return c;
  },
  preparare(c, a) {
    const r = c.combattimento.righe[a.id]; r.prepara = { azione: a.azione || '', innesco: a.innesco || '' };
    log(c, `${etichetta(r)} prepara: ${r.prepara.azione}` + (r.prepara.innesco ? ` (se ${r.prepara.innesco})` : '')); return c;
  },
  scatta(c, a) {
    const r = c.combattimento.righe[a.id]; if (!r.prepara) throw new Error('nessuna azione preparata');
    log(c, `Scatta l'azione preparata di ${etichetta(r)}: ${r.prepara.azione}`); r.prepara = null; return c;
  },
  puntoEroe(c, a) { // il PG agisce subito prima di chi stava per agire; il Punto eroe è speso
    const cb = c.combattimento, r = cb.righe[a.id];
    if (r.tipo !== 'pg') throw new Error('solo i PG hanno il Punto eroe');
    const p = trova(c, r.pgId); if (!p.stato.eroe) throw new Error(`${p.scheda.nome} non ha il Punto eroe`);
    if (cb.ordine[cb.turno] === r.id) throw new Error('sta già agendo');
    const iA = cb.attesa.indexOf(r.id);
    if (iA >= 0) { cb.attesa.splice(iA, 1); r.stato = 'attivo'; }
    else { const i = cb.ordine.indexOf(r.id); cb.ordine.splice(i, 1); if (i < cb.turno) cb.turno--; }
    cb.ordine.splice(cb.turno, 0, r.id); p.stato.eroe = 0;
    log(c, `${p.scheda.nome} spende il Punto eroe e agisce prima di ${etichetta(cb.righe[cb.ordine[cb.turno + 1]] || r)}`);
    return c;
  },
  separa(c, a, meteo, rng) { // stacca una creatura dal gruppo, con la stessa iniziativa, subito dopo il gruppo
    const cb = c.combattimento, r = cb.righe[a.id]; if (!(r.n > 1)) throw new Error('non è un gruppo');
    separaMembro(c, r, Number.isInteger(a.k) ? a.k : r.n - 1, a.nome || `${r.nome} (separato)`); return c;
  },
  rinforzi(c, a, meteo, rng) {
    const cb = c.combattimento, nuove = [];
    for (const x of a.partecipanti) nuove.push(...righeDa(c, x, rng));
    for (const r of nuove) {
      cb.righe[r.id] = r;
      let i = cb.ordine.findIndex(id => confronta(r, cb.righe[id]) < 0);
      if (i < 0) i = cb.ordine.length;
      cb.ordine.splice(i, 0, r.id); if (i <= cb.turno && cb.ordine.length > 1) cb.turno++;
    }
    log(c, 'Rinforzi: ' + nuove.map(r => `${etichetta(r)} ${r.totale}`).join(', ')); return c;
  },
  fuori(c, a) { const r = c.combattimento.righe[a.id]; r.stato = a.ritorna ? 'attivo' : 'fuori'; log(c, `${etichetta(r)} ${a.ritorna ? 'torna in combattimento' : 'è fuori combattimento'}`); if (!a.ritorna) saltaFuori(c.combattimento); return c; },
  togli(c, a) {
    const cb = c.combattimento, i = cb.ordine.indexOf(a.id);
    if (i >= 0) { cb.ordine.splice(i, 1); if (i < cb.turno) cb.turno--; if (cb.turno >= cb.ordine.length) cb.turno = 0; }
    cb.attesa = cb.attesa.filter(x => x !== a.id); log(c, `${etichetta(cb.righe[a.id])} tolto dall'iniziativa`); delete cb.righe[a.id]; return c;
  },
  nascondi(c, a) { const r = c.combattimento.righe[a.id]; r.nascosta = !!a.nascosta; log(c, `${etichetta(r)} ${r.nascosta ? 'nascosta sulla TV' : 'rivelata sulla TV'}`); return c; },
  nomeTv(c, a) { // AD2: nome per i giocatori a combattimento iniziato (vuoto = nome vero)
    const r = c.combattimento.righe[a.id]; if (!r) throw new Error('riga non trovata'); if (r.tipo === 'pg') throw new Error('i PG compaiono con il loro nome');
    const prima = r.nomeTv || ''; r.nomeTv = String(a.nomeTv || '').trim();
    if (prima !== r.nomeTv) log(c, `${etichetta(r)}: sulla TV ${r.nomeTv ? `«${r.nomeTv}»` : 'con il nome vero'}`); return c;
  },
  correggi(c, a) { // correzione a mano del totale: la creatura viene ricollocata
    const cb = c.combattimento, r = cb.righe[a.id]; if (!Number.isInteger(a.totale)) throw new Error('totale non valido');
    const corrente = cb.ordine[cb.turno]; r.totale = a.totale;
    const i = cb.ordine.indexOf(r.id);
    if (i >= 0) { cb.ordine.splice(i, 1); let j = cb.ordine.findIndex(id => confronta(r, cb.righe[id]) < 0); if (j < 0) j = cb.ordine.length; cb.ordine.splice(j, 0, r.id); cb.turno = Math.max(0, cb.ordine.indexOf(corrente)); }
    log(c, `${etichetta(r)}: iniziativa corretta a ${a.totale}`); return c;
  },
  pausa(c, a, m, r, ora) { timerPausa(c.combattimento, ora); return c; },
  faticaFinita(c, a) { const r = c.combattimento.righe[a.id]; r.faticaFinita = !r.faticaFinita; log(c, `${etichetta(r)}: ${r.faticaFinita ? 'Fatica finita' : 'Fatica di nuovo disponibile (correzione)'}`); return c; },
};
function fineCombattimento(camp, oraReale, schedaDi) {
  const c = clona(camp), cb = c.combattimento; if (!cb) throw new Error('nessun combattimento in corso');
  if (cb.timer) timerFineTurno(cb, attuale(cb), oraReale);
  const rie = riepilogo(c, cb, oraReale);
  log(c, rie.testo);
  if (cb.incontro) { const inc = (c.incontri || []).find(x => x.id === cb.incontro);
    if (inc) { inc.stato = 'giocato'; inc.giocato_R = c.tempo.R; log(c, `Incontro «${inc.titolo}» giocato`); rie.incontro = inc.titolo; } }
  if (c.impostazioni.xp && schedaDi) { // J10: XP dei nemici sconfitti (fuori combattimento), divisi per i PG
    let sconfitti = 0, tutti = 0;
    for (const r of Object.values(cb.righe)) { if (r.tipo === 'pg' || !r.rif || r.alleato) continue; const s = schedaDi(r.rif), x = s ? xpDi(s) : null; if (!x) continue;
      tutti += x * r.n; if (r.stato === 'fuori') sconfitti += x * r.n; }
    const pg = Math.max(1, c.pg.length), conAcc = Math.max(1, c.pg.length + numeroAccompagnatori(c));
    rie.xp = { sconfitti, tutti, perPG: Math.floor(sconfitti / pg), perPGconAcc: Math.floor(sconfitti / conAcc) };
    log(c, `XP dei nemici sconfitti: ${migliaia(sconfitti)} (${migliaia(rie.xp.perPG)} a PG; ${migliaia(rie.xp.perPGconAcc)} contando gli accompagnatori)`);
  }
  c.combattimento = null; c.n_comb = (c.n_comb || 0) + 1;
  ricaricaContatori(c, 'combattimento'); // AG1-C
  fineCombattimentoCTV(c); // AH
  for (const p of c.pg) { const via = p.stato.malus.filter(m => m.durata.tipo === 'incontro');
    for (const m of via) togliDaElenco(c, p.stato.malus, m, `${p.scheda.nome}: finisce ${m.nome} (fine dell'incontro)`); }
  return { camp: c, riepilogo: rie };
}

// ------------------------------------------------------------------ timer reale
function nuovoTimer(ora) { return { inizio: ora || 0, inizioTurno: ora || 0, pausa: null, inPausa: 0, inPausaTurno: 0, turni: {} }; }
function attivaTimer(camp, ora) { const c = clona(camp); if (c.combattimento && !c.combattimento.timer) c.combattimento.timer = nuovoTimer(ora); return c; }
function timerPausa(cb, ora) {
  const t = cb.timer; if (!t) return;
  if (t.pausa === null) t.pausa = ora;
  else { const x = ora - t.pausa; t.inPausa += x; t.inPausaTurno += x; t.pausa = null; }
}
function timerLetture(cb, ora) {
  const t = cb.timer; if (!t) return null;
  const adesso = t.pausa === null ? ora : t.pausa;
  return { turno: Math.max(0, adesso - t.inizioTurno - t.inPausaTurno), combattimento: Math.max(0, adesso - t.inizio - t.inPausa), inPausa: t.pausa !== null, round: cb.round };
}
function timerFineTurno(cb, uscente, ora) {
  const t = cb.timer; if (!t || !uscente) return;
  const l = timerLetture(cb, ora);
  (t.turni[uscente.id] = t.turni[uscente.id] || { nome: etichetta(uscente), tipo: uscente.tipo, durate: [] }).durate.push(l.turno);
  if (t.pausa !== null) { t.inPausa += ora - t.pausa; t.pausa = null; }
  t.inizioTurno = ora; t.inPausaTurno = 0;
}
const mmss = ms => { const s = Math.round(ms / 1000); return `${Math.floor(s / 60)}:${due(s % 60)}`; };
function riepilogo(c, cb, ora) {
  const round = cb.round, durataGioco = c.tempo.R - cb.inizioR;
  const r = { round, durataGioco, timer: null, testo: '' };
  let testo = `Fine del combattimento: ${round} round (${formatoDurata(Math.max(durataGioco, 0))} di gioco)`;
  if (cb.timer) {
    const l = timerLetture(cb, ora), pg = [];
    for (const v of Object.values(cb.timer.turni)) if (v.tipo === 'pg' && v.durate.length)
      pg.push({ nome: v.nome, medio: v.durate.reduce((a, b) => a + b, 0) / v.durate.length, massimo: Math.max(...v.durate), turni: v.durate.length });
    r.timer = { durata: l.combattimento, pg };
    testo += `; durata reale ${mmss(l.combattimento)}` + (pg.length ? '; ' + pg.map(x => `${x.nome}: medio ${mmss(x.medio)}, più lungo ${mmss(x.massimo)}`).join('; ') : '');
  }
  r.testo = testo; return r;
}

// ------------------------------------------------------------------ malus e bonus (G)
// Un malus sta in p.stato.malus (PG) o in combattimento.righe[id].malus (nemici e gruppi). «chi» = {pg: id} | {riga: id}.
// durata: {tipo:'round'|'tempo', fine: R} · {tipo:'incontro'|'permanente'|'libera'} · {tipo:'curata', legata: id del malus}
// Durate in round: in combattimento scadono all'inizio del turno della creatura di riferimento (il bersaglio, o chi
// l'ha causato) quando il round assoluto ha raggiunto `fine`; fuori combattimento con l'orologio (G1: 10 round al minuto).
const UNITA_ROUND = { round: 1, minuti: ROUND_MIN, ore: ROUND_ORA, giorni: ROUND_GIORNO };
const PAURA = ['Scosso', 'Spaventato', 'In Preda al Panico', 'Accovacciato'];
const EFFETTI_COND = { // G2: condizioni applicate ai valori del riquadro
  'Scosso': { ts: -2, abilita: -2 }, 'Spaventato': { ts: -2, abilita: -2 }, 'In Preda al Panico': { ts: -2, abilita: -2 }, 'Infermo': { ts: -2, abilita: -2 },
  'Abbagliato': { abilita_nome: { 'Percezione': -1 } }, 'Accecato': { ca: -2, abilita_nome: { 'Percezione': -4 } }, 'Assordato': { iniziativa: -4 },
  'Impreparato': { sprovvista: true }, 'Colto alla sprovvista': { sprovvista: true }, 'Prono': { nota: '−4 CA in mischia / +4 a distanza' },
  // AB1-3 (Build 3a)
  'Affascinato': { abilita_nome: { 'Percezione': -4 } }, 'Stordito': { ca: -2, sprovvista: true }, 'Accovacciato': { ca: -2, sprovvista: true },
  'Immobilizzato': { ca: -4, sprovvista: true }, 'Indifeso': { nota: 'Des 0, +4 ai TpC in mischia contro' }, 'Paralizzato': { nota: 'Des 0, +4 ai TpC in mischia contro' },
  'Privo di Sensi': { nota: 'Des 0, +4 ai TpC in mischia contro' } };
const CHIAVI_MOD = ['ts', 'tempra', 'riflessi', 'volonta', 'ca', 'dmc', 'abilita', 'iniziativa', 'fatica_max', 'ferita_max'];
function pulisciMods(mo) {
  const out = {};
  for (const k of [...CHIAVI_MOD, 'fatica_max_liv', 'ferita_max_liv']) { const v = mo && mo[k]; if (v) { if (!Number.isInteger(v)) throw new Error('modificatore non valido: ' + k); out[k] = v; } }
  if (mo && mo.abilita_nome) for (const [n, v] of Object.entries(mo.abilita_nome)) if (v) (out.abilita_nome = out.abilita_nome || {})[n] = v;
  if (mo && mo.altro) out.altro = String(mo.altro).trim();
  return out;
}
function elencoDi(c, chi) {
  if (chi.pg) return trova(c, chi.pg).stato.malus;
  const r = c.combattimento && c.combattimento.righe[chi.riga]; if (!r) throw new Error('creatura non trovata');
  return r.malus || (r.malus = []);
}
function nomeDi(c, chi) { return chi.pg ? trova(c, chi.pg).scheda.nome : etichetta(c.combattimento.righe[chi.riga]); }
function tutti(c) { // tutte le creature con malus: PG e righe dei nemici
  const out = c.pg.map(p => ({ chi: { pg: p.id }, nome: p.scheda.nome, elenco: p.stato.malus, p }));
  if (c.combattimento) for (const r of Object.values(c.combattimento.righe)) if (r.tipo !== 'pg') out.push({ chi: { riga: r.id }, nome: etichetta(r), elenco: r.malus || (r.malus = []), r });
  return out;
}
function creaturaDi(c, chi) { return tutti(c).find(x => chi.pg ? x.chi.pg === chi.pg : x.chi.riga === chi.riga); }
function trovaMalus(c, chi, id) {
  const el = elencoDi(c, chi), m = el.find(x => x.id === id); if (!m) throw new Error('malus non trovato');
  return { x: creaturaDi(c, chi), m };
}
function rigaDiPG(cb, pgId) { const r = Object.values(cb.righe).find(x => x.pgId === pgId); return r ? r.id : null; }
// riga dell'iniziativa che fa da riferimento per le scadenze in round
function ancora(c, chi, m) {
  const cb = c.combattimento; if (!cb) return null;
  if (m.scadenza === 'causa' && m.causa && cb.righe[m.causa]) return m.causa;
  return chi.riga || rigaDiPG(cb, chi.pg);
}
// il malus scala nei turni se c'è un combattimento e il riferimento è nell'ordine
function inTurno(c, chi, m) { const a = ancora(c, chi, m); return a && c.combattimento.ordine.includes(a) ? a : null; }
// round assoluto di fine per N round da adesso: se il riferimento ha già agito in questo round, un round in più
function fineRound(c, chi, m, n) {
  const cb = c.combattimento; let f = c.tempo.R + n;
  const a = cb && ancora(c, chi, m);
  if (a) { const i = cb.ordine.indexOf(a); if (i >= 0 && i < cb.turno) f += 1; }
  return f;
}
function durataMalus(c, chi, m, dd) {
  if (!dd || !dd.unita && !dd.tipo) return { tipo: 'libera' };
  if (dd.tipo) { if (!['incontro', 'permanente', 'libera', 'curata'].includes(dd.tipo)) throw new Error('durata non valida'); return { ...dd }; }
  if (['incontro', 'permanente', 'libera'].includes(dd.unita)) return { tipo: dd.unita };
  const k = UNITA_ROUND[dd.unita]; if (!k || !(Number.isInteger(dd.n) && dd.n > 0)) throw new Error('durata non valida');
  if (dd.liv !== undefined && dd.liv !== null) { if (!(Number.isInteger(dd.liv) && dd.liv > 0)) throw new Error('livello dell\'incantatore non valido'); dd = { ...dd, n: dd.n * dd.liv }; }
  return dd.unita === 'round' ? { tipo: 'round', fine: fineRound(c, chi, m, dd.n), n: dd.n } : { tipo: 'tempo', fine: c.tempo.R + dd.n * k, n: dd.n, unita: dd.unita };
}
const PESO_DURATA = d => d.tipo === 'permanente' || d.tipo === 'libera' || d.tipo === 'curata' ? Infinity : d.tipo === 'incontro' ? 1e15 : d.fine;
// aggiunge un malus a c (già clonata) e lo restituisce
function nuovoMalus(c, chi, d, rng) {
  const el = elencoDi(c, chi), chiNome = nomeDi(c, chi);
  const tipo = d.tipo || 'altro';
  let nome = String(d.nome || '').trim();
  if (tipo === 'condizione' && !nome) throw new Error('scegli la condizione');
  if (!nome) nome = { bonus: 'Bonus', veleno: 'Veleno', malattia: 'Malattia' }[tipo] || 'Malus';
  const m = { id: prossimoId(c, 'm'), tipo, nome, R: c.tempo.R, scadenza: d.scadenza === 'causa' && d.causa ? 'causa' : 'bersaglio',
    causa: d.scadenza === 'causa' && d.causa ? d.causa : null, mods: pulisciMods(d.mods), etichetta: String(d.etichetta || '').trim(), fonte: d.fonte || '' };
  if (tipo === 'bonus' && d.tb && d.tb !== 'senza tipo') m.tb = String(d.tb);
  if (d.durata && d.durata.liv) m.liv = d.durata.liv;
  if (m.causa && !(c.combattimento && c.combattimento.righe[m.causa])) throw new Error('chi l\'ha causato non è nell\'iniziativa');
  if (d.perc) { if (!(Number.isInteger(d.perc) && d.perc > 0 && d.perc <= 100)) throw new Error('percentuale non valida'); m.perc = d.perc; }
  if (nome === 'Livelli negativi') { if (!(Number.isInteger(d.n) && d.n > 0)) throw new Error('numero dei livelli negativi non valido'); m.n = d.n; }
  m.durata = durataMalus(c, chi, m, d.durata);
  if (d.ts) { // TS periodico (facoltativo per qualsiasi malus)
    const t = d.ts, k = UNITA_ROUND[t.unita];
    if (!t.tipo || !Number.isInteger(t.cd) || !k || !(Number.isInteger(t.ogni) && t.ogni > 0)) throw new Error('TS periodico incompleto');
    m.per = { kind: 'ts', ts: t.tipo, cd: t.cd, unita: t.unita, ogni: t.ogni * k, finisce: t.finisce !== false, attesa: false };
    if (t.incr) m.per.incr = true; // AC7-5: «CD +1 a ogni prova»
    // il primo TS: al prossimo turno della creatura di riferimento (in combattimento), altrimenti dopo l'intervallo
    m.per.prossimo = t.unita === 'round' && c.combattimento ? fineRound(c, chi, m, t.ogni - 1) : c.tempo.R + m.per.ogni;
  }
  if (tipo === 'veleno' || tipo === 'malattia') impostaVeleno(c, chi, m, d.veleno || {});
  for (const k of ['pf', 'gravita', 'passo', 'azioni', 'amp', 'dita', 'apnea', 'fumo', 'quota', 'finoRiposo', 'unguento', 'primo']) if (d[k] !== undefined) m[k] = clona(d[k]);
  if (['ferita', 'emorragia_lieve', 'emorragia_grave'].includes(tipo)) { m.cure = 0; m.cer = { tentativi: 0, cd: null, prossimo: null, guarisce: null }; }
  if (['emorragia_grave', 'panico'].includes(tipo)) { m.p = 0; m.tiri = 0; }
  if (tipo === 'panico') m.spese = [];
  if (d.morteTra) m.morte_R = c.tempo.R + d.morteTra;
  if (d.dopoMorto) m.dopoMorto = true;
  // AB1-3: Terrore crescente (Scosso o Spaventato su chi ha già paura) e Fatica (Affaticato su chi è già affaticato)
  if (tipo === 'condizione' && m.durata.tipo !== 'curata' && d.crescente !== false) {
    const cr = crescente(el, nome);
    if (cr && cr.gia) { log(c, `${chiNome}: ${nome} — è già esausto`); return el.find(x => x.tipo === 'condizione' && x.nome === 'Esausto'); }
    if (cr) {
      let dur = m.durata; for (const x of cr.via) if (PESO_DURATA(x.durata) > PESO_DURATA(dur)) dur = x.durata;
      for (const x of cr.via) togliDaElenco(c, el, x, null);
      log(c, `${chiNome}: ${cr.motivo} → ${cr.risultato}`);
      const nd = { ...d, nome: cr.risultato, crescente: false, durata: dur.tipo === 'round' || dur.tipo === 'tempo' ? null : { tipo: dur.tipo } };
      const nm = nuovoMalus(c, chi, nd, rng);
      if (dur.tipo === 'round' || dur.tipo === 'tempo') nm.durata = clona(dur);
      return nm;
    }
  }
  // la stessa condizione non si somma: resta la durata più lunga
  if (tipo === 'condizione' && m.durata.tipo !== 'curata' && nome !== 'Livelli negativi') { // i livelli negativi invece si sommano (Massy, 01/11)
    const es = el.find(x => x.tipo === 'condizione' && x.nome === nome && x.durata.tipo !== 'curata' && (x.perc || 0) === (m.perc || 0) && (x.n || 0) === (m.n || 0));
    if (es) {
      if (PESO_DURATA(m.durata) > PESO_DURATA(es.durata)) { es.durata = m.durata; es.scadenza = m.scadenza; es.causa = m.causa; log(c, `${chiNome}: ${nome} rinnovato (${descriviDurata(c, es)})`); }
      else log(c, `${chiNome}: ${nome} già presente, resta la durata più lunga`);
      return es;
    }
  }
  const lnPrima = nome === 'Livelli negativi' ? divisioneLivelli(livelliNegativiDi(el)) : null;
  el.push(m);
  if (lnPrima) { // AB1-2: anche i valori correnti calano (i Ferita non sotto 0)
    const dopo = divisioneLivelli(livelliNegativiDi(el)), dF = dopo.fatica - lnPrima.fatica, dW = dopo.ferita - lnPrima.ferita;
    const cala = st => { st.fatica = Math.max(0, st.fatica - dF); if (st.ferita > 0) st.ferita = Math.max(0, st.ferita - dW); };
    if (chi.pg) cala(trova(c, chi.pg).stato);
    else { const r = c.combattimento.righe[chi.riga]; if (r.pf) r.pf.forEach(cala); }
    log(c, `${chiNome}: livelli negativi, −${dF} Punti Fatica e −${dW} Punti Ferita (massimi e correnti)`);
  }
  log(c, `${chiNome}: ${tipo === 'bonus' ? 'bonus' : 'malus'} ${nomeEsteso(m)}` + (m.etichetta ? ` [${m.etichetta}]` : '') + (descriviDurata(c, m) ? ` (${descriviDurata(c, m)})` : ''));
  if (chi.pg) { const p = trova(c, chi.pg), mx = massimi(c, p); // massimi ridotti: i valori correnti non li superano
    p.stato.fatica = Math.min(p.stato.fatica, mx.fatica); p.stato.ferita = Math.min(p.stato.ferita, mx.ferita); }
  if (m.vel && m.vel.primo && m.per.prossimo <= c.tempo.R) dovuto(c, creaturaDi(c, chi), m, rng);
  return m;
}
function aggiungiMalus(camp, chi, dati, rng) { const c = clona(camp); nuovoMalus(c, chi, dati, rng); return c; }
function nomeEsteso(m) { return m.nome + (m.perc ? ` ${m.perc}%` : '') + (m.n ? ` ${m.n}` : ''); }
function descriviDurata(c, m) {
  const d = m.durata;
  if (d.tipo === 'round') return `${Math.max(0, d.fine - c.tempo.R)} r`;
  if (d.tipo === 'tempo') return formatoDurata(Math.max(0, d.fine - c.tempo.R));
  return { incontro: 'fino a fine incontro', permanente: 'permanente', curata: 'finché curata', libera: '' }[d.tipo];
}
// rimuove m e quello che è legato a m (condizioni «finché la ferita… non viene curata»)
function togliDaElenco(c, el, m, testo) {
  const i = el.indexOf(m); if (i < 0) return;
  el.splice(i, 1);
  if (testo) log(c, testo);
  for (const x of el.filter(x => x.durata.tipo === 'curata' && x.durata.legata === m.id)) togliDaElenco(c, el, x, null);
  c.coda = c.coda.filter(q => q.malus !== m.id || q.tipo === 'morte');
}
function togliMalus(camp, chi, id) {
  const c = clona(camp), { x, m } = trovaMalus(c, chi, id);
  togliDaElenco(c, x.elenco, m, `${x.nome}: tolto ${nomeEsteso(m)}`); return c;
}
function scadeMalus(c, x, m) {
  if (m.apnea) return scadeApnea(c, x, m); // AC7-4
  togliDaElenco(c, x.elenco, m, `${x.nome}: scade ${nomeEsteso(m)}`);
  if (x.p) { const mx = massimi(c, x.p); x.p.stato.fatica = Math.min(x.p.stato.fatica, mx.fatica); } // finito un bonus ai massimi (Suite), i correnti oltre scendono
  if (m.dopoMorto && x.p) { nuovoMalus(c, x.chi, { tipo: 'condizione', nome: 'Morto', durata: { tipo: 'permanente' } }); }
}
function guarisci(c, x, m, come) { togliDaElenco(c, x.elenco, m, `${x.nome}: ${nomeEsteso(m)} ${come}`); }
// Il tempo che passa: scadenze, guarigioni, emorragie, promemoria. daTurno = avanzamento di 1 round dal cambio di round
// del combattimento (le cose «in turno» le gestiscono inizioTurno e fineTurno).
function tempoMalus(c, prec, t, rng, daTurno) {
  for (const x of tutti(c)) {
    for (const m of x.elenco.slice()) {
      if (!x.elenco.includes(m)) continue;
      const fermo = !!(x.p ? x.p.stato.morte : x.r && x.r.morte); // morte in sospeso: niente altri tiri né promemoria, le durate scadono
      const turni = daTurno && inTurno(c, x.chi, m);
      if (!fermo && m.tipo === 'emorragia_lieve' && m.morte_R != null && m.morte_R <= t) { muore(c, x, 'emorragia lieve'); continue; }
      if (!fermo && (m.tipo === 'emorragia_grave' || m.tipo === 'panico') && !turni) {
        let morto = false;
        for (let k = Math.max(prec, m.R); k < t && !morto; k++) morto = tiroCumulativo(c, x, m, rng);
        if (morto) continue;
      }
      if (m.cer && m.cer.guarisce != null && m.cer.guarisce <= t) { guarisci(c, x, m, 'è guarita (Professione (cerusico))'); continue; }
      if ((m.durata.tipo === 'tempo' || (m.durata.tipo === 'round' && !turni)) && m.durata.fine <= t) { scadeMalus(c, x, m); continue; }
      if (!fermo && m.per && !m.per.attesa && !(m.per.unita === 'round' && turni) && m.per.prossimo <= t) dovuto(c, x, m, rng);
    }
  }
}
// inizio del turno di una riga: scadono i malus in round che la hanno come riferimento; promemoria dei TS a ogni round
function inizioTurno(c, rigaId, rng) {
  const avv = [];
  for (const x of tutti(c)) for (const m of x.elenco.slice()) {
    if (!x.elenco.includes(m) || ancora(c, x.chi, m) !== rigaId) continue;
    const fermo = !!(x.p ? x.p.stato.morte : x.r && x.r.morte);
    const proprio = x.chi.riga === rigaId || (x.p && rigaDiPG(c.combattimento, x.p.id) === rigaId);
    if (m.durata.tipo === 'round' && c.tempo.R >= m.durata.fine) { scadeMalus(c, x, m); avv.push(`${nomeEsteso(m)} scade ora` + (proprio ? '' : ` (${x.nome})`)); continue; }
    if (!fermo && m.per && m.per.unita === 'round' && !m.per.attesa && c.tempo.R >= m.per.prossimo) dovuto(c, x, m, rng);
  }
  for (const x of tutti(c)) { // AB1-3 Confuso: d% all'inizio del turno della creatura
    const proprio = x.chi.riga === rigaId || (x.p && rigaDiPG(c.combattimento, x.p.id) === rigaId);
    if (!proprio || !x.elenco.some(m => m.tipo === 'condizione' && m.nome === 'Confuso')) continue;
    const t = tiroConfuso(rng); avv.push(`Confuso, d% ${t.tiro}: ${t.testo}` + (x.chi.riga === rigaId || x.p ? '' : ` (${x.nome})`)); log(c, `${x.nome}: confuso, d% ${t.tiro} — ${t.testo}`);
  }
  return avv;
}
// fine del turno: emorragie gravi e attacchi di panico della creatura che ha agito
function fineTurno(c, rigaId, rng) {
  for (const x of tutti(c)) for (const m of x.elenco.slice()) {
    if (!['emorragia_grave', 'panico'].includes(m.tipo) || !x.elenco.includes(m) || ancora(c, x.chi, m) !== rigaId) continue;
    if (x.p ? x.p.stato.morte : x.r && x.r.morte) continue;
    tiroCumulativo(c, x, m, rng);
  }
}
// 5% cumulabile: il primo tiro a 5, poi 10, 15…; d100 uguale o sotto = morte
function tiroCumulativo(c, x, m, rng) {
  m.p += m.passo || 5; m.tiri = (m.tiri || 0) + 1;
  const tiro = d(100, rng), causa = m.tipo === 'panico' ? 'arresto cardiaco (attacco di panico)' : 'emorragia grave';
  log(c, `${x.nome}: ${m.nome}, d% ${tiro} (muore con ${m.p} o meno)`);
  if (tiro <= m.p) { muore(c, x, `${causa}, d% ${tiro} su ${m.p}%`); return true; }
  return false;
}
// I3: la morte apre un avviso con il 20% del Morente; l'app non decide da sola
function muore(c, x, causa) {
  if (x.p) { if (x.p.stato.morte) return; x.p.stato.morte = { R: c.tempo.R, causa }; }
  else if (x.r) { if (x.r.morte) return; x.r.morte = { R: c.tempo.R, causa }; }
  log(c, `${x.nome} muore: ${causa}`);
  c.coda.push({ id: prossimoId(c, 'q'), R: c.tempo.R, tipo: 'morte', chi: x.chi, testo: `${x.nome} muore: ${causa}. Creatura vivente in combattimento: 20% di restare morente per 1 minuto (Vol. 1).` });
}
function risolviMorte(camp, qid, scelta, rng) {
  const c = clona(camp), i = c.coda.findIndex(q => q.id === qid);
  if (i < 0 || c.coda[i].tipo !== 'morte') throw new Error('avviso non trovato');
  const q = c.coda[i], x = creaturaDi(c, q.chi); c.coda.splice(i, 1);
  if (!x) return { camp: c };
  let esito = scelta, tiro = null;
  if (scelta === 'morente') { tiro = d(100, rng); esito = tiro <= 20 ? 'morente' : 'morto'; log(c, `${x.nome}: 20% del Morente, d% ${tiro} → ${esito === 'morente' ? 'resta morente per 1 minuto' : 'muore'}`); }
  if (esito === 'morente') nuovoMalus(c, x.chi, { tipo: 'condizione', nome: 'Morente', durata: { n: 1, unita: 'minuti' }, dopoMorto: true });
  else if (esito === 'morto') { nuovoMalus(c, x.chi, { tipo: 'condizione', nome: 'Morto', durata: { tipo: 'permanente' } });
    const r = x.r || (c.combattimento && x.p && c.combattimento.righe[rigaDiPG(c.combattimento, x.p.id)]); // nell'iniziativa: fuori combattimento
    if (r) { r.stato = 'fuori'; saltaFuori(c.combattimento); } }
  else if (scelta === 'ignora') { if (x.p) delete x.p.stato.morte; if (x.r) delete x.r.morte; log(c, `${x.nome}: la morte è annullata dal GM`); }
  else throw new Error('scelta non valida');
  return { camp: c, esito, tiro };
}

// ------------------------------------------------------------------ TS periodici, veleni e malattie (H)
// Applicare un veleno vale come TS iniziale fallito: il primo effetto arriva subito (o alla fine dell'insorgenza)
// senza TS; poi a ogni scadenza della frequenza si tira il TS, N volte. La cura = N TS consecutivi superati.
function impostaVeleno(c, chi, m, v) {
  const fr = v.frequenza || {}, k = UNITA_ROUND[fr.unita];
  if (!k) throw new Error('frequenza non valida');
  if (!Number.isInteger(v.cd)) throw new Error('CD del TS mancante');
  if (fr.volte !== null && fr.volte !== undefined && !(Number.isInteger(fr.volte) && fr.volte > 0)) throw new Error('numero di volte non valido');
  if (!(Number.isInteger(v.cura) && v.cura > 0)) throw new Error('cura: numero di TS consecutivi non valido');
  m.per = { kind: 'veleno', ts: v.ts || 'Tempra', cd: v.cd, unita: fr.unita, ogni: k, finisce: true, attesa: false };
  const ins = v.insorgenza && v.insorgenza.n ? v.insorgenza : null;
  m.per.prossimo = !ins ? c.tempo.R : ins.unita === 'round' ? fineRound(c, chi, m, ins.n) : c.tempo.R + ins.n * UNITA_ROUND[ins.unita];
  m.vel = { forma: v.forma || '', effetto: String(v.effetto || '').trim(), volte: fr.volte || null, restanti: fr.volte || null, cura: v.cura, successi: 0, totale: 0, primo: true,
    insorgenza: ins };
  m.durata = { tipo: 'libera' };
}
// "1d2 For" → tira 1d2, etichetta "For"; senza dadi resta solo il testo
function tiraEffetto(testo, rng) {
  const t = String(testo || '').trim(), x = t.match(/^(\d*d\d+(?:[+-]\d+)?|\d+)\s*(.*)$/i);
  if (!x) return { valore: null, testo: t || 'effetto' };
  const r = tira(x[1], rng); return { valore: r.totale, testo: `${r.totale} ${x[2]}`.trim(), espr: x[1], resto: x[2] };
}
function prossimaScadenza(c, x, m, da) { m.per.ultimo = da; m.per.prossimo = da + m.per.ogni; }
// una scadenza arrivata: primo effetto del veleno (automatico) oppure promemoria del TS in coda
function dovuto(c, x, m, rng) {
  const quando = Math.min(m.per.prossimo, c.tempo.R);
  if (m.vel && m.vel.primo) {
    m.vel.primo = false;
    const e = effettoVeleno(c, x, m, rng);
    c.coda.push({ id: prossimoId(c, 'q'), R: c.tempo.R, tipo: 'avviso', chi: x.chi, malus: m.id, testo: `${x.nome}: ${m.nome}, primo effetto ${e}.` });
    prossimaScadenza(c, x, m, inTurno(c, x.chi, m) && m.per.unita === 'round' ? c.tempo.R : m.per.prossimo);
    if (!(m.per.unita === 'round' && inTurno(c, x.chi, m)) && m.per.prossimo <= c.tempo.R) dovuto(c, x, m, rng);
    return;
  }
  m.per.attesa = true; m.per.ultimo = quando;
  const v = m.vel;
  c.coda.push({ id: prossimoId(c, 'q'), R: c.tempo.R, tipo: m.per.kind, chi: x.chi, malus: m.id,
    testo: `${x.nome}: ${m.nome}, tira ${m.per.ts} CD ${m.per.cd}` + (v ? ` — successi consecutivi ${v.successi}/${v.cura}` + (v.volte ? `, scadenza ${v.volte - v.restanti + 1}/${v.volte}` : '') : '') + '.' });
}
function effettoVeleno(c, x, m, rng) {
  const e = tiraEffetto(m.vel.effetto, rng);
  if (e.valore !== null) m.vel.totale += e.valore;
  log(c, `${x.nome}: ${m.nome}, effetto ${e.testo}` + (e.valore !== null && m.vel.totale !== e.valore ? ` (totale ${m.vel.totale}${e.resto ? ' ' + e.resto : ''})` : ''));
  return e.testo;
}
// risposta a un promemoria di TS (periodico o di veleno/malattia)
function esitoPromemoria(camp, qid, superato, rng, opz) {
  const c = clona(camp), i = c.coda.findIndex(q => q.id === qid);
  if (i < 0 || !['ts', 'veleno'].includes(c.coda[i].tipo)) throw new Error('promemoria non trovato');
  const q = c.coda[i]; c.coda.splice(i, 1);
  if (q.avariato) return esitoAvariato(c, q, superato, rng);
  const x = creaturaDi(c, q.chi), m = x && x.elenco.find(y => y.id === q.malus);
  if (!m) return c;
  m.per.attesa = false;
  const da = m.per.ultimo !== undefined ? m.per.ultimo : c.tempo.R;
  if (m.per.kind === 'ts') {
    log(c, `${x.nome}: ${m.nome}, ${m.per.ts} CD ${m.per.cd} ${superato ? 'superato' : 'fallito'}`);
    if (superato && m.per.finisce) { togliDaElenco(c, x.elenco, m, `${x.nome}: ${nomeEsteso(m)} finisce (TS superato)`); return c; }
    if (m.per.incr) m.per.cd += 1;
    if (pericoloEsito(c, x, m, superato, rng)) return c; // AC7: fumo, alta quota, apnea
  } else {
    const v = m.vel;
    if (m.trattata && opz && opz.cerusico !== undefined) { // AC3-8: la prova del cerusico della notte vale un successo in più
      m.trattata = false;
      if (opz.cerusico) { v.successi++; log(c, `${x.nome}: ${m.nome}, la prova del cerusico riesce: un successo in più (${v.successi}/${v.cura})`); }
      else log(c, `${x.nome}: ${m.nome}, la prova del cerusico fallisce`); }
    if (superato) { v.successi++; log(c, `${x.nome}: ${m.nome}, ${m.per.ts} CD ${m.per.cd} superato (${v.successi}/${v.cura} consecutivi)`); }
    else { v.successi = 0; log(c, `${x.nome}: ${m.nome}, ${m.per.ts} CD ${m.per.cd} fallito`); effettoVeleno(c, x, m, rng); }
    if (v.successi >= v.cura) { togliDaElenco(c, x.elenco, m, `${x.nome}: ${m.nome} curato (${v.cura} TS consecutivi)`); return c; }
    if (v.restanti !== null) { v.restanti--; if (v.restanti <= 0) { togliDaElenco(c, x.elenco, m, `${x.nome}: ${m.nome} finisce (frequenza esaurita)`); return c; } }
  }
  prossimaScadenza(c, x, m, da);
  if (!(m.per.unita === 'round' && inTurno(c, x.chi, m)) && m.per.prossimo <= c.tempo.R) dovuto(c, x, m, rng);
  return c;
}
// H4: dose aggiuntiva = CD +2 e durata +50% (della frequenza di base, per eccesso)
function doseAggiuntiva(camp, chi, id) {
  const c = clona(camp), { x, m } = trovaMalus(c, chi, id);
  if (!m.vel) throw new Error('solo veleni e malattie');
  m.per.cd += 2;
  let piu = 0;
  if (m.vel.volte) { m.vel.base = m.vel.base || m.vel.volte; piu = Math.ceil(m.vel.base / 2); m.vel.volte += piu; m.vel.restanti += piu; }
  for (const q of c.coda) if (q.malus === m.id && q.tipo === 'veleno') q.testo = q.testo.replace(/CD \d+/, `CD ${m.per.cd}`);
  log(c, `${x.nome}: ${m.nome}, dose aggiuntiva — CD ${m.per.cd}` + (piu ? `, ${piu} scadenze in più` : ''));
  return c;
}
function togliDallaCodaId(camp, qid) {
  const c = clona(camp), i = c.coda.findIndex(q => q.id === qid);
  if (i < 0) throw new Error('avviso non trovato');
  if (['ts', 'veleno'].includes(c.coda[i].tipo)) throw new Error('rispondi Superato o Fallito');
  if (c.coda[i].tipo === 'morte') throw new Error('scegli cosa succede');
  if (c.coda[i].tipo === 'razionamento') throw new Error('prima scegli chi usa la scorta');
  if (c.coda[i].tipo === 'erbe') throw new Error('rispondi Raccoglie o Impossibilitato');
  c.coda.splice(i, 1); return c;
}

// ------------------------------------------------------------------ valori del riquadro con malus e bonus (G2, G3)
function divisoreOrgano(p) { const n = p.stato.malus.filter(m => m.tipo === 'organo').length; return n >= 2 ? 3 : n === 1 ? 2 : 1; }
function massimi(c, p) { const v = valoriPG(c, p); return { fatica: v.fatica_max.valore, ferita: v.ferita_max.valore }; }
// amputazioni attive: dita (3 su una mano o un piede = persa), un lato o entrambi (I1, tabella del Vol. 3)
function amputazioniAttive(p) {
  const voci = p.stato.malus.filter(m => m.tipo === 'amputazione').map(m => ({ amp: m.amp, lato: m.amp.lato || '' }));
  const dita = {};
  for (const m of p.stato.malus.filter(m => m.tipo === 'dita')) { const k = m.dita.parte + '|' + (m.dita.lato || m.id); (dita[k] = dita[k] || { n: 0, m }).n += m.dita.n; }
  for (const v of Object.values(dita)) if (v.n >= (v.m.amp.dita_perse || 3)) voci.push({ amp: v.m.amp, lato: v.m.dita.lato || '' });
  const gruppi = {};
  for (const v of voci) { const g = gruppi[v.amp.gruppo] = gruppi[v.amp.gruppo] || {}; const k = v.lato || 'x' + Object.keys(g).length;
    if (!g[k] || v.amp.grado > g[k].amp.grado) g[k] = v; }
  const out = [];
  for (const g of Object.values(gruppi)) {
    const lati = Object.values(g);
    const peggiore = lati.reduce((a, b) => b.amp.grado > a.amp.grado ? b : a);
    if (g.sinistro && g.destro && peggiore.amp.entrambi) out.push({ nome: `${peggiore.amp.nome_entrambi || peggiore.amp.nome}: entrambi`, ...peggiore.amp.entrambi });
    else out.push({ nome: peggiore.amp.nome + conLato(peggiore.amp.id, peggiore.lato), ...peggiore.amp.singolo });
  }
  return out;
}
// valori mostrati nel riquadro: Fame/Sete (Build 1), condizioni (G2), modificatori dei malus e dei bonus, amputazioni
function valoriPG(camp, p) {
  const s = p.scheda, st = p.stato, mal = [], note = [];
  const tot = { nomi: {} }; for (const k of CHIAVI_MOD) tot[k] = 0;
  const somma = mo => { if (!mo) return;
    for (const k of CHIAVI_MOD) if (mo[k]) tot[k] += mo[k];
    if (mo.fatica_max_liv) tot.fatica_max += mo.fatica_max_liv * s.livello;
    if (mo.ferita_max_liv) tot.ferita_max += mo.ferita_max_liv * s.livello;
    for (const [n, v] of Object.entries(mo.abilita_nome || {})) tot.nomi[n] = (tot.nomi[n] || 0) + v; };
  const fame = st.fame ? st.fame.penalita : 0, sete = st.sete ? st.sete.penalita : 0;
  if (sete) { mal.push({ nome: `Sete ${sete}`, ts: -sete, abilita: -sete }); somma({ ts: -sete, abilita: -sete }); }
  if (fame) { mal.push({ nome: `Fame ${fame}`, ts: -fame, abilita: -fame }); somma({ ts: -fame, abilita: -fame }); }
  const nl = statoNonLetali(p); if (nl) mal.push({ nome: nl, condizione: true });
  const cond = new Set(nl ? [nl] : []); let paura = 0, offuscato = 0, sprovvista = false;
  for (const m of st.malus || []) {
    if (m.tipo === 'condizione') {
      cond.add(m.nome);
      if (m.nome === 'Offuscato') offuscato = Math.max(offuscato, m.perc || 0);
      if (m.nome === 'Livelli negativi') somma({ ts: -m.n, abilita: -m.n, dmc: -m.n });
    }
    if (m.tipo !== 'bonus') somma(m.mods);
    if (m.mods && m.mods.altro) note.push(`${m.nome}: ${m.mods.altro}`);
  }
  const ln = livelliNegativiDi(st.malus || []); // AB1-2: 5 per livello dal totale di Fatica e Ferita
  if (ln) { const x = divisioneLivelli(ln); somma({ fatica_max: -x.fatica, ferita_max: -x.ferita }); }
  const be = bonusEffettivi(st.malus || []); let istinto = 0; // AB3-3: tipi di bonus
  for (const [k, val] of Object.entries(be.tot)) {
    if (k.startsWith('n:')) somma({ abilita_nome: { [k.slice(2)]: val } });
    else if (k === 'ca') { const ist = (st.malus || []).filter(m => m.tipo === 'bonus' && m.tb === 'istinto' && m.mods && m.mods.ca > 0 && !be.nonContano.includes(m.id)).reduce((a, m) => a + m.mods.ca, 0);
      istinto = Math.min(ist, val); somma({ ca: val - istinto }); }
    else somma({ [k]: val });
  }
  for (const a of amputazioniAttive(p)) {
    somma(a.mods); note.push(`${a.nome}: ${a.testo}`);
    for (const k of (a.mods && a.mods.condizioni) || []) { if (k === 'Colto alla sprovvista') sprovvista = true; else if (k === 'Offuscato 50%') offuscato = Math.max(offuscato, 50); else cond.add(k); }
  }
  for (const n of cond) {
    const e = EFFETTI_COND[n]; if (!e) continue;
    if (PAURA.includes(n) && e.ts) { paura = Math.min(paura, e.ts || 0); continue; } // la paura non si somma con sé stessa
    if (e.sprovvista) sprovvista = true;
    if (e.nota) note.push(`${n}: ${e.nota}`);
    somma(e);
  }
  if (paura) somma({ ts: paura, abilita: paura });
  const v = (base, mod) => ({ base, valore: base + mod, mod });
  const abil = (nome, base) => v(base, tot.abilita + Object.entries(tot.nomi).filter(([k]) => nome.toLowerCase().startsWith(k.toLowerCase())).reduce((a, [, x]) => a + x, 0));
  const caMostrata = sprovvista ? s.ca_sprovvista : s.ca;
  return {
    tempra: v(s.tempra, tot.ts + tot.tempra), riflessi: v(s.riflessi, tot.ts + tot.riflessi), volonta: v(s.volonta, tot.ts + tot.volonta),
    percezione: abil('Percezione', s.percezione), intuizione: abil('Intuizione', s.intuizione), furtivita: abil('Furtività', s.furtivita),
    libere: s.abilita_libere.filter(a => a.nome).map(a => ({ nome: a.nome, ...abil(a.nome, a.valore) })),
    ca: v(s.ca, caMostrata - s.ca + tot.ca + (sprovvista ? 0 : istinto)), ca_contatto: v(s.ca_contatto, tot.ca + istinto), ca_sprovvista: v(s.ca_sprovvista, tot.ca), dmc: v(s.dmc, tot.dmc),
    iniziativa: v(s.iniziativa, tot.iniziativa), fatica_max: v(s.fatica_max, Math.max(-s.fatica_max, tot.fatica_max)), ferita_max: v(s.ferita_max, Math.max(-s.ferita_max, tot.ferita_max)),
    temp: totTemp(st), malus: mal, condizioni: [...cond], offuscato, sprovvista, note, nonContano: be.nonContano,
  };
}

// ------------------------------------------------------------------ ferite gravi ed emorragie (I)
// I1: il risultato di una Ferita grave (scritto o incollato) diventa una lista di componenti da attaccare al PG.
const COND_FERITE = [['Prono', 'pron[oa]'], ['Infermo', 'inferm[oa]'], ['Nauseato', 'nauseat[oa]'], ['Barcollante', 'barcollant[ei]'], ['Frastornato', 'frastornat[oa]'],
  ['Stordito', 'stordit[oa]'], ['Azzoppato', 'azzoppat[oa]'], ['Offuscato', 'offuscat[oa]'], ['Privo di Sensi', 'priv[oa] di sensi'], ['Confuso', 'confus[oa]'],
  ['Scosso', 'scoss[oa]'], ['Spaventato', 'spaventat[oa]'], ['Affaticato', 'affaticat[oa]'], ['Esausto', 'esaust[oa]'], ['Accecato', 'accecat[oa]'],
  ['Assordato', 'assordat[oa]'], ['Abbagliato', 'abbagliat[oa]'], ['Affascinato', 'affascinat[oa]'], ['Paralizzato', 'paralizzat[oa]'], ['Intralciato', 'intralciat[oa]']];
const UNITA_TESTO = u => /^round/.test(u) ? 'round' : /^minut/.test(u) ? 'minuti' : /^or/.test(u) ? 'ore' : 'giorni';
function normalizza(t) { return String(t || '').replace(/[’‘]/g, "'").replace(/[“”]/g, '"').replace(/\s+/g, ' ').replace(/\.(?=[A-ZÀ-Ú])/g, '. ').trim(); }
function frasi(t) { const out = []; const re = /[^.]+(?:\.(?!\d)|$)/g; let m; while ((m = re.exec(t))) out.push({ i: m.index, f: m[0] }); return out; }
// durata scritta dopo una condizione: «per 2 round», «per 1d3+1 minuti», «finché la ferita di gravità 2 (20 PF)…», «in quello seguente»
function durataNelTesto(coda, rng) {
  let x = coda.match(/^\s*(?:\(?(\d+)%\)?)?[^.]*?\bper (\d+d\d+(?:[+-]\d+)?|\d+) (round|minut[oi]|or[ae]|giorn[oi])\b/);
  const f = coda.match(/finché (?:la ferita di gravità (\d) \((\d+) PF\)|l'emorragia lieve \((\d+) PF\)) non viene curata/);
  if (f && (!x || f.index < x.index)) return { legata: f[1] ? 'f' + f[1] : 'el' };
  if (x) { const r = /d/.test(x[2]) ? tira(x[2], rng) : null; return { n: r ? r.totale : +x[2], unita: UNITA_TESTO(x[3]), tiro: r ? `${x[2]} = ${r.totale}` : null }; }
  if (/^\s*in quello seguente/.test(coda)) return { n: 2, unita: 'round', seguente: true };
  if (/per sempre|in modo permanente/.test(coda)) return { tipo: 'permanente' };
  return { tipo: 'libera' };
}
const percDi = coda => { const x = coda.match(/^\s*\(?(\d+)%\)?/); return x ? +x[1] : null; };
// sotto-tiro scritto nel testo: «(1d4 = 1-2: sinistro, 3-4: destro)» → valore scelto
// tutti i «(1d8 = 1-4: slot corpo (armatura), 5-6: slot torso, …)» del testo, con le parentesi annidate
function sottoTiri(testo) {
  const out = [], re = /\((\d*d\d+) = /g; let m;
  while ((m = re.exec(testo))) {
    let i = m.index + m[0].length, prof = 1, j = i;
    for (; j < testo.length && prof; j++) { if (testo[j] === '(') prof++; else if (testo[j] === ')') prof--; }
    out.push({ dado: m[1], corpo: testo.slice(i, j - 1), i: m.index });
  }
  return out;
}
function tiraSottoTiro(st, rng) {
  const r = tira(st.dado, rng).totale, voci = st.corpo.split(/,\s*(?=\d)/).map(v => v.match(/^(\d+)(?:-(\d+))?: ?(.*)$/)).filter(Boolean);
  const v = voci.find(v => r >= +v[1] && r <= +(v[2] || v[1]));
  return v ? { valore: v[3].trim(), tiro: `${st.dado} = ${r}`, opzioni: voci.map(v => v[3].trim()) } : null;
}
function sottoTiro(testo, rng) { const st = sottoTiri(testo)[0]; return st ? tiraSottoTiro(st, rng) : null; }
const latoDi = s => /sinistr/.test(s) ? 'sinistro' : /destr/.test(s) ? 'destro' : '';
// «mano sinistra», «gamba destra»: il lato si accorda con la parte (Build 2b)
const conLato = (parte, lato) => !lato ? '' : ' ' + (/^(mano|gamba)$/i.test(parte) ? lato.replace(/o$/, 'a') : lato);
function scomponiFerita(testo, rng) {
  const t = normalizza(testo), out = [], usate = new Set();
  if (!t) return out;
  const fr = frasi(t);
  const fraseDi = i => fr.find(f => i >= f.i && i < f.i + f.f.length) || { i: 0, f: t };
  // condizioni
  const trovate = [];
  for (const [nome, re] of COND_FERITE) {
    const r = new RegExp(`\\b${re}\\b`, 'gi'); let m;
    while ((m = r.exec(t))) { if (/già\s*$/i.test(t.slice(Math.max(0, m.index - 6), m.index))) continue; trovate.push({ nome, i: m.index, fine: m.index + m[0].length }); }
  }
  trovate.sort((a, b) => a.i - b.i);
  trovate.forEach((c, j) => {
    const f = fraseDi(c.i), limite = Math.min(f.i + f.f.length, j + 1 < trovate.length ? trovate[j + 1].i : Infinity);
    const coda = t.slice(c.fine, limite), dd = durataNelTesto(coda, rng);
    out.push({ k: 'condizione', nome: c.nome, perc: c.nome === 'Offuscato' ? percDi(coda) : null, durata: dd });
  });
  // arto inutilizzabile
  { const r = /\b(il braccio|la gamba)\b[^.]*?\binutilizzabile\b/gi; let m;
    while ((m = r.exec(t))) { const f = fraseDi(m.index); out.push({ k: 'altro', nome: (m[1].toLowerCase() === 'il braccio' ? 'Braccio' : 'Gamba') + ' inutilizzabile', durata: durataNelTesto(t.slice(m.index + m[0].length, f.i + f.f.length), rng) }); } }
  // ferite di gravità N
  { const r = /ferita di gravità (\d) \((\d+) PF\)/g; let m; const viste = new Set();
    while ((m = r.exec(t))) if (!viste.has(m[1])) { viste.add(m[1]); out.push({ k: 'ferita', key: 'f' + m[1], gravita: +m[1], pf: +m[2] }); } }
  // emorragie
  { const m = t.match(/Morirai per emorragia lieve \((\d+) PF\) entro (\d+d\d+(?:[+-]\d+)?|\d+) (minut[oi]|round)/i);
    const l = t.match(/emorragia lieve \((\d+) PF\) non viene curata/i);
    if (m) { const r = tira(m[2], rng), un = UNITA_TESTO(m[3]); out.push({ k: 'emorragia_lieve', key: 'el', pf: +m[1], timer: { n: r.totale, unita: un, tiro: `${m[2]} = ${r.totale}` } }); }
    else if (l) out.push({ k: 'emorragia_lieve', key: 'el', pf: +l[1], timer: null }); }
  { const m = t.match(/(\d+)% cumulabile di probabilità di morire per emorragia grave \((\d+) PF\)/i);
    if (m) out.push({ k: 'emorragia_grave', passo: +m[1], pf: +m[2] }); }
  { const m = t.match(/attacco di panico[^]*?(\d+)% cumulabile[^]*?arresto cardiaco/i);
    if (m) out.push({ k: 'panico', passo: +m[1], azioni: /due azioni di round completo/i.test(t) ? 2 : 1 }); }
  // penalità permanenti
  { const m = t.match(/penalità permanente \(tira 1d3: ([^)]*)\)/i);
    if (m) { const st = sottoTiro(`(1d3 = ${m[1]})`, rng), v = st.valore, n = +(v.match(/-(\d+)/) || [0, 0])[1];
      const mods = /Riflessi/.test(v) ? { riflessi: -n } : /Tempra/.test(v) ? { tempra: -n } : /Volontà/.test(v) ? { volonta: -n } : /Iniziativa/.test(v) ? { iniziativa: -n } : {};
      out.push({ k: 'penalita', nome: `Penalità permanente: ${v}`, mods, tiro: st.tiro }); } }
  { const m = t.match(/punteggio mentale è ridotto di (\d+d\d+(?:[+-]\d+)?|\d+) punt[oi] in modo permanente \(tira 1d3: ([^)]*)\)/i);
    if (m) { const q = /d/.test(m[1]) ? tira(m[1], rng) : null, n = q ? q.totale : +m[1], st = sottoTiro(`(1d3 = ${m[2]})`, rng);
      out.push({ k: 'penalita', nome: `${st.valore} −${n} permanente`, mods: { altro: `${st.valore} −${n} (punteggio)` }, tiro: [q ? `${m[1]} = ${n}` : '', st.tiro].filter(Boolean).join(', ') }); } }
  { const m = t.match(/Punti Ferita che i tuoi Punti Fatica sono ridotti in modo permanente di (\d+) punt[oi] per livello/i);
    if (m) out.push({ k: 'penalita', nome: `Punti Fatica e Ferita max −${m[1]} per livello`, mods: { fatica_max_liv: -m[1], ferita_max_liv: -m[1] } }); }
  if (/Un organo interno è compromesso/i.test(t)) out.push({ k: 'organo' });
  // amputazioni e dita
  const lato = (i) => { const f = fraseDi(i).f, st = /\(1d4 = 1-2: (sinistr[oa]), 3-4: (destr[oa])\)/.test(f) ? sottoTiro(f.match(/\(1d4 = 1-2: sinistr[oa], 3-4: destr[oa]\)/)[0], rng) : null;
    return st ? { lato: latoDi(st.valore), tiro: st.tiro } : { lato: '', tiro: null }; };
  { const casi = [['mano', /stacca di netto la mano|la mano e l'attacco te la stacca di netto/i], ['braccio', /stacca il braccio/i], ['piede', /stacca di netto il piede/i],
      ['gamba', /la gamba all'altezza del ginocchio/i], ['occhio', /ti cava un occhio/i]];
    for (const [loc, re] of casi) { const m = t.match(re); if (m) out.push({ k: 'amputazione', loc, ...lato(m.index) }); }
    const v = t.match(/recide una parte del volto (\(1d4 = [^)]*\))/i);
    if (v) { const st = sottoTiro(v[1], rng), x = st.valore;
      out.push({ k: 'amputazione', loc: /orecchio/.test(x) ? 'orecchio' : /mento/.test(x) ? 'mento' : 'naso', lato: latoDi(x), tiro: st.tiro, parte: x }); }
    const r = /(?:stacca|) ?(\d+d\d+|\d+) dit[oa] (della mano|del piede)/gi; let m;
    while ((m = r.exec(t))) { const q = /d/.test(m[1]) ? tira(m[1], rng) : null; const l = lato(m.index);
      out.push({ k: 'dita', parte: /mano/.test(m[2]) ? 'mano' : 'piede', n: q ? q.totale : +m[1], lato: l.lato, tiro: [q ? `${m[1]} = ${q.totale}` : '', l.tiro].filter(Boolean).join(', ') || null }); } }
  if (/\bcoma\b/i.test(t)) out.push({ k: 'condizione', nome: 'Privo di Sensi', etichetta: 'Coma', durata: { tipo: 'permanente' }, nota: (t.match(/[^.]*\bcoma\b[^.]*\./i) || [''])[0].trim() });
  if (/arti inferiori sono paralizzati/i.test(t)) out.push({ k: 'altro', nome: 'Arti inferiori paralizzati', durata: { tipo: 'permanente' }, nota: 'Niente cariche, corse o ritirate, anche se torna a camminare.' });
  if (/\bSei morto\b/i.test(t)) out.push({ k: 'morte' });
  if (/ti posizioni ultimo nell'ordine di Iniziativa/i.test(t)) out.push({ k: 'ultimo' });
  // oggetto indossato: slot tirato (nota ¹ del Vol. 3) e 50% distrutto; gli altri oggetti restano come nota
  for (const f of fr) {
    if (/oggetto indossato/i.test(f.f)) {
      const st = sottoTiri(f.f).find(x => /slot|oggetto impugnato/.test(x.corpo)), sl = st ? tiraSottoTiro(st, rng) : null;
      let esito = /distrutto|si distrugge/.test(f.f) ? 'è distrutto' : /due volte/.test(f.f) ? 'si danneggia due volte' : 'si danneggia', d50 = null;
      if (/al 50% si distrugge/.test(f.f)) { d50 = d(100, rng); esito = d50 <= 50 ? 'è distrutto' : /altrimenti si danneggia due volte/.test(f.f) ? 'si danneggia due volte' : 'si danneggia'; }
      out.push({ k: 'oggetto', slot: sl ? sl.valore : '', tiro: [sl ? sl.tiro : '', d50 !== null ? `d% ${d50}` : ''].filter(Boolean).join(', '), esito, testo: f.f.trim() });
    } else if (/oggett[oi]|slot|recuperat[oi] da terra/i.test(f.f) && !/\bdit[oa]\b/.test(f.f)) out.push({ k: 'nota', testo: f.f.trim() });
  }
  return out;
}
function descriviComponente(cp) {
  const dur = dd => !dd ? '' : dd.legata ? (dd.legata === 'el' ? ' finché l\'emorragia lieve non viene curata' : ` finché la ferita di gravità ${dd.legata.slice(1)} non viene curata`)
    : dd.tipo === 'permanente' ? ' permanente' : dd.tipo === 'libera' ? '' : ` per ${dd.n} ${dd.unita}` + (dd.seguente ? ' (stordito e poi barcollante: barcollante per 2 round)' : '') + (dd.tiro ? ` (${dd.tiro})` : '');
  switch (cp.k) {
    case 'condizione': return `${cp.etichetta ? cp.etichetta + ': ' : ''}${cp.nome}${cp.perc ? ' ' + cp.perc + '%' : ''}${dur(cp.durata)}`;
    case 'altro': return `${cp.nome}${dur(cp.durata)}`;
    case 'ferita': return `Ferita di gravità ${cp.gravita}: contatore delle cure 0/${cp.pf} PF`;
    case 'emorragia_lieve': return `Emorragia lieve (${cp.pf} PF)` + (cp.timer ? `: morte tra ${cp.timer.n} ${cp.timer.unita} se non è fermata (${cp.timer.tiro})` : ', senza morte a tempo');
    case 'emorragia_grave': return `Emorragia grave (${cp.pf} PF): a fine turno ${cp.passo}% cumulabile di morire`;
    case 'panico': return `Attacco di panico: a fine turno ${cp.passo}% cumulabile di morire; finisce con ${cp.azioni === 2 ? 'due azioni di round completo consecutive' : 'un\'azione di round completo'}`;
    case 'penalita': return cp.nome + (cp.tiro ? ` (${cp.tiro})` : '');
    case 'organo': return 'Organo compromesso: Punti Fatica dal Rifiatare e dal riposo dimezzati (la seconda volta a un terzo)';
    case 'amputazione': return `Amputazione: ${cp.parte || cp.loc}${!cp.parte ? conLato(cp.loc, cp.lato) : ''}` + (cp.tiro ? ` (${cp.tiro})` : '');
    case 'dita': return `Dita perse: ${cp.n} (${cp.parte}${conLato(cp.parte, cp.lato)})` + (cp.tiro ? ` (${cp.tiro})` : '');
    case 'morte': return 'Morte (avviso con il 20% del Morente)';
    case 'ultimo': return 'Ultimo nell\'ordine di iniziativa (se ha già agito in questo round, non agisce di nuovo)';
    case 'oggetto': return `Oggetto ${cp.slot ? 'nello ' + cp.slot : 'indossato'}: ${cp.esito}` + (cp.tiro ? ` (${cp.tiro})` : '') + '; slot vuoto: l\'oggetto successivo della nota ¹';
    default: return 'Nota: ' + cp.testo;
  }
}
// attacca i componenti scelti al PG; FER = dati di ferite.json
function attaccaFerita(camp, pgId, comps, rng, FER, meta) {
  const chi = typeof pgId === 'object' ? pgId : { pg: pgId };
  const c = clona(camp), chiavi = {}, fonte = (meta && meta.titolo) || 'Ferita grave';
  if (chi.riga && !(c.combattimento && c.combattimento.righe[chi.riga])) throw new Error('creatura non trovata');
  const p = { scheda: { nome: nomeDi(c, chi) } };
  log(c, `${p.scheda.nome}: ${fonte}` + (meta && meta.testo ? ` — ${normalizza(meta.testo)}` : ''));
  const base = { fonte };
  const ampDa = (loc, lato) => {
    const a = FER.amputazioni.find(x => x.id === loc); if (!a) throw new Error('locazione sconosciuta: ' + loc);
    const ent = a.entrambi || (FER.amputazioni.find(x => x.gruppo === a.gruppo && x.entrambi) || {}).entrambi || null;
    const nomeEnt = { superiori: 'Arti superiori', inferiori: 'Arti inferiori', orecchi: 'Orecchie', occhi: 'Occhi' }[a.gruppo] || a.nome;
    return { id: a.id, nome: a.nome, gruppo: a.gruppo, grado: a.grado, lato: lato || '', singolo: clona(a.singolo), entrambi: clona(ent), nome_entrambi: nomeEnt, dita_perse: FER.dita_perse };
  };
  for (const cp of comps.filter(x => x.k === 'ferita' || x.k === 'emorragia_lieve')) {
    const m = cp.k === 'ferita' ? nuovoMalus(c, chi, { ...base, tipo: 'ferita', nome: `Ferita gravità ${cp.gravita}`, gravita: cp.gravita, pf: cp.pf, durata: { tipo: 'libera' } }, rng)
      : nuovoMalus(c, chi, { ...base, tipo: 'emorragia_lieve', nome: 'Emorragia lieve', pf: cp.pf, durata: { tipo: 'libera' }, morteTra: cp.timer ? cp.timer.n * UNITA_ROUND[cp.timer.unita] : undefined }, rng);
    chiavi[cp.key] = m.id;
  }
  const durata = dd => dd && dd.legata ? (chiavi[dd.legata] ? { tipo: 'curata', legata: chiavi[dd.legata] } : { tipo: 'libera' }) : dd;
  for (const cp of comps) {
    switch (cp.k) {
      case 'condizione': nuovoMalus(c, chi, { ...base, tipo: 'condizione', nome: cp.nome, perc: cp.perc || undefined, etichetta: cp.etichetta, durata: durata(cp.durata) }, rng); if (cp.nota) log(c, `${p.scheda.nome}: ${cp.nota}`); break;
      case 'altro': nuovoMalus(c, chi, { ...base, tipo: 'altro', nome: cp.nome, durata: durata(cp.durata) }, rng); if (cp.nota) log(c, `${p.scheda.nome}: ${cp.nota}`); break;
      case 'emorragia_grave': nuovoMalus(c, chi, { ...base, tipo: 'emorragia_grave', nome: 'Emorragia grave', pf: cp.pf, passo: cp.passo, durata: { tipo: 'libera' } }, rng); break;
      case 'panico': nuovoMalus(c, chi, { ...base, tipo: 'panico', nome: 'Attacco di panico', passo: cp.passo, azioni: cp.azioni, durata: { tipo: 'libera' } }, rng); break;
      case 'penalita': nuovoMalus(c, chi, { ...base, tipo: 'penalita', nome: cp.nome, mods: cp.mods, durata: { tipo: 'permanente' } }, rng); break;
      case 'organo': nuovoMalus(c, chi, { ...base, tipo: 'organo', nome: 'Organo compromesso', durata: { tipo: 'permanente' } }, rng); break;
      case 'amputazione': { const a = ampDa(cp.loc, cp.lato); nuovoMalus(c, chi, { ...base, tipo: 'amputazione', nome: `Amputazione: ${(cp.parte || a.nome).replace(/^./, x => x.toUpperCase())}${!cp.parte ? conLato(a.id, cp.lato) : ''}`, amp: a, durata: { tipo: 'permanente' } }, rng); break; }
      case 'dita': nuovoMalus(c, chi, { ...base, tipo: 'dita', nome: `Dita perse: ${cp.n} (${cp.parte}${conLato(cp.parte, cp.lato)})`, dita: { parte: cp.parte, n: cp.n, lato: cp.lato || '' }, amp: ampDa(cp.parte, cp.lato), durata: { tipo: 'permanente' } }, rng); break;
      case 'morte': muore(c, creaturaDi(c, chi), fonte + ': «Sei morto»'); break;
      case 'nota': log(c, `${p.scheda.nome}: ${cp.testo}`); break;
      case 'oggetto': log(c, `${p.scheda.nome}: ${descriviComponente(cp)}`); break;
      case 'ultimo': mettiUltimo(c, chi.pg || { riga: chi.riga }); break;
    }
  }
  return c;
}
// «ti posizioni ultimo nell'ordine di Iniziativa (non agisci nuovamente se hai già agito durante questo turno)»
function mettiUltimo(c, pgId) {
  const cb = c.combattimento, chi = typeof pgId === 'object' ? pgId : { pg: pgId }, p = { scheda: { nome: nomeDi(c, chi) } };
  if (!cb) { log(c, `${p.scheda.nome}: ultimo nell'ordine di iniziativa (vale al prossimo combattimento solo se il GM lo decide)`); return; }
  const id = chi.riga || rigaDiPG(cb, chi.pg), i = cb.ordine.indexOf(id); if (i < 0) return;
  const r = cb.righe[id], corrente = cb.ordine[cb.turno], giaAgito = i <= cb.turno;
  const altri = cb.ordine.filter(x => x !== id).map(x => cb.righe[x].totale);
  if (altri.length) r.totale = Math.min(r.totale, Math.min(...altri) - 1);
  cb.ordine.splice(i, 1); cb.ordine.push(id);
  if (giaAgito) r.salta = cb.round; // in questo round non agisce di nuovo
  if (corrente === id) { cb.turno = Math.max(0, i); if (cb.turno >= cb.ordine.length - 1) cb.turno = cb.ordine.length - 1; }
  else cb.turno = cb.ordine.indexOf(corrente);
  if (corrente === id) saltaFuori(cb);
  log(c, `${p.scheda.nome} passa ultimo nell'ordine di iniziativa (${r.totale})` + (giaAgito ? ', non agisce di nuovo in questo round' : ''));
}
// Ferite gravi (Q1–Q3, anticipate): la riga si sceglie dal valore dei Punti Ferita; per la tabella del tiro per colpire
// la locazione esce dal 1d8 (o la sceglie il GM). Restituisce il testo della riga e i componenti già scomposti.
function feritaDaTabella(FER, tab, riga, rng, locN) {
  const T = FER.ferite_gravi.find(x => x.id === tab); if (!T) throw new Error('tabella delle Ferite gravi sconosciuta');
  const r = String(Math.max(-15, Math.min(-1, Math.trunc(riga))));
  let righe = T.righe, loc = null, tiroLoc = null;
  if (T.locazioni) {
    if (!locN) { locN = d(8, rng); tiroLoc = `1d8 = ${locN}`; }
    loc = T.locazioni.find(l => locN >= l.da && locN <= l.a); if (!loc) throw new Error('locazione non valida');
    righe = T.righe_per_locazione[loc.righe];
  }
  const testo = righe[r], comps = scomponiFerita(testo, rng);
  if (loc && loc.lato) for (const k of comps) if ((k.k === 'amputazione' && !k.parte || k.k === 'dita') && !k.lato) k.lato = loc.lato;
  return { tabella: T.nome, riga: +r, locazione: loc ? loc.nome : null, locN, tiroLoc, testo,
    titolo: `Ferita grave ${r} · ${T.nome}` + (loc ? ` · ${loc.nome}` : ''), comps };
}
function rigaFermare(FER, m) { return FER.fermare.find(r => r.id === (m.tipo === 'ferita' ? 'gravita_' + m.gravita : m.tipo)); }
// cure magiche dirette alla ferita o all'emorragia (anche a più riprese): non toccano i PF
function curaDiretta(camp, chi, id, n) {
  if (!(Number.isInteger(n) && n > 0)) throw new Error('cura non valida');
  const c = clona(camp), { x, m } = trovaMalus(c, chi, id);
  if (m.pf === undefined) throw new Error('questo malus non si cura con i PF');
  m.cure += n; log(c, `${x.nome}: ${n} PF di cura diretti a ${m.nome} (${Math.min(m.cure, m.pf)}/${m.pf})`);
  if (m.cure >= m.pf) guarisci(c, x, m, 'è guarita (cure magiche)');
  return c;
}
// I2: prova di Professione (cerusico) con la tabella «Fermare le emorragie e curare le ferite gravi»
function cerusico(camp, chi, id, totale, senzaMedicinali, rng, FER) {
  if (!Number.isInteger(totale)) throw new Error('risultato della prova non valido');
  const c = clona(camp), { x, m } = trovaMalus(c, chi, id), riga = rigaFermare(FER, m);
  if (!riga) throw new Error('questo malus non si cura con Professione (cerusico)');
  if (m.cer.guarisce != null) throw new Error(`guarisce già: ${formatoData(c, m.cer.guarisce)}`);
  if (m.cer.prossimo != null && c.tempo.R < m.cer.prossimo) throw new Error(`si può ritentare da ${formatoData(c, m.cer.prossimo)}`);
  if (c.medicinali && c.medicinali.attivo) { // AC3-4: con il contatore acceso le unità si scalano; se non bastano, −5 da solo
    if (c.medicinali.n >= riga.medicinali) { c.medicinali.n -= riga.medicinali; senzaMedicinali = false; } else senzaMedicinali = true; }
  const cd = m.cer.cd !== null ? m.cer.cd : riga.cd, eff = totale + (senzaMedicinali ? FER.senza_medicinali : 0);
  m.cer.tentativi++;
  const med = senzaMedicinali ? `senza medicinali (${FER.senza_medicinali})` : `${riga.medicinali} unità di medicinali`;
  const riuscita = eff >= cd;
  if (riuscita) {
    if (!riga.guarigione) { guarisci(c, x, m, `fermata con Professione (cerusico) ${eff} su CD ${cd}, ${med}`); return { camp: c, riuscita, cd, totale: eff }; }
    m.cer.guarisce = c.tempo.R + riga.guarigione.n * ROUND_GIORNO;
    log(c, `${x.nome}: ${m.nome}, Professione (cerusico) ${eff} su CD ${cd} riuscita (${med}): guarisce il ${formatoData(c, m.cer.guarisce)}`);
  } else {
    const att = riga.ritentare.unita === 'round' ? tira(riga.ritentare.espr, rng).totale : +riga.ritentare.espr * ROUND_GIORNO;
    m.cer.prossimo = c.tempo.R + att; m.cer.cd = cd + riga.variazione_cd;
    log(c, `${x.nome}: ${m.nome}, Professione (cerusico) ${eff} su CD ${cd} fallita (${med}); si ritenta tra ${formatoDurata(att)} con CD ${m.cer.cd}`);
  }
  return { camp: c, riuscita, cd, totale: eff };
}
// attacco di panico: «Puoi mettere fine al panico spendendo un'azione (o due azioni consecutive) di round completo»
function spendiRoundCompleto(camp, chi, id) {
  const c = clona(camp), { x, m } = trovaMalus(c, chi, id);
  if (m.tipo !== 'panico') throw new Error('solo per l\'attacco di panico');
  const q = c.combattimento ? c.combattimento.round : c.tempo.R;
  if (m.spese.length && m.spese[m.spese.length - 1] === q) throw new Error('già spesa in questo round');
  m.spese.push(q);
  const ult = m.spese.slice(-m.azioni), consecutive = ult.length === m.azioni && ult.every((v, i) => i === 0 || v === ult[i - 1] + 1);
  if (consecutive) guarisci(c, x, m, `finisce (${m.azioni === 2 ? 'due azioni' : 'un\'azione'} di round completo)`);
  else log(c, `${x.nome}: ${m.nome}, azione di round completo ${ult.length}/${m.azioni}`);
  return c;
}
// G nel combattimento: le azioni sui malus si possono annullare con «Indietro»
function conStoria(prima, dopo) {
  if (dopo.combattimento && prima.combattimento) { dopo.combattimento.storia = prima.combattimento.storia.concat([istantanea(prima)]).slice(-200); }
  return dopo;
}
function dataBreve(c, R) { const t = scomponi(c, R); return `${t.giorno} ${c.calendario.mesi[t.mese].nome}`; }
// testo breve per le etichette (chip) del riquadro e delle righe
function descriviMalus(c, m) {
  let t = nomeEsteso(m);
  if (m.etichetta) t = `${m.etichetta}: ${t}`;
  const extra = [];
  if (m.pf !== undefined) extra.push(`${Math.min(m.cure, m.pf)}/${m.pf} PF`);
  if (m.morte_R != null) extra.push(`morte ${formatoData(c, m.morte_R).slice(-5)}`);
  if (m.cer && m.cer.guarisce != null) extra.push(`guarisce ${dataBreve(c, m.cer.guarisce)}`);
  if (m.tipo === 'emorragia_grave' || m.tipo === 'panico') extra.push(`${m.p}%`);
  if (m.vel) extra.push(`${m.per.ts} CD ${m.per.cd}` + (m.vel.volte ? ` · ${m.vel.volte - m.vel.restanti}/${m.vel.volte}` : '') + (m.vel.totale ? ` · tot. ${m.vel.totale}` : ''));
  else if (m.per) extra.push(`${m.per.ts} CD ${m.per.cd}`);
  const dd = descriviDurata(c, m); if (dd && m.durata.tipo !== 'permanente') extra.push(dd);
  return t + (extra.length ? ' · ' + extra.join(' · ') : '');
}

// ------------------------------------------------------------------ Build 2b: bestiario e PNG (M), incontri (N), tattiche (O)
// Scheda di una creatura (Struttura_Scheda_PNG.md): i campi «in linea» sono quelli dello stat block (§10) e servono al gioco;
// la «guida» contiene i dati inseriti della scheda guidata (M4): quando è attiva, i valori calcolati riempiono i campi in linea.
const XP_GS = { '1/8': 50, '1/6': 65, '1/4': 100, '1/3': 135, '1/2': 200, 1: 400, 2: 600, 3: 800, 4: 1200, 5: 1600, 6: 2400, 7: 3200, 8: 4800, 9: 6400, 10: 9600,
  11: 12800, 12: 19200, 13: 25600, 14: 38400, 15: 51200, 16: 76800, 17: 102400, 18: 153600, 19: 204800, 20: 307200, 21: 409600, 22: 614400, 23: 819200, 24: 1228800, 25: 1638400 };
const MEDIE_DV = { 4: 3, 6: 4, 8: 5.5, 10: 6.5, 12: 8 };             // ritiro della Collana (d4 come d6 − 1, non usato dalle classi)
const TAGLIE_PNG = { piccola: { nome: 'Piccola', ca: 1, tc: 1, bmc: -2, dmc: -2, furt: 2 }, media: { nome: 'Media', ca: 0, tc: 0, bmc: 0, dmc: 0, furt: 0 },
  grande_speciale: { nome: 'Grande speciale', ca: -1, tc: -1, bmc: 2, dmc: 2, furt: -2 } };
const CLASSI = ['Alchimista', 'Ammazzamostri', 'Arcanista', 'Barbaro', 'Bardo', 'Berserker', 'Cavaliere', 'Convocatore', 'Custode grigio', 'Dominatore', 'Druido',
  'Erudito', 'Fattucchiere', 'Guardia nera', 'Guerriero', 'Inquisitore', 'Intrepido', 'Inventore', 'Ladro', 'Magus', 'Malefactor', 'Marzialista', 'Morfico',
  'Necrarca', 'Nobile', 'Oracolo', 'Paladino', 'Pistolero', 'Purificatore', 'Ranger', 'Ritualista', 'Sacerdote', 'Sigillatore', 'Stregone'];
const CAR = ['For', 'Des', 'Cos', 'Int', 'Sag', 'Car'];
const ABIL_CAR = { 'Acrobazia': 'Des', 'Artista della fuga': 'Des', 'Camuffare': 'Car', 'Cavalcare': 'Des', 'Conoscenze': 'Int', 'Diplomazia': 'Car',
  'Disattivare congegni': 'Des', 'Furtività': 'Des', 'Intimidire': 'Car', 'Intrattenere': 'Car', 'Intuizione': 'Sag', 'Nuotare': 'For', 'Percezione': 'Sag',
  'Professione': 'Sag', 'Raggirare': 'Car', 'Rapidità di mano': 'Des', 'Sapienza magica': 'Int', 'Scalare': 'For', 'Sopravvivenza': 'Sag',
  'Utilizzare congegni magici': 'Car', 'Valutare': 'Int', 'Volare': 'Des' };
const TATTICHE = [['prima', 'Prima del combattimento'], ['r1', 'Round 1'], ['r23', 'Round 2–3'], ['fatica', 'Finita la Fatica'], ['fuga', 'Fuga o resa'], ['tratto', 'Tratto razziale']];
const CAMPI_TESTO = ['nome', 'epiteto', 'classi_testo', 'note_testata', 'fonte', 'razza_riga', 'allineamento', 'ini_nota', 'sensi', 'perc_nota', 'aura', 'ca_scomp', 'pf_dadi', 'pf_nota', 'ts_note', 'difese',
  'velocita', 'bab', 'bmc', 'dmc', 'mischia', 'distanza', 'speciali', 'incantesimi', 'talenti', 'abilita', 'lingue', 'tratti', 'sintonia', 'equip', 'statistiche_altro', 'altro',
  'aspetto', 'carattere', 'descrizione_estesa', 'ambiente']; // Build 5a: «── DESCRIZIONE ──», Descrizione estesa, «── ECOLOGIA ── Ambiente:» (AG2-D/E)
const CAMPI_NUM = ['livello', 'iniziativa', 'percezione', 'ca', 'ca_contatto', 'ca_sprovvista', 'pf', 'fatica', 'ferita', 'tempra', 'riflessi', 'volonta', 'xp'];
const segnoN = n => (n >= 0 ? '+' : '−') + Math.abs(n);
const migliaia = n => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
const numero = s => { if (s === null || s === undefined || s === '') return null; const x = String(s).replace(/[−–]/g, '-').replace(/\s/g, '').match(/^[+-]?\d+/); return x ? parseInt(x[0], 10) : null; };
const modCar = v => v === null || v === undefined ? 0 : Math.floor((v - 10) / 2);
function guidaVuota(tipo) {
  return { attiva: tipo !== 'mostro_pf1', classi: [{ classe: '', livello: 1, archetipo: '', dv: 8 }], razza: '', tratto_bonus: '', taglia: 'media',
    armatura: { nome: '', base: 0, sintonia: 0, des_max: null }, scudo: { nome: '', base: 0, sintonia: 0 }, naturale: 0, deviazione: 0, schivare: 0, altri_ca: 0,
    robustezza: false, pf_extra: 0, bab: 0, ts_base: { tempra: 0, riflessi: 0, volonta: 0 }, ts_extra: { tempra: 0, riflessi: 0, volonta: 0 }, ts_condizionali: '', iniziativa_extra: 0,
    armi: [], attacco_poderoso: false, abilita: [], talenti: [], pf_bestiario: null, gs_bestiario: '' };
}
function schedaVuota(tipo = 'png') {
  const s = { id: '', tipo_scheda: tipo === 'mostro_pf1' ? 'mostro_pf1' : 'png', alleato: false, capacita_trama: false, gs: '', n_suggerito: 1, solo_ferita: false,
    car: { For: 10, Des: 10, Cos: 10, Int: 10, Sag: 10, Car: 10 }, tattiche: { prima: '', r1: '', r23: '', fatica: '', fuga: '', tratto: '', generale: '' },
    tesoro: null, extra: [], etichette: [], preferito: false, guida: guidaVuota(tipo), creata: 0, modificata: 0 };
  for (const k of CAMPI_TESTO) s[k] = '';
  for (const k of CAMPI_NUM) s[k] = null;
  return s;
}
// nomi in maiuscolo dei documenti → «Mortimer von Crist, «L'Imbalsamatore»»
const MINUSCOLE = new Set(['di', 'del', 'della', 'dei', 'degli', 'delle', 'da', 'dal', 'dalla', 'de', 'von', 'van', 'e', 'o', 'in', 'a', 'al', 'alla', 'lo', 'la', 'le', 'gli']);
function nomeProprio(t) {
  const s = String(t).trim(); if (/[a-zà-ÿ]/.test(s.replace(/\([^)]*\)/g, ''))) return s;
  let i = 0;
  return s.toLowerCase().replace(/[\p{L}']+/gu, w => { const primo = i++ === 0; if (!primo && MINUSCOLE.has(w)) return w;
    return w.replace(/^(l'|d'|dell'|all'|nell'|un')?(\p{L})/u, (m, art, l) => (art ? (primo ? art[0].toUpperCase() + art.slice(1) : art) : '') + l.toUpperCase()); });
}
function tettoSintonia(L) { return L >= 17 ? 5 : L >= 15 ? 4 : L >= 12 ? 3 : L >= 9 ? 2 : L >= 4 ? 1 : 0; }
function gsDaLivello(L, cap) { return L <= 1 ? (cap ? '1' : '1/2') : String(cap ? L : L - 1); }
function xpDi(s) { if (s.alleato) return null; const v = XP_GS[String(s.gs).trim()]; return v === undefined ? (s.xp || null) : v; }

// ---------- «Incolla»: lettura degli stat block (M3)
const RE_CLASSE = new RegExp('(' + CLASSI.map(x => x.replace(' ', '\\s+')).join('|') + ')(?:\\s*\\(([^)]*)\\))?\\s+(\\d{1,2})(?![\\d°])', 'gi');
const RE_GS = /(?:^|\s)·\s*(?:vale\s+)?GS\s*(\d+(?:\/\d+)?)/;
function eTestata(riga) {
  const t = riga.trim(); if (!RE_GS.test(t)) return false;
  const nome = t.split(/\s+(?:—|·)\s+/)[0].replace(/\([^)]*\)|«[^»]*»/g, '');
  const lettere = nome.match(/\p{L}/gu) || [];
  return lettere.length >= 2 && lettere.filter(l => l === l.toUpperCase()).length / lettere.length >= 0.8;
}
const TIPI_CREATURA = /\b(aberrazione|animale|bestia|costrutto|drago|esterno|folletto|gigante|melma|non morto|parassita|umanoide|vegetale|mutaforma|razza:)/i;
const ALLINEAMENTO = /^(legale|neutrale|caotic[oa]|[LNC][BNM]\b|N\b)/i;
// AG2-D: titolo della descrizione lunga fuori dal riquadro («Descrizione», «Aspetto e storia»…)
const TITOLO_DESC = /^(?:📖\s*)?(Descrizione(?: estesa| dettagliata| lunga)?|Aspetto e storia|Aspetto e carattere|Storia)\s*(?:[:—–-]\s*(.*))?$/iu;
const FINE_BLOCCO = /^(\d+(\.\d+)+\s*[—–·-]|PROFILO\b|NOTE SULLA SCHEDA|[📖📌🎲⚔🧭💬🗺💰①②③]|\d+\s*·\s*[IVX]+\.)/u;
const CHIAVI_RIGA = /^(Razza|Base|Iniziativa|Aur[ae]|CA|PF|TS|RD|RE|RI|Immunit|Resistenz|Vulnerabilit|Debolezz|Velocit|Spazio|BaB|BMC|CMB|DMC|CMD|Mischia|Distanza|Attacchi speciali|Incantesimi|Capacità magiche|CAPACITÀ MAGICHE|For\b|FOR\b|Talenti|Abilit|Lingue|Linguaggi|Tratti razziali|Sintonia|Equipaggiamento|Tesoro|Gesta|Grinta|Qualità speciali|Prima del combattimento|Round|Finita la Fatica|Fuga o resa|Tratto razziale)/;
function sezioneDi(titolo) {
  const t = titolo.toUpperCase();
  if (/^DIFES/.test(t)) return 'difesa'; if (/^OFFES/.test(t)) return 'offesa'; if (/^STATISTICH/.test(t)) return 'statistiche';
  if (/^TATTIC/.test(t)) return 'tattiche'; if (/^(ATTACCHI SPECIALI|CAPACITÀ|SPECIAL)/.test(t)) return 'speciali';
  if (/^SINTONIA/.test(t)) return 'sintonia'; if (/^(XP|GS)$/.test(t)) return 'ignora';
  if (/^DESCRIZION/.test(t)) return 'descrizione'; if (/^ECOLOGI/.test(t)) return 'ecologia'; return 'extra';
}
// righe logiche: le righe che continuano la precedente (rientrate, in minuscolo, con «·», «(», «=» o dopo una virgola) si uniscono
function righeLogiche(righe) {
  const out = [];
  for (const raw of righe) {
    const t = raw.trim(); if (!t) continue;
    const prec = out[out.length - 1];
    const cont = prec && !/^[─━]{2,}/.test(t) && !/^[─━]{2,}/.test(prec.t) && !CHIAVI_RIGA.test(t) && !/^\[\s*10\b/.test(t) &&
      (/^\s/.test(raw) || /^[a-zà-ù·(=+−–\-]/.test(t) || /[,;(—–\-/]$/.test(prec.t));
    if (cont) prec.t += (/^\s/.test(raw) || /^[·(=]/.test(t) ? '\n  ' : ' ') + t; else out.push({ t });
  }
  return out.map(x => x.t);
}
const unisci = (a, b) => [a, b].filter(Boolean).join('\n');
const sezioniTesto = { difesa: 'DIFESA', offesa: 'OFFESA', statistiche: 'STATISTICHE', tattiche: 'TATTICHE' };
function leggiTestata(t, s) {
  const q = t.match(/\((?:x|×)\s*(\d+)\)/i); if (q) { s.n_suggerito = +q[1]; t = t.replace(q[0], '').replace(/\s{2,}/g, ' '); }
  const segs = t.split(/\s+·\s+/).map(x => x.trim()).filter(Boolean);
  const [nomeRaw, ...dopo] = segs[0].split(/\s+—\s+/);
  s.nome = nomeProprio(nomeRaw.trim());
  const desc = [];
  const resto = dopo.join(' — ');
  const classi = [...resto.matchAll(RE_CLASSE)];
  if (classi.length) s.classi_testo = resto.trim(); else if (resto) s.epiteto = resto.trim();
  for (const seg of segs.slice(1)) {
    let m;
    if ((m = seg.match(/^(?:vale\s+)?GS\s*(\d+(?:\/\d+)?)/))) { s.gs = m[1]; continue; }
    if ((m = seg.match(/^XP\s*([\d.]+)\s*(.*)$/))) {
      s.xp = +m[1].replace(/\./g, '') || null; let r = m[2].replace(/^ciascun[oa]\s*/, '');
      if (/alleato/i.test(r)) { s.alleato = true; r = r.replace(/\(alleato[^)]*\)/i, '').trim(); }
      r = r.replace(/^[—–-]\s*/, '').trim(); if (r) s.fonte = r; continue;
    }
    if (/^XP\s*—/.test(seg) || /non si assegna/i.test(seg)) { s.alleato = true; continue; }
    desc.push(seg);
  }
  if (/alleato/i.test(t) && /non si assegna/i.test(t)) s.alleato = true;
  s.note_testata = desc.join(' · ');
  return classi;
}
// «💰 TESORO — da generare · Livello di riferimento: 12 · Quantità: 1 primario · Dove/chi lo porta: … · Note: …»
function leggiTesoro(r) {
  const t = { livello: '', quantita: '', dove: '', note: '' }, segs = r.replace(/^💰\s*TESORO\s*[—–-]?\s*(da generare)?[\s·:]*/u, '').split(/\s+·\s+/), resto = [];
  for (const x of segs) { let m;
    if ((m = x.match(/^Livello[^:]*:\s*(.+)$/i))) t.livello = m[1].trim(); else if ((m = x.match(/^Quantit[àa]\s*:\s*(.+)$/i))) t.quantita = m[1].trim();
    else if ((m = x.match(/^(?:Dove|Chi)[^:]*:\s*(.+)$/i))) t.dove = m[1].trim(); else if ((m = x.match(/^Note\s*:\s*(.+)$/i))) t.note = [t.note, m[1].trim()].filter(Boolean).join(' · ');
    else if (x.trim()) resto.push(x.trim()); }
  if (resto.length) t.note = [t.note, ...resto].filter(Boolean).join(' · ');
  return t;
}
function livelloDaClassi(classi) { return classi.reduce((a, m) => a + +m[3], 0); }
function leggiParti(riga) { return riga.split(/\s+\|\s+/).map(x => x.trim()).filter(Boolean); }
function leggiBlocco(righe) {
  const s = schedaVuota('png'); s.guida.attiva = false;
  const nonRic = [], extra = [];
  let classi = leggiTestata(righe[0], s);
  let sez = 'testa', dopoSez = 'testa', titoloExtra = '', ultimaDif = null, codaCA = '';
  const buf = { tattiche: [], statistiche: [], speciali: [] };
  const logiche = righeLogiche(righe.slice(1));
  for (const r of logiche) {
    const h = r.match(/^[─━]{2,}\s*(.+?)\s*[─━]{2,}\s*$/);
    if (h) { sez = sezioneDi(h[1]); if (sez === 'extra') { titoloExtra = h[1]; extra.push({ titolo: h[1], testo: '', dopo: dopoSez }); } else if (sez !== 'ignora' && sez !== 'sintonia') dopoSez = sez;
      if (sez === 'tattiche' && /\(/.test(h[1])) buf.tattiche.push(h[1].replace(/^TATTICHE\s*/i, '')); if (sez === 'descrizione' || sez === 'ecologia') sez = sez; continue; }
    if (sez === 'descrizione' || sez === 'ecologia') { // Build 5a (AG2-D/E)
      let m;
      if (sez === 'descrizione' && (m = r.match(/^Aspetto\s*:\s*([^]*)$/i))) { s.aspetto = unisci(s.aspetto, m[1].trim()); continue; }
      if (sez === 'descrizione' && (m = r.match(/^Carattere\s*:\s*([^]*)$/i))) { s.carattere = unisci(s.carattere, m[1].trim()); continue; }
      if (sez === 'ecologia' && (m = r.match(/^Ambiente\s*:\s*([^]*)$/i))) { s.ambiente = [s.ambiente, m[1].trim()].filter(Boolean).join('; '); continue; }
      if (!FINE_BLOCCO.test(r) && !/^💰/u.test(r) && !TITOLO_DESC.test(r)) { let e = extra[extra.length - 1];
        const tit = sez === 'descrizione' ? 'DESCRIZIONE' : 'ECOLOGIA';
        if (!e || e.titolo !== tit) extra.push(e = { titolo: tit, testo: '', dopo: sez === 'descrizione' ? 'testa' : 'statistiche' }); e.testo = unisci(e.testo, r); continue; }
    }
    if (/^💰\s*TESORO/u.test(r)) { s.tesoro = leggiTesoro(r); continue; }
    if (FINE_BLOCCO.test(r) || TITOLO_DESC.test(r)) break;
    if (sez === 'testa') {
      if (/^Iniziativa\b/i.test(r)) {
        const m = r.match(/Iniziativa\s*([+−–-]\s*\d+)\s*([^|\n]*)/i); if (m) { s.iniziativa = numero(m[1]); if (m[2].trim()) s.ini_nota = m[2].trim(); }
        const se = r.match(/Sensi\s*:\s*([^|\n]+)/i); if (se) s.sensi = se[1].trim();
        const pe = r.match(/Percezione\s*([+−–-]\s*\d+)\s*([^|\n]*)/i); if (pe) { s.percezione = numero(pe[1]); if (pe[2].trim()) s.perc_nota = pe[2].trim(); }
        continue;
      }
      if (/^Aur[ae]\b/i.test(r)) { s.aura = unisci(s.aura, r.replace(/^Aur[ae]\s*:?\s*/i, '')); continue; }
      if (!s.razza_riga && (TIPI_CREATURA.test(r) || / \| /.test(r)) && !/^Base\b/i.test(r) && !/GS\s*\d/.test(r)) {
        s.razza_riga = r.replace(/^Razza\s*:\s*/i, '').trim();
        const segm = r.split(/\s+[|·]\s+/); const al = segm.slice(1).reverse().find(x => ALLINEAMENTO.test(x.trim()));
        if (al) s.allineamento = al.trim();
        if (!classi.length) { classi = [...r.matchAll(RE_CLASSE)]; if (classi.length) s.classi_testo = classi.map(m => m[0].trim()).join(' / '); }
        continue;
      }
      s.note_testata = unisci(s.note_testata, r); continue;
    }
    if (sez === 'difesa') {
      for (const p of leggiParti(r)) {
        let m;
        if ((m = p.match(/^CA\s+(\d+)\s*\(\s*(?:contatto|tocco)\s+(\d+)\s*,\s*(?:colt[oa]\s+(?:alla\s+sprovvista|in\s+fallo)|sprovvista)\s+(\d+)\s*\)\s*(.*)$/is))) {
          s.ca = +m[1]; s.ca_contatto = +m[2]; s.ca_sprovvista = +m[3]; ultimaDif = 'ca';
          if (m[4].trim()) { const sc = m[4].match(/\[[^\]]*\]/); if (sc) s.ca_scomp = m[4].trim(); else codaCA = m[4].trim(); }
          continue;
        }
        if ((m = p.match(/^CA\s*=\s*(10\s*\+[^]*)$/))) { s.ca_scomp = `[${m[1].trim()}]`; ultimaDif = 'ca'; continue; }
        if (/^\[/.test(p)) { if (ultimaDif === 'ca' && !s.ca_scomp && /^\[\s*10\b/.test(p)) { s.ca_scomp = p + (codaCA ? ' ' + codaCA : ''); codaCA = ''; } else if (ultimaDif === 'pf') s.pf_nota = unisci(s.pf_nota, p); else if (/^\[\s*10\b/.test(p) && !s.ca_scomp) s.ca_scomp = p; else s.difese = unisci(s.difese, p); continue; }
        if (ultimaDif === 'ca' && s.ca_scomp && /^\(/.test(p)) { s.ca_scomp += '\n' + p; continue; }
        if ((m = p.match(/^PF\s+(\d+)\s*(?:\(((?:[^()]|\([^()]*\))*)\))?\s*([^]*)$/))) {
          s.pf = +m[1]; if (m[2]) s.pf_dadi = m[2].trim(); ultimaDif = 'pf';
          const ff = m[3].match(/Punti Fatica\s+(\d+)\s*\/\s*Punti Ferita\s+(\d+)/i);
          if (ff) { s.fatica = +ff[1]; s.ferita = +ff[2]; } else if (/solo Punti Ferita/i.test(m[3])) { s.fatica = 0; s.ferita = s.pf; s.solo_ferita = true; }
          const nota = m[3].replace(/[—–-]?\s*Punti Fatica\s+\d+\s*\/\s*Punti Ferita\s+\d+/i, '').replace(/^\s*[—–-]\s*/, '').trim();
          if (nota) s.pf_nota = unisci(s.pf_nota, nota);
          continue;
        }
        if (/^TS\b/.test(p)) {
          for (const [k, re] of [['tempra', /Tempra\s*([+−–-]\s*\d+)/i], ['riflessi', /Riflessi\s*([+−–-]\s*\d+)/i], ['volonta', /Volont[àa]\s*([+−–-]\s*\d+)/i]]) { const x = p.match(re); if (x) s[k] = numero(x[1]); }
          const coda = p.replace(/^[^]*?Volont[àa]\s*[+−–-]\s*\d+/i, '').trim(); if (coda) s.ts_note = coda; ultimaDif = 'ts'; continue;
        }
        if (ultimaDif === 'ts' && /^\(/.test(p)) { s.ts_note = unisci(s.ts_note, p); continue; }
        s.difese = unisci(s.difese, p); ultimaDif = 'dif';
      }
      continue;
    }
    if (sez === 'offesa') {
      const parti = leggiParti(r);
      if (parti.some(p => /^(Velocit|BaB|BMC|CMB|DMC|CMD|Spazio)/i.test(p))) {
        const vv = [];
        for (const p of parti) {
          let m;
          if ((m = p.match(/^BaB\s*(.+)$/i))) s.bab = m[1].trim();
          else if ((m = p.match(/^(?:BMC|CMB)\s*(.+)$/))) s.bmc = m[1].trim();
          else if ((m = p.match(/^(?:DMC|CMD)\s*(.+)$/))) s.dmc = m[1].trim();
          else vv.push(p.replace(/^Velocit[àa]\s*/i, ''));
        }
        if (vv.length) s.velocita = unisci(s.velocita, vv.join(' | ')).replace(/\n/g, ' | ');
        continue;
      }
      let m;
      if ((m = r.match(/^Mischia\s*:?\s*([^]*)$/))) { s.mischia = unisci(s.mischia, m[1].trim()); continue; }
      if ((m = r.match(/^Distanza\s*:?\s*([^]*)$/))) { s.distanza = unisci(s.distanza, m[1].trim()); continue; }
      if (/^(Incantesimi|Capacità magiche|CAPACITÀ MAGICHE)/i.test(r)) { s.incantesimi = unisci(s.incantesimi, r.replace(/^Incantesimi\s*:?\s*/i, '')); continue; }
      if (/^[^:]{1,60}?\s[+−–-]\d+(\/[+−–-]\d+)*\s*(contatto\s*)?\(/.test(r) || /^Con Attacco poderoso/i.test(r)) {
        if (/gittata|incremento|distanza/i.test(r) && !/^Con Attacco/i.test(r)) s.distanza = unisci(s.distanza, r); else s.mischia = unisci(s.mischia, r); continue; }
      s.speciali = unisci(s.speciali, r); continue;
    }
    if (sez === 'speciali') { if (/^(Incantesimi|Capacità magiche|CAPACITÀ MAGICHE)/i.test(r)) s.incantesimi = unisci(s.incantesimi, r.replace(/^Incantesimi\s*:?\s*/i, '')); else s.speciali = unisci(s.speciali, r); continue; }
    if (sez === 'statistiche') { buf.statistiche.push(r); continue; }
    if (sez === 'sintonia') { s.sintonia = unisci(s.sintonia, r); continue; }
    if (sez === 'tattiche') { buf.tattiche.push(r); continue; }
    if (sez === 'extra') { const e = extra[extra.length - 1]; e.testo = unisci(e.testo, r); continue; }
    if (sez === 'ignora') { if (!/^[\d.]+$/.test(r)) nonRic.push(r); continue; }
  }
  if (codaCA) s.ca_scomp = s.ca_scomp ? s.ca_scomp + ' ' + codaCA : codaCA;
  // statistiche: caratteristiche e voci con la loro chiave
  const st = buf.statistiche.join('\n');
  const C_ = '\\s*(\\d+|—|-)\\s*[★❓*]?\\s*,?\\s*', mc = st.match(new RegExp(`\\bFor${C_}Des${C_}Cos${C_}Int${C_}Sag${C_}Car\\s*(\\d+|—|-)`, 'i'));
  let restoSt = st;
  if (mc) { CAR.forEach((k, i) => { s.car[k] = /\d/.test(mc[i + 1]) ? +mc[i + 1] : null; }); restoSt = st.replace(mc[0], '').replace(/^[ ,]*\(/, '('); }
  else s.car = { For: null, Des: null, Cos: null, Int: null, Sag: null, Car: null };
  const CHIAVI_ST = [['talenti', /Talenti/], ['abilita', /Abilit[àa]/], ['lingue', /Lingue|Linguaggi/], ['tratti', /Tratti razziali/], ['sintonia', /Sintonia/], ['equip', /Equipaggiamento|Equip\./], ['tesoro', /Tesoro/]];
  const re = /(^|\n|\s\|\s)(Talenti|Abilit[àa]|Lingue|Linguaggi|Tratti razziali|Sintonia|Equipaggiamento|Equip\.|Tesoro|Gesta|Grinta|Qualità speciali|PN|Doti(?: e optional)?|Optional|Privilegi|Morale)\s*:/g;
  const pos = []; let m;
  while ((m = re.exec(restoSt))) pos.push({ i: m.index, fine: m.index + m[0].length, k: m[2] });
  const prima = (pos.length ? restoSt.slice(0, pos[0].i) : restoSt).trim();
  if (prima) s.statistiche_altro = unisci(s.statistiche_altro, prima);
  pos.forEach((p, j) => {
    const v = restoSt.slice(p.fine, j + 1 < pos.length ? pos[j + 1].i : undefined).trim().replace(/\s*\|\s*$/, '');
    const k = (CHIAVI_ST.find(([, rx]) => rx.test(p.k)) || [null])[0];
    if (k === 'tesoro') s.tesoro = { livello: '', quantita: '', dove: '', note: v };
    else if (k) s[k] = unisci(s[k], v);
    else s.statistiche_altro = unisci(s.statistiche_altro, `${p.k}: ${v}`);
  });
  // tattiche: le chiavi si cercano ovunque nel testo (anche a metà riga)
  const tt = buf.tattiche.join('\n').replace(/\n(?=\S)/g, ' ').replace(/\n/g, ' ').replace(/\s{2,}/g, ' ').trim();
  const reT = /(^|[\s.;!?»)])(Prima(?: del combattimento)?|Round 1|Round 2\s*[–-]\s*3|Finita la Fatica(?:\s*\([^)]*\))?|Fuga o resa|Tratto razziale(?: usato)?)\s*:/g;
  const pt = []; while ((m = reT.exec(tt))) pt.push({ i: m.index + m[1].length, fine: m.index + m[0].length, k: m[2] });
  const gen = (pt.length ? tt.slice(0, pt[0].i) : tt).trim(); if (gen) s.tattiche.generale = gen;
  pt.forEach((p, j) => {
    const v = tt.slice(p.fine, j + 1 < pt.length ? pt[j + 1].i : undefined).trim();
    const k = /^prima/i.test(p.k) ? 'prima' : /^round 1/i.test(p.k) ? 'r1' : /^round 2/i.test(p.k) ? 'r23' : /^finita/i.test(p.k) ? 'fatica' : /^fuga/i.test(p.k) ? 'fuga' : 'tratto';
    const par = p.k.match(/\(([^)]*)\)\s*$/);
    s.tattiche[k] = [s.tattiche[k], (par ? `(${par[1]}) ` : '') + v].filter(Boolean).join(' ');
  });
  s.extra = extra;
  s.altro = nonRic.join('\n');
  if (classi.length) { s.livello = livelloDaClassi(classi); s.tipo_scheda = 'png'; } else s.tipo_scheda = 'mostro_pf1';
  s.guida = guidaVuota(s.tipo_scheda); s.guida.attiva = false;
  if (classi.length) s.guida.classi = classi.map(m => ({ classe: CLASSI.find(c => c.toLowerCase() === m[1].replace(/\s+/g, ' ').toLowerCase()) || m[1], livello: +m[3], archetipo: (m[2] || '').replace(/\s*❓\s*/, '').trim(), dv: 8 }));
  if (s.tipo_scheda === 'mostro_pf1') { s.guida.pf_bestiario = s.pf; s.guida.gs_bestiario = s.gs; }
  const avvisi = [];
  if (s.pf !== null && s.fatica === null) { s.fatica = Math.floor(s.pf / 2); s.ferita = s.pf - s.fatica; avvisi.push('PF senza Fatica/Ferita: divisi dall\'app a metà (dispari ai Ferita)'); }
  if (s.iniziativa === null) avvisi.push('Iniziativa non trovata');
  if (s.ca === null) avvisi.push('CA non trovata');
  return { scheda: s, avvisi };
}
// divide il testo incollato nei blocchi «NOME — … · GS N» e li legge uno per uno
function leggiStatBlock(testo) {
  const righe = String(testo || '').replace(/\r\n?/g, '\n').replace(/ /g, ' ').split('\n');
  const inizi = righe.map((r, i) => eTestata(r) ? i : -1).filter(i => i >= 0);
  const blocchi = inizi.map((i, j) => { const b = leggiBlocco(righe.slice(i, j + 1 < inizi.length ? inizi[j + 1] : undefined)); b.riga = i + 1; return b; });
  // AG2-D: Descrizione estesa dal testo fuori dal riquadro
  const fineDi = (i, fine) => { for (let k = i + 1; k < fine; k++) { const t = righe[k].trim(); if (/^[─━]{2,}/.test(t)) continue; if (FINE_BLOCCO.test(t) || TITOLO_DESC.test(t)) return k; } return fine; };
  const pulisci = L => { const out = []; let titolato = false;
    for (const r of L) { const t = r.trim(); if (!t) continue; const m = t.match(TITOLO_DESC);
      if (m) { titolato = true; out.length = 0; if (m[2]) out.push(m[2].trim()); continue; }
      if (/\(\s*[x×]\s*\d+[^)]*\)\s*:?\s*$/i.test(t) || /^Stat block\b/i.test(t)) continue; // «Lupi crudeli (×6, o ×3):»
      out.push(t); }
    return { testo: out.join('\n').trim(), titolato }; };
  blocchi.forEach((b, j) => {
    const da = j === 0 ? 0 : fineDi(inizi[j - 1], inizi[j]);
    const pre = pulisci(righe.slice(da, inizi[j]));
    if (pre.testo) b.scheda.descrizione_estesa = pre.testo;
  });
  if (blocchi.length) { // titolo dopo l'ultimo blocco senza descrizione: va a quel blocco
    const j = blocchi.length - 1, k = fineDi(inizi[j], righe.length), coda = pulisci(righe.slice(k));
    if (coda.titolato && coda.testo && !blocchi[j].scheda.descrizione_estesa) blocchi[j].scheda.descrizione_estesa = coda.testo;
  }
  return blocchi;
}

// ---------- scheda guidata: i calcoli della struttura (M4)
function calcolaGuida(s, RAZZE) {
  const g = s.guida || guidaVuota(s.tipo_scheda), av = [], campi = {}, det = {};
  const C = Object.fromEntries(CAR.map(k => [k, modCar(s.car && s.car[k])]));
  if (s.tipo_scheda === 'mostro_pf1') { // M4: PF del bestiario divisi (dispari ai Ferita), GS/XP del bestiario
    const pf = numero(g.pf_bestiario);
    if (pf !== null) { campi.pf = pf; campi.fatica = Math.floor(pf / 2); campi.ferita = pf - campi.fatica; det.pf = `PF del bestiario ${pf}: Fatica ${campi.fatica} / Ferita ${campi.ferita}`; }
    if (String(g.gs_bestiario || '').trim()) { campi.gs = String(g.gs_bestiario).trim(); const x = XP_GS[campi.gs]; campi.xp = s.alleato ? null : x === undefined ? null : x; if (x === undefined) av.push(`GS ${campi.gs}: non è nella tabella degli XP`); }
    return { campi, det, avvisi: av };
  }
  const classi = (g.classi || []).filter(c => c.classe || c.livello);
  const L = classi.reduce((a, c) => a + (+c.livello || 0), 0);
  if (!L) { av.push('livello mancante'); return { campi, det, avvisi: av }; }
  const tg = TAGLIE_PNG[g.taglia] || TAGLIE_PNG.media;
  const eTS = [8, 12, 16, 20].filter(x => L >= x).length, eCA = Math.max(0, L - 9);
  const bab = +g.bab || 0, arm = g.armatura || {}, scu = g.scudo || {};
  const desMax = arm.des_max === null || arm.des_max === undefined || arm.des_max === '' ? null : +arm.des_max;
  const desCA = desMax === null ? C.Des : Math.min(C.Des, desMax);
  if (desMax !== null && C.Des > desMax) av.push(`Des alla CA limitata dall'armatura: ${segnoN(C.Des)} → ${segnoN(desCA)}`);
  const va = (+arm.base || 0) + (+arm.sintonia || 0), vs = (+scu.base || 0) + (+scu.sintonia || 0);
  const nat = +g.naturale || 0, dev = +g.deviazione || 0, sch = +g.schivare || 0, alt = +g.altri_ca || 0;
  campi.ca = 10 + va + vs + desCA + tg.ca + nat + dev + sch + eCA + alt;
  campi.ca_contatto = 10 + desCA + tg.ca + dev + sch + eCA;
  campi.ca_sprovvista = 10 + va + vs + tg.ca + nat + dev + eCA;
  const parti = ['10'];
  const conNome = (v, nome, base, sint) => `${nome} ${v}` + (base !== undefined && (sint || base !== v) ? ` (${base}${sint ? ' + sintonia ' + sint : ''})` : '');
  if (va) parti.push(conNome(va, 'armatura', (arm.nome ? arm.nome + ' ' : '') + (+arm.base || 0), +arm.sintonia || 0).replace(/\((\D[^\d]*?)(\d+)/, '($1$2'));
  if (vs) parti.push(conNome(vs, 'scudo', (scu.nome ? scu.nome + ' ' : '') + (+scu.base || 0), +scu.sintonia || 0));
  parti.push(`Des ${desCA}`);
  for (const [n, v] of [['taglia', tg.ca], ['naturale', nat], ['deviazione', dev], ['schivare', sch]]) if (v) parti.push(`${n} ${v}`);
  if (eCA) parti.push(`bonus eroico ${eCA}`);
  if (alt) parti.push(`altri ${alt}`);
  campi.ca_scomp = '[' + parti.join(' + ').replace(/\+ -(\d)/g, '− $1') + ']';
  // PF: primo DV pieno, poi le medie col ritiro; + Cos × livello (+ Robustezza), per difetto
  let tot = 0; const dadi = [];
  classi.forEach((c, i) => { const n = +c.livello || 0, dv = +c.dv || 8; tot += i === 0 ? dv + (n - 1) * MEDIE_DV[dv] : n * MEDIE_DV[dv]; dadi.push(`${n}d${dv}`); });
  const robust = g.robustezza ? L : 0, bonus = C.Cos * L + robust + (+g.pf_extra || 0);
  campi.pf = Math.floor(tot + bonus); campi.fatica = Math.floor(campi.pf / 2); campi.ferita = campi.pf - campi.fatica;
  campi.pf_dadi = dadi.join(' + ') + (bonus ? (bonus > 0 ? '+' : '−') + Math.abs(bonus) : '');
  det.pf = `${classi.map((c, i) => `${i === 0 ? `${+c.dv || 8} + ${(+c.livello || 0) - 1} × ${String(MEDIE_DV[+c.dv || 8]).replace('.', ',')}` : `${c.livello} × ${String(MEDIE_DV[+c.dv || 8]).replace('.', ',')}`}`).join(' + ')} ${segnoN(C.Cos)} Cos × ${L}` + (robust ? ` + Robustezza ${robust}` : '') + (+g.pf_extra ? ` ${segnoN(+g.pf_extra)} altri` : '') + ` = ${campi.pf}, per difetto`;
  // TS
  const tsb = g.ts_base || {}, tsx = g.ts_extra || {};
  for (const [k, c] of [['tempra', 'Cos'], ['riflessi', 'Des'], ['volonta', 'Sag']]) campi[k] = (+tsb[k] || 0) + C[c] + eTS + (+tsx[k] || 0);
  det.ts = `base + mod + bonus eroico ${segnoN(eTS)}` + (Object.values(tsx).some(x => +x) ? ' + altri' : '');
  campi.ts_note = [eTS ? `(bonus eroico ${segnoN(eTS)} compreso)` : '', String(g.ts_condizionali || '').trim()].filter(Boolean).join(' ');
  // iniziativa, manovre, attacchi
  const talenti = (g.talenti || []).filter(t => t.nome && t.nome.trim());
  const migliorata = talenti.some(t => /^iniziativa migliorata$/i.test(t.nome.trim()));
  campi.iniziativa = C.Des + (migliorata ? 4 : 0) + (+g.iniziativa_extra || 0);
  const iter = [bab]; for (const x of [6, 11, 16]) if (bab >= x) iter.push(bab - (iter.length) * 5);
  campi.bab = iter.map(segnoN).join('/');
  campi.bmc = segnoN(bab + C.For + tg.bmc);
  campi.dmc = String(10 + bab + C.For + C.Des + tg.dmc + eCA);
  const mis = [], dis = [], tetto = tettoSintonia(L);
  for (const a of (g.armi || []).filter(a => a.nome)) {
    const dist = !!a.distanza, sint = +a.sintonia || 0;
    const tc = bab + (dist ? C.Des : C.For) + tg.tc + sint + (+a.tc_extra || 0);
    const fd = dist && !a.for_ai_danni ? 0 : a.due_mani && C.For > 0 ? Math.floor(C.For * 3 / 2) : C.For;
    const dan = fd + sint + (+a.danni_extra || 0);
    const it = iter.map((b, i) => segnoN(tc - 5 * i)).join('/');
    const riga = `${a.nome}${sint ? ` +${sint} (sintonia)` : ''} ${it} (${a.danni || '1d6'}${dan ? segnoN(dan).replace('−', '-') : ''}${a.critico ? ', ' + a.critico : ''}${a.incremento ? ', incremento ' + a.incremento : ''})`;
    (dist ? dis : mis).push(riga);
    if (g.attacco_poderoso && (!dist || a.for_ai_danni)) {
      const passi = 1 + Math.floor(bab / 4), piu = Math.floor(2 * passi * (a.due_mani ? 1.5 : 1));
      (dist ? dis : mis).push(`  con Attacco poderoso: ${iter.map((b, i) => segnoN(tc - passi - 5 * i)).join('/')} (${a.danni || '1d6'}${segnoN(dan + piu).replace('−', '-')})`);
    }
    if (sint > tetto) av.push(`Sintonia di ${a.nome} +${sint} oltre il tetto +${tetto} al ${L}°`);
  }
  if (mis.length) campi.mischia = mis.join('\n');
  if (dis.length) campi.distanza = dis.join('\n');
  if ((+arm.sintonia || 0) > tetto) av.push(`Sintonia dell'armatura +${arm.sintonia} oltre il tetto +${tetto} al ${L}°`);
  if ((+scu.sintonia || 0) > tetto) av.push(`Sintonia dello scudo +${scu.sintonia} oltre il tetto +${tetto} al ${L}°`);
  det.sintonia = `tetto di Sintonia al ${L}°: +${tetto} su un oggetto`;
  // abilità
  const ab = (g.abilita || []).filter(a => a.nome && a.nome.trim()).map(a => {
    const base = Object.keys(ABIL_CAR).find(k => a.nome.trim().toLowerCase().startsWith(k.toLowerCase()));
    const c = a.car || (base ? ABIL_CAR[base] : null);
    const v = (+a.gradi || 0) + (c ? C[c] : 0) + (a.di_classe && +a.gradi >= 1 ? 3 : 0) + (+a.razziale || 0) + (+a.vari || 0) + (base === 'Furtività' ? tg.furt : 0);
    return { nome: a.nome.trim(), v, bg: !!a.background };
  });
  if (ab.length) campi.abilita = ab.map(a => `${a.nome} ${segnoN(a.v)}` + (a.bg ? ' (bg)' : '')).join(', ');
  const perc = ab.find(a => /^percezione$/i.test(a.nome)); campi.percezione = perc ? perc.v : C.Sag;
  if (talenti.length) {
    campi.talenti = talenti.map(t => t.nome.trim() + (t.tipo === 'C' ? ' (C)' : t.tipo === 'R' ? ' (R)' : '')).join(', ');
    const n = k => talenti.filter(t => (t.tipo || 'liv') === k).length;
    det.talenti = `${n('liv')} di livello + ${n('C')} (C) + ${n('R')} (R)`;
  }
  // BAB: controllo con le progressioni (classe singola)
  if (classi.length === 1) { const p = { veloce: L, media: Math.floor(3 * L / 4), lenta: Math.floor(L / 2) };
    det.bab = `controllo: veloce ${p.veloce} · media ${p.media} · lenta ${p.lenta}`; if (!Object.values(p).includes(bab)) av.push(`BAB +${bab} non corrisponde a nessuna progressione al ${L}° (${p.veloce}/${p.media}/${p.lenta}): controllare la tabella della classe`); }
  // testata, razza, GS e XP
  campi.livello = L;
  campi.classi_testo = classi.map(c => `${c.classe || 'Classe'}${c.archetipo ? ` (${c.archetipo})` : ''} ${c.livello}`).join(' / ');
  campi.gs = gsDaLivello(L, s.capacita_trama); campi.xp = s.alleato ? null : XP_GS[campi.gs];
  campi.car_testo = CAR.map(k => `${k} ${s.car[k] === null || s.car[k] === undefined ? '—' : s.car[k]}`).join(', ');
  const rz = g.razza && RAZZE ? RAZZE.razze.find(r => r.nome === g.razza) : null;
  if (rz) {
    const tipo = rz.tipo_scheda.replace(/ (Piccolo|Medio|Grande)\b/, ' ' + { piccola: 'Piccolo', media: 'Medio', grande_speciale: 'Grande' }[g.taglia || rz.taglia]);
    const chiaro = (rz.tipo_scheda.match(/\(([^)]*)\)/) || ['', ''])[1].split(', ').some(x => x.slice(0, 3) === rz.nome.toLowerCase().slice(0, 3));
    campi.razza_riga = tipo + (chiaro ? '' : ` — ${rz.nome}`) + (g.tratto_bonus ? ` · tratto bonus: ${g.tratto_bonus}` : '') + (s.allineamento ? ` · ${s.allineamento}` : '');
    if (g.taglia !== rz.taglia) av.push(`taglia ${TAGLIE_PNG[g.taglia].nome} diversa da quella della razza (${TAGLIE_PNG[rz.taglia].nome})`);
  }
  det.gs = s.capacita_trama ? 'GS = livello (capacità dall\'app o oggetto di trama)' : 'GS = livello − 1 (solo Sintonia)';
  return { campi, det, avvisi: av };
}
// scrive i valori calcolati nei campi in linea (solo con la guida attiva)
function applicaGuida(s, RAZZE) {
  const x = clona(s); if (!x.guida || !x.guida.attiva) return x;
  const r = calcolaGuida(x, RAZZE);
  for (const [k, v] of Object.entries(r.campi)) if (k !== 'car_testo') x[k] = v;
  if (x.tipo_scheda === 'png') x.solo_ferita = false;
  const rz = x.guida.razza && RAZZE ? RAZZE.razze.find(z => z.nome === x.guida.razza) : null;
  if (rz) { if (!x.sensi && rz.sensi.length) x.sensi = rz.sensi.join(', '); if (!x.velocita) x.velocita = rz.movimento; }
  return x;
}

// ---------- segnalazioni (M6, §9 della struttura) e controllo dei conti
function testoScheda(s) {
  return [...CAMPI_TESTO.map(k => s[k]), ...Object.values(s.tattiche || {}), ...(s.extra || []).map(e => e.titolo + ' ' + e.testo), s.tesoro ? s.tesoro.note : '',
    ...((s.guida && s.guida.talenti) || []).map(t => t.nome), ...((s.guida && s.guida.abilita) || []).map(a => a.nome)].filter(Boolean).join('\n');
}
function sommaScomposizione(t) {
  const s = String(t).replace(/^\[|\]$/g, '').replace(/\([^()]*\)/g, '').replace(/\n.*$/s, '');
  if (!/^\s*10\b/.test(s)) return null;
  let tot = 0; const re = /([+−–-])\s*[^\d+−–-]*?(\d+)/g; let m; const x = '+' + s;
  while ((m = re.exec(x))) tot += (m[1] === '+' ? 1 : -1) * +m[2];
  return tot;
}
// la frase (fra due punti, punti e virgola, a capo o parentesi) in cui cade una parola trovata
// la voce (fra virgole, punti, «·», a capo o parentesi) in cui cade la parola, con la parentesi che la segue
function fraseAttorno(t, i, n) {
  let a = i; while (a > 0 && !/[,.;!?\n·(]/.test(t[a - 1])) a--;
  let b = i + n; while (b < t.length && !/[,.;!?\n·()]/.test(t[b])) b++;
  if (t[b] === '(') { const k = t.indexOf(')', b); b = k < 0 ? t.length : k + 1; }
  return t.slice(a, b);
}
function segnalazioni(s, DIV) {
  const out = [], add = (livello, testo) => { if (!out.some(x => x.testo === testo)) out.push({ livello, testo }); };
  const tutto = testoScheda(s);
  const talenti = [s.talenti, ...((s.guida && s.guida.talenti) || []).map(t => t.nome)].filter(Boolean).join('\n');
  const abilita = [s.abilita, ...((s.guida && s.guida.abilita) || []).map(a => a.nome)].filter(Boolean).join('\n');
  for (const d of (DIV && DIV.divieti) || []) {
    const testo = d.campi === 'talenti' ? talenti : d.campi === 'abilita' ? abilita : tutto;
    const r = new RegExp(d.re, d.flag.includes('g') ? d.flag : d.flag + 'g'); let m; const viste = new Set();
    const salvo = new RegExp([DIV.salvo_comune, d.salvo].filter(Boolean).join('|'), 'i');
    while ((m = r.exec(testo))) { let e = m.index + m[0].length; while (e < testo.length && /\p{L}/u.test(testo[e])) e++; const v = testo.slice(m.index, e); if (viste.has(v.toLowerCase())) continue;
      const fr = fraseAttorno(testo, m.index, v.length); if (salvo.source !== '(?:)' && salvo.test(fr)) continue; viste.add(v.toLowerCase());
      add(d.verifica ? 'verifica' : 'errore', `${d.gruppo}: «${v}»` + (d.sostituto ? ` → ${d.sostituto}` : '') + (d.verifica ? ' (niente teletrasporto a lunga distanza)' : '')); }
  }
  const L = s.tipo_scheda === 'png' ? +s.livello || 0 : 0;
  // conti
  if (s.ca !== null && s.ca_scomp) { const t = sommaScomposizione(s.ca_scomp); if (t !== null && t !== s.ca) add('errore', `CA ${s.ca}, ma la scomposizione fa ${t}`); }
  if (s.pf !== null && s.fatica !== null && s.ferita !== null) {
    if (s.fatica + s.ferita !== s.pf) add('errore', `Fatica ${s.fatica} + Ferita ${s.ferita} = ${s.fatica + s.ferita}, non ${s.pf}`);
    else if (!s.solo_ferita && ![0, 1].includes(s.ferita - s.fatica)) add('errore', `divisione dei PF ${s.fatica}/${s.ferita}: metà e metà, il dispari ai Ferita (${Math.floor(s.pf / 2)}/${Math.ceil(s.pf / 2)})`);
  }
  if (s.gs !== '' && s.gs !== null && !s.alleato && s.xp) { const x = XP_GS[String(s.gs)]; if (x !== undefined && x !== s.xp) add('errore', `XP ${migliaia(s.xp)}: per GS ${s.gs} sono ${migliaia(x)}`); }
  const modello = /★|\bmodell[oi]\b|Risvegliat|\btrupp[ae]\b|\bLich\b/i.test(tutto);
  if (L && s.gs !== '') { const ok = [gsDaLivello(L, false), gsDaLivello(L, true)]; if (!ok.includes(String(s.gs)))
    add(modello ? 'verifica' : 'errore', `GS ${s.gs} con livello ${L}: atteso ${ok[0]} (solo Sintonia) o ${ok[1]} (capacità o oggetto di trama)` + (modello ? ' — c\'è un modello ★' : '')); }
  if (L >= 10 && s.ca_scomp && !/eroic/i.test(s.ca_scomp)) add('verifica', `CA: bonus eroico +${L - 9} al ${L}° non indicato nella scomposizione`);
  // Sintonia oltre il tetto
  if (L) { const tetto = tettoSintonia(L), re = /\+(\d)\s*\(sintonia\)|sintonia\s*\+?\s*(\d)\b/gi; let m; const valori = [];
    while ((m = re.exec(tutto))) valori.push(+(m[1] || m[2]));
    for (const x of String(s.sintonia || '').matchAll(/\+(\d)\b/g)) valori.push(+x[1]); // il campo «Sintonia: spada +2 · armatura +1»
    const v = Math.max(0, ...valori); if (v > tetto) add('errore', `Sintonia +${v} oltre il tetto +${tetto} al ${L}°`); }
  // volo dei PNG (1 m fino al 17° salvo motivo dichiarato)
  if (s.tipo_scheda === 'png' && L < 17) { const v = s.velocita || '', m = v.match(/vol(?:o|are)\s*(\d+(?:[.,]\d+)?)\s*m/i);
    if ((m && parseFloat(m[1].replace(',', '.')) > 1 || /\bvol(o|are)\b/i.test(v) && !m) && !/eccezione|motivo/i.test(v)) add('errore', 'volo oltre 1 m per un PNG senza motivo dichiarato (fino al 17° si vola a 1 m da terra)'); }
  // tattiche (obbligatorie)
  const T = s.tattiche || {}, tt = Object.values(T).join(' ');
  if (!tt.trim()) add('errore', 'mancano le tattiche (obbligatorie)');
  else {
    if (!T.fuga && !/fug|resa|arrend|ritir|scappa/i.test(tt)) add('verifica', 'tattiche senza fuga o resa');
    if (s.tipo_scheda === 'png' && !T.tratto && !/tratto razziale/i.test(tt)) add('verifica', 'tattiche senza tratto razziale');
  }
  if (s.guida && s.guida.attiva) for (const a of calcolaGuida(s, null).avvisi) add(/Sintonia/.test(a) ? 'errore' : 'verifica', a);
  return out;
}

// ---------- «Copia come testo»: lo stat block nell'ordine del §10
function testoStatBlock(s, opz = {}) {
  const L = [], seg = (n, piu) => n === null || n === undefined || n === '' ? '' : (typeof n === 'number' ? segnoN(n) : n);
  const xv = XP_GS[String(s.gs).trim()] || s.xp; // anche per gli alleati, come nei documenti: «XP 2.400 (alleato: non si assegna)»
  const xp = (opz.xp !== false && xv ? ` · XP ${migliaia(xv)}` : '') + (s.alleato ? ' (alleato: non si assegna)' : '');
  const desc = s.note_testata && !/\n/.test(s.note_testata) ? s.note_testata : '';
  L.push(`${s.nome.toUpperCase()}${s.classi_testo ? ' — ' + s.classi_testo : s.epiteto ? ' — ' + s.epiteto : ''}${s.classi_testo && s.epiteto ? ' · ' + s.epiteto : ''}${desc ? ' · ' + desc : ''}` +
    `${s.gs !== '' ? ' · GS ' + s.gs : ''}${xp}${s.fonte ? ' — ' + s.fonte : ''}`);
  if (s.note_testata && /\n/.test(s.note_testata)) L.push(...s.note_testata.split('\n'));
  if (s.razza_riga) L.push((s.tipo_scheda === 'png' && !/^Razza/i.test(s.razza_riga) ? 'Razza: ' : '') + s.razza_riga);
  L.push([s.iniziativa !== null ? `Iniziativa ${segnoN(s.iniziativa)}${s.ini_nota ? ' ' + s.ini_nota : ''}` : '', s.sensi ? `Sensi: ${s.sensi}` : '', s.percezione !== null ? `Percezione ${segnoN(s.percezione)}${s.perc_nota ? ' ' + s.perc_nota : ''}` : ''].filter(Boolean).join(' | '));
  if (s.aura) L.push('Aura: ' + s.aura);
  if (opz.descrizione !== false && (s.aspetto || s.carattere)) { L.push('── DESCRIZIONE ──'); if (s.aspetto) L.push('Aspetto: ' + s.aspetto.replace(/\n/g, ' ')); if (s.carattere) L.push('Carattere: ' + s.carattere.replace(/\n/g, ' ')); }
  const extra = dopo => (s.extra || []).filter(e => e.dopo === dopo).forEach(e => { L.push(`── ${e.titolo} ──`); if (e.testo) L.push(e.testo); });
  extra('testa');
  L.push('── DIFESA ──');
  if (s.ca !== null) L.push(`CA ${s.ca} (contatto ${s.ca_contatto}, colto alla sprovvista ${s.ca_sprovvista})`);
  if (s.ca_scomp) L.push(s.ca_scomp);
  if (s.pf !== null) L.push(`PF ${s.pf}${s.pf_dadi ? ` (${s.pf_dadi})` : ''} — ${s.solo_ferita ? 'solo Punti Ferita' : `Punti Fatica ${s.fatica} / Punti Ferita ${s.ferita}`}`);
  if (s.pf_nota) L.push(s.pf_nota);
  if (s.tempra !== null || s.riflessi !== null || s.volonta !== null) L.push(`TS Tempra ${seg(s.tempra)}, Riflessi ${seg(s.riflessi)}, Volontà ${seg(s.volonta)}${s.ts_note ? ' ' + s.ts_note : ''}`);
  if (s.difese) L.push(s.difese);
  extra('difesa');
  L.push('── OFFESA ──');
  const vel = [s.velocita ? `Velocità ${s.velocita}` : '', s.bab ? `BaB ${s.bab}` : '', s.bmc ? `BMC ${s.bmc}` : '', s.dmc ? `DMC ${s.dmc}` : ''].filter(Boolean).join(' | ');
  if (vel) L.push(vel);
  const pref = (et, t) => t.split('\n').map((r, i) => i === 0 ? `${et}: ${r}` : (/^\s/.test(r) ? r : '  ' + r));
  if (s.mischia) L.push(...pref('Mischia', s.mischia));
  if (s.distanza) L.push(...pref('Distanza', s.distanza));
  if (s.speciali) L.push(s.speciali);
  if (s.incantesimi) L.push(/^[A-ZÀ-Ú][^:]{0,40}(:|—)/.test(s.incantesimi) ? s.incantesimi : 'Incantesimi: ' + s.incantesimi);
  extra('offesa');
  L.push('── STATISTICHE ──');
  if (s.car && CAR.some(k => s.car[k] !== undefined)) L.push(CAR.map(k => `${k} ${s.car[k] === null ? '—' : s.car[k]}`).join(', '));
  if (s.talenti) L.push('Talenti: ' + s.talenti);
  if (s.abilita) L.push('Abilità: ' + s.abilita);
  const lt = [s.lingue ? 'Lingue: ' + s.lingue : '', s.tratti ? 'Tratti razziali: ' + s.tratti : ''].filter(Boolean).join(' | '); if (lt) L.push(lt);
  const se = [s.sintonia ? 'Sintonia: ' + s.sintonia : '', s.equip ? 'Equipaggiamento: ' + s.equip : ''].filter(Boolean).join(' | '); if (se) L.push(se);
  if (s.statistiche_altro) L.push(s.statistiche_altro);
  extra('statistiche');
  if (s.ambiente) { L.push('── ECOLOGIA ──'); L.push('Ambiente: ' + luoghiAmbiente(s).join('; ')); }
  const T = s.tattiche || {};
  if (Object.values(T).some(Boolean)) {
    L.push('── TATTICHE ──');
    if (T.generale) L.push(T.generale);
    for (const [k, et] of TATTICHE) if (T[k]) L.push(`${et}: ${T[k]}`);
  }
  extra('tattiche');
  if (s.tesoro) { const t = s.tesoro; L.push(['💰 TESORO — da generare', t.livello ? `Livello di riferimento: ${t.livello}` : '', t.quantita ? `Quantità: ${t.quantita}` : '', t.dove ? `Dove/chi lo porta: ${t.dove}` : '', t.note ? `Note: ${t.note}` : ''].filter(Boolean).join(' · ')); }
  if (s.altro) { L.push('── NOTE ──'); L.push(s.altro); }
  const blocco = L.filter(x => x !== '').join('\n');
  return opz.estesa && s.descrizione_estesa ? `Descrizione: ${s.descrizione_estesa}\n\n${blocco}` : blocco;
}

// ---------- elenchi di schede (bestiario condiviso e PNG della campagna)
function nuovaScheda(dati, rng, ora, pref) { const s = { ...schedaVuota(dati && dati.tipo_scheda), ...clona(dati || {}) }; s.id = (pref || 's') + (ora || 0).toString(36) + nuovoId(rng); s.creata = s.modificata = ora || 0; return s; }
function salvaScheda(lista, s, ora) {
  if (!String(s.nome || '').trim()) throw new Error('la scheda non ha un nome');
  const x = clona(s); x.modificata = ora || 0; const out = lista.filter(y => y.id !== x.id); const i = lista.findIndex(y => y.id === x.id);
  if (i < 0) out.push(x); else out.splice(i, 0, x); return out;
}
function cercaSchede(lista, f = {}) {
  const q = String(f.testo || '').trim().toLowerCase(), tipo = String(f.tipo || '').trim().toLowerCase(), et = String(f.etichetta || '').trim().toLowerCase();
  const tipoMenu = TIPI_MOSTRO.some(t => t.toLowerCase() === tipo), etEsatta = et && lista.some(s => tutteEtichette(s).some(e => e.toLowerCase() === et)); // dai menu: uguale; scritta a mano: contiene
  const res = lista.filter(s => (!q || [s.nome, s.epiteto, s.classi_testo].join(' ').toLowerCase().includes(q))
    && (!tipo || (tipoMenu ? tipoDi(s).toLowerCase() === tipo : [s.razza_riga, s.epiteto, s.classi_testo].join(' ').toLowerCase().includes(tipo)))
    && (!et || tutteEtichette(s).some(e => etEsatta ? e.toLowerCase() === et : e.toLowerCase().includes(et)))
    && (!f.preferiti || s.preferito)
    && (f.gs_min === undefined || f.gs_min === null || f.gs_min === '' || (gsNumero(s) !== null && gsNumero(s) >= +f.gs_min))
    && (f.gs_max === undefined || f.gs_max === null || f.gs_max === '' || (gsNumero(s) !== null && gsNumero(s) <= +f.gs_max)));
  return ordinaSchede(res, f.ordine);
}
function salvaPNG(camp, s, ora) { const c = clona(camp); c.png = salvaScheda(c.png || [], s, ora); return c; }
function eliminaPNG(camp, id) { const c = clona(camp); c.png = (c.png || []).filter(s => s.id !== id); return c; }
// mostri condivisi importati: si aggiungono quelli che mancano; con lo stesso id e contenuto diverso entrano come copia
function unisciMostri(lista, nuovi, rng, ora, soloMancanti, pref = 'm') {
  const out = clona(lista); let aggiunti = 0, copie = 0;
  for (const m of nuovi || []) {
    const es = out.find(x => x.id === m.id);
    if (!es) { out.push(clona(m)); aggiunti++; continue; }
    if (soloMancanti) continue;
    const a = { ...es, modificata: 0 }, b = { ...m, modificata: 0 };
    if (JSON.stringify(a) === JSON.stringify(b)) continue;
    out.push(nuovaScheda({ ...m, nome: m.nome + ' (importato)' }, rng, ora, pref)); copie++;
  }
  return { lista: out, aggiunti, copie };
}

// ---------- incontri (N)
function incontroVuoto() { return { id: '', titolo: '', atto: '', capitolo: '', luogo: '', stato: 'da giocare', giocato_R: null, descrizione: '', note: '', tesoro: '', ricompense: ricompenseVuote(), partecipanti: [], promemoria: [], contatori_tv: [] }; }
function salvaIncontro(camp, inc, rng) {
  if (!String(inc.titolo || '').trim()) throw new Error('l\'incontro non ha un titolo');
  const c = clona(camp), x = migraIncontro({ ...incontroVuoto(), ...clona(inc) });
  x.ricompense = { ...ricompenseVuote(), ...x.ricompense }; controllaRicompense(x.ricompense);
  for (const p of x.partecipanti) { if (!(Number.isInteger(p.n) && p.n >= 1)) throw new Error(`${p.nome || 'partecipante'}: quantità non valida`); if (!String(p.nome || '').trim()) throw new Error('partecipante senza nome'); }
  for (const p of x.promemoria) if (!(Number.isInteger(p.round) && p.round >= 1) || !String(p.testo || '').trim()) throw new Error('promemoria: round o testo non validi');
  x.promemoria.sort((a, b) => a.round - b.round);
  x.contatori_tv = x.contatori_tv.map(k => modelloCTV(controllaCTV(k))); // AH
  if (!x.id) x.id = prossimoId(c, 'i');
  const i = c.incontri.findIndex(y => y.id === x.id); if (i < 0) c.incontri.push(x); else c.incontri[i] = x;
  return c;
}
function duplicaIncontro(camp, id) {
  const c = clona(camp), o = c.incontri.find(x => x.id === id); if (!o) throw new Error('incontro non trovato');
  const x = { ...clona(o), id: prossimoId(c, 'i'), titolo: o.titolo + ' (copia)', stato: 'da giocare', giocato_R: null };
  c.incontri.splice(c.incontri.indexOf(o) + 1, 0, x); return { camp: c, id: x.id };
}
function eliminaIncontro(camp, id) { const c = clona(camp); c.incontri = c.incontri.filter(x => x.id !== id); return c; }
const ordineNat = (a, b) => String(a).localeCompare(String(b), 'it', { numeric: true, sensitivity: 'base' });
function cartelle(camp) {
  const atti = [];
  for (const inc of camp.incontri || []) {
    const an = inc.atto || '(senza atto)', cn = inc.capitolo || '';
    let a = atti.find(x => x.atto === an); if (!a) atti.push(a = { atto: an, capitoli: [] });
    let k = a.capitoli.find(x => x.capitolo === cn); if (!k) a.capitoli.push(k = { capitolo: cn, incontri: [] });
    k.incontri.push(inc);
  }
  atti.sort((a, b) => ordineNat(a.atto, b.atto)); for (const a of atti) a.capitoli.sort((x, y) => ordineNat(x.capitolo, y.capitolo));
  if (camp.ordine_incontri === 'alfabetico') for (const a of atti) for (const k of a.capitoli) k.incontri.sort((x, y) => ordineNat(x.titolo, y.titolo)); // AG3-D
  return atti;
}
// XP dell'incontro: somma degli XP dei partecipanti (gli alleati non contano)
function xpIncontro(inc, schedaDi) {
  let tot = 0; const righe = [], mancanti = [];
  for (const p of inc.partecipanti) {
    const s = p.rif ? schedaDi(p.rif) : null; if (!s) { mancanti.push(p.nome); continue; }
    const x = xpDi(s); if (x === null) { righe.push({ nome: p.nome, n: p.n, xp: 0, alleato: !!s.alleato }); continue; }
    tot += x * p.n; righe.push({ nome: p.nome, n: p.n, xp: x * p.n });
  }
  const extra = xpExtra(inc);
  return { totale: tot, righe, mancanti, extra, tutto: tot + extra };
}
// partecipante dell'incontro → riga dell'avvio del combattimento
function nemicoDaPartecipante(p, schedaDi) {
  const s = p.rif ? schedaDi(p.rif) : null;
  return { nome: p.nome || (s ? s.nome : ''), bonus: s && s.iniziativa !== null ? s.iniziativa : (+p.bonus || 0), n: p.n || 1, modo: p.modo || 'tipo', imp: !!p.imp,
    nascosto: !!p.nascosto, nomeTv: p.nomeTv || '', rif: p.rif || null };
}
function pfDaScheda(s) { if (!s || s.fatica === null || s.ferita === null) return null; return { fatica: s.fatica, ferita: s.ferita, fatica_max: s.fatica, ferita_max: s.ferita }; }

// ---------- PF dei nemici (J9), ferite gravi sulle righe, tattiche nella barra del turno (O)
function separaMembro(c, r, k, nome) {
  const cb = c.combattimento;
  r.n--; const nuova = { ...clona(r), id: prossimoId(c, 'r'), n: 1, nome: nome || `${r.nome} ${k + 1}`, prepara: null };
  nuova.malus = (nuova.malus || []).map(m => ({ ...m, id: prossimoId(c, 'm') }));
  if (r.pf) { nuova.pf = [r.pf[k]]; r.pf.splice(k, 1); }
  cb.righe[nuova.id] = nuova;
  const i = cb.ordine.indexOf(r.id); if (i >= 0) cb.ordine.splice(i + 1, 0, nuova.id); else cb.attesa.push(nuova.id);
  log(c, `${nuova.nome} si separa da ${r.nome}`); return nuova;
}
function dannoRiga(camp, rigaId, k, n) {
  if (!(Number.isInteger(n) && n > 0)) throw new Error('danno non valido');
  const c = clona(camp), cb = c.combattimento, r = cb && cb.righe[rigaId]; if (!r || !r.pf) throw new Error('questa riga non ha PF');
  const p = r.pf[k || 0]; if (!p) throw new Error('creatura non trovata');
  let resto = n; const f = Math.min(Math.max(p.fatica, 0), resto); p.fatica -= f; resto -= f; const prima = p.ferita; p.ferita -= resto;
  const nome = r.n > 1 ? `${r.nome} ${(k || 0) + 1}` : r.nome;
  let fg = null, id = r.id;
  if (resto > 0 && p.ferita < 0) { if (r.n > 1) id = separaMembro(c, r, k || 0).id; fg = { riga: Math.max(-15, p.ferita), id }; }
  log(c, `${nome}: ${n} danni` + (fg ? ` — Ferite ${prima} → ${p.ferita}, ferita grave riga ${fg.riga}` : ''));
  if (p.fatica <= 0 && f > 0) log(c, `${nome}: Fatica finita`);
  return { camp: c, feritaGrave: fg };
}
function curaRiga(camp, rigaId, k, n) {
  if (!(Number.isInteger(n) && n > 0)) throw new Error('cura non valida');
  const c = clona(camp), r = c.combattimento && c.combattimento.righe[rigaId]; if (!r || !r.pf) throw new Error('questa riga non ha PF');
  const p = r.pf[k || 0]; let x = n;
  const fe = Math.min(x, Math.max(0, p.ferita_max - p.ferita)); p.ferita += fe; x -= fe; p.fatica = Math.min(p.fatica_max, p.fatica + x);
  log(c, `${r.n > 1 ? r.nome + ' ' + ((k || 0) + 1) : r.nome}: curati ${n} PF`); return c;
}
// ferita grave sul nemico di una riga di gruppo: prima si separa una creatura
function separaPerFerita(camp, rigaId, k) {
  const c = clona(camp), r = c.combattimento.righe[rigaId]; if (!r) throw new Error('riga non trovata');
  if (!(r.n > 1)) return { camp: c, id: r.id };
  const nuova = separaMembro(c, r, k || 0, `${r.nome} ${(k || 0) + 1}`); return { camp: c, id: nuova.id };
}
function faticaFinita(r) { return !!(r.faticaFinita || (r.pf && r.pf.some(p => p.fatica <= 0))); }
// O2: le tattiche della scheda nella barra del turno, secondo il round
function tatticheTurno(c, schedaDi, rigaId) {
  const cb = c.combattimento; if (!cb) return null;
  const r = rigaId ? cb.righe[rigaId] : attuale(cb); if (!r || !r.rif) return null;
  const s = schedaDi(r.rif); if (!s) return { voci: [], fuga: '', mancante: true };
  const T = s.tattiche || {}, voci = [], rd = cb.round;
  if (rd === 1) { if (T.prima) voci.push(['prima', 'Prima del combattimento', T.prima]); if (T.r1) voci.push(['r1', 'Round 1', T.r1]); if (T.tratto) voci.push(['tratto', 'Tratto razziale', T.tratto]);
    if (!T.r1 && T.generale) voci.push(['generale', 'Tattiche', T.generale]); }
  if (rd === 2 || rd === 3) { if (T.r23) voci.push(['r23', 'Round 2–3', T.r23]); else if (T.generale && !T.r1) voci.push(['generale', 'Tattiche', T.generale]); }
  if (faticaFinita(r) && T.fatica) voci.push(['fatica', 'Finita la Fatica', T.fatica]);
  return { voci: voci.map(([k, titolo, testo]) => ({ k, titolo, testo })), fuga: T.fuga || '', nome: s.nome };
}
function promemoriaRound(c) { const cb = c.combattimento; return cb && cb.promemoria ? cb.promemoria.filter(p => p.round === cb.round).map(p => p.testo) : []; }

// ------------------------------------------------------------------ Build 3a: condizioni (AB1), Fallimenti critici (AB2), bonus (AB3), strumenti (AB4)
// AB1-3 Terrore crescente e Fatica: la condizione nuova su chi ha già paura o è già affaticato
const CRESCENTE = { Scosso: ['Scosso', 'Spaventato'], Spaventato: ['Scosso', 'Spaventato'], Affaticato: ['Affaticato'] };
function crescente(el, nome) {
  const prima = CRESCENTE[nome]; if (!prima) return null;
  const es = el.filter(x => x.tipo === 'condizione' && prima.includes(x.nome) && x.durata.tipo !== 'curata');
  if (nome === 'Affaticato') {
    if (el.some(x => x.tipo === 'condizione' && x.nome === 'Esausto')) return { risultato: 'Esausto', via: [], gia: true, motivo: 'già esausto' };
    return es.length ? { risultato: 'Esausto', via: es, motivo: 'Affaticato su chi è già affaticato' } : null;
  }
  if (!es.length) return null;
  const spav = es.some(x => x.nome === 'Spaventato') || nome === 'Spaventato';
  return { risultato: spav ? 'In Preda al Panico' : 'Spaventato', via: es, motivo: `Terrore crescente: ${es.map(x => x.nome).join(' + ')} + ${nome}` };
}
// anteprima per la finestra: che condizione diventa (null = resta quella scelta)
function anteprimaCondizione(c, chi, nome) { const x = crescente(elencoDi(c, chi), nome); return x ? { nome: x.risultato, motivo: x.motivo, gia: !!x.gia } : null; }
// AB1-2 livelli negativi: 5 per livello dal totale di Fatica e Ferita, metà e metà, il dispari ai Ferita
const divisioneLivelli = n => ({ fatica: Math.floor(5 * n / 2), ferita: Math.ceil(5 * n / 2) });
function livelliNegativiDi(el) { return el.filter(m => m.tipo === 'condizione' && m.nome === 'Livelli negativi').reduce((a, m) => a + (m.n || 0), 0); }
// AB1-3 Confuso: d% all'inizio del turno (tabella di golarion, uguale a condizioni.json)
const CONFUSO = [[25, 'Agisce normalmente'], [50, 'Non fa altro che balbettare in modo incoerente'], [75, "Si infligge 1d8 + modificatore di Forza con l'arma che tiene in mano"],
  [100, 'Attacca la creatura più vicina (a tale scopo, un Famiglio conta come parte del soggetto stesso)']];
function tiroConfuso(rng) { const t = d(100, rng); return { tiro: t, testo: CONFUSO.find(([a]) => t <= a)[1] }; }
// AB1-3 Riposo 8 ore: toglie Affaticato ed Esausto, tranne quelli dovuti a fame o sete (Vol. 1)
const daFameSete = m => /fame|sete/i.test(`${m.fonte || ''} ${m.etichetta || ''}`);

// ---- AB2 Fallimenti critici (Vol. 3, Cap. 3): tiro, sotto-tiri e componenti dalla riga
const DIREZIONI = ['nord', 'nord-est', 'est', 'sud-est', 'sud', 'sud-ovest', 'ovest', 'nord-ovest'];
function slotOggetto(FER, rng) {
  const nota = FER.fallimenti.note['2'], voci = [...nota.matchAll(/(\d+): ([a-zà]+)/g)].map(m => m[2]);
  const t = d(12, rng); return { tiro: t, slot: voci[t - 1], ordine: voci.slice(t - 1).concat(voci.slice(0, t - 1)) };
}
function fallimentoCritico(camp, chi, FER, tabId, rng, forzato) {
  const T = FER.fallimenti.tabelle.find(x => x.id === tabId); if (!T) throw new Error('tabella dei Fallimenti critici sconosciuta');
  const facceN = +T.dado.slice(1), tiro = forzato || d(facceN, rng);
  let riga = T.righe.find(r => tiro >= r.da && tiro <= r.a), passata = null;
  const prono = chi ? elencoDi(camp, chi).some(m => m.tipo === 'condizione' && m.nome === 'Prono') : false;
  const pm = riga.testo.match(/Se sei già prono conta questo risultato come (\d+)/);
  if (prono && pm) { passata = { da: tiro, a: +pm[1] }; riga = T.righe.find(r => +pm[1] >= r.da && +pm[1] <= r.a); }
  const testo = riga.testo, comps = [], note = [];
  const cond = (nome, n, chi2) => comps.push({ k: 'condizione', nome, durata: n ? { n, unita: 'round' } : { tipo: 'libera' }, su: chi2 });
  let m;
  if ((m = testo.match(/Sei infermo per (\d+) round/))) cond('Infermo', +m[1], 'se');
  if (/(a terra|finisci) prono/.test(testo)) cond('Prono', 0, 'se');
  if ((m = testo.match(/rendendoti (barcollante|nauseato) per (\d+) round/))) cond(m[1] === 'barcollante' ? 'Barcollante' : 'Nauseato', +m[2], 'se');
  if ((m = testo.match(/rende barcollante per (\d+) round chi viene colpito/))) cond('Barcollante', +m[1], 'colpito');
  if ((m = testo.match(/a (\d+d\d+\+\d+) caselle in una direzione casuale/))) {
    const r = tira(m[1], rng), dir = d(8, rng);
    comps.push({ k: 'caselle', n: r.totale, direzione: DIREZIONI[dir - 1], tiro: `${m[1]} = ${r.totale}, 1d8 = ${dir}` });
  }
  const danno = (cosa, su, volte, tiro2, ogg) => comps.push({ k: 'danneggia', cosa, su, volte: volte || 1, tiro: tiro2 || null, oggetto: ogg || null });
  if (/danneggiando 1-2: lo scudo, 3-4: l’armatura, 5-6 un oggetto²/.test(testo)) {
    const t = d(6, rng), cosa = t <= 2 ? 'scudo' : t <= 4 ? 'armatura' : 'oggetto';
    danno(cosa, 'se', 1, `1d6 = ${t}`, cosa === 'oggetto' ? slotOggetto(FER, rng) : null);
  }
  if (/danneggia un oggetto² di chi viene colpito/.test(testo)) danno('oggetto', 'colpito', 1, null, slotOggetto(FER, rng));
  if ((m = testo.match(/danneggia (due volte )?1-2: lo scudo o 3-4: l’armatura di chi viene colpito/))) {
    const volte = m[1] ? 2 : 1;
    for (let k = 0; k < volte; k++) { const t = d(4, rng); danno(t <= 2 ? 'scudo' : 'armatura', 'colpito', 1, `1d4 = ${t}`); }
  }
  if (/danneggia la tua arma|l’arma si danneggia/.test(testo)) danno('arma', 'se');
  if ((m = testo.match(/per (\d+d\d+\+\d+) giorni/))) { const r = tira(m[1], rng); comps.push({ k: 'giorni', n: r.totale, tiro: `${m[1]} = ${r.totale}` }); }
  const alleato = /alleat[oi]¹/.test(testo);
  if (/serie di attacchi termina/.test(testo)) note.push('L’eventuale serie di attacchi termina.');
  if (/contrattacco/.test(testo)) note.push('Il nemico attaccato può contrattaccare con +4 al tiro per colpire.');
  return { tabella: T.id, nome: T.nome, dado: T.dado, tiro, riga: { da: riga.da, a: riga.a }, testo, passata, comps, alleato, note,
    fineTurno: /Il tuo turno termina/.test(testo), nota_alleato: alleato ? FER.fallimenti.note['1'] : null };
}
function descriviFallimento(c, fc) {
  return fc.comps.map(k => {
    if (k.k === 'condizione') return `${k.nome}${k.durata.n ? ` ${k.durata.n} round` : ''}${k.su === 'colpito' ? ' a chi viene colpito' : ''}`;
    if (k.k === 'caselle') return `l'arma cade a ${k.n} caselle verso ${k.direzione} (${k.tiro})`;
    if (k.k === 'danneggia') return `+1 livello di danneggiamento${k.volte > 1 ? ' ×' + k.volte : ''}: ${k.cosa === 'oggetto' ? `oggetto (slot ${k.oggetto.slot}, 1d12 = ${k.oggetto.tiro}; se vuoto: ${k.oggetto.ordine.slice(1, 4).join(', ')}…)` : k.cosa}${k.su === 'colpito' ? ' di chi viene colpito' : ''}` + (k.tiro ? ` (${k.tiro})` : '');
    if (k.k === 'giorni') return `l'oggetto smette di funzionare per ${k.n} giorni (${k.tiro})`;
    return '';
  });
}
// applica: condizioni sulla creatura (o su chi viene colpito), righe nel log. colpito: chi | null (= ti colpisci da solo)
function applicaFallimento(camp, chi, fc, colpito, rng) {
  const c = clona(camp), nome = nomeDi(c, chi), su = k => k.su === 'colpito' ? (colpito || chi) : chi;
  log(c, `${nome}: Fallimento critico (${fc.nome}, ${fc.dado} = ${fc.tiro}${fc.passata ? `, già prono: conta come ${fc.passata.a}` : ''}) — ${fc.testo}`);
  if (fc.alleato) log(c, colpito && !(colpito.pg === chi.pg && colpito.riga === chi.riga) ? `${nome} colpisce ${nomeDi(c, colpito)}` : `${nome}: nessun alleato, si colpisce da solo`);
  for (const k of fc.comps) {
    if (k.k === 'condizione') nuovoMalus(c, su(k), { tipo: 'condizione', nome: k.nome, durata: k.durata, fonte: 'Fallimento critico' }, rng);
    else if (k.k === 'danneggia') log(c, `${nomeDi(c, su(k))}: ${descriviFallimento(c, { comps: [k] })[0]} (scheggiato → rotto → distrutto)`);
    else log(c, `${nome}: ${descriviFallimento(c, { comps: [k] })[0]}`);
  }
  return c;
}

// ---- AB3 tipi di bonus: quali si sommano (strumenti.json, bonus)
const SOMMANO = ['senza tipo', 'schivare', 'razziale', 'eroico', ''];
// bonus effettivi per chiave: restituisce {mods sommati, conta: Set(id dei bonus che contano)}
function bonusEffettivi(el) {
  const voci = []; // [m, chiave, valore]
  for (const m of el) {
    if (m.tipo !== 'bonus' || !m.mods) continue;
    for (const k of CHIAVI_MOD) if (m.mods[k]) voci.push([m, k, m.mods[k]]);
    for (const [n, v] of Object.entries(m.mods.abilita_nome || {})) if (v) voci.push([m, 'n:' + n, v]);
  }
  const tot = {}, conta = new Set(), add = (k, v, ms) => { tot[k] = (tot[k] || 0) + v; for (const m of ms) conta.add(m.id); };
  const perChiave = {};
  for (const v of voci) (perChiave[v[1]] = perChiave[v[1]] || []).push(v);
  for (const [k, lista] of Object.entries(perChiave)) {
    const gruppi = {};
    for (const v of lista) { const tb = v[0].tb || 'senza tipo'; (gruppi[tb] = gruppi[tb] || []).push(v); }
    for (const [tb, g] of Object.entries(gruppi)) {
      const neg = g.filter(v => v[2] < 0), pos = g.filter(v => v[2] > 0);
      for (const v of neg) add(k, v[2], [v[0]]);   // i bonus negativi (penalità) si sommano sempre
      if (!pos.length) continue;
      if (SOMMANO.includes(tb)) { for (const v of pos) add(k, v[2], [v[0]]); continue; }
      const fonte = v => v[0].nome.trim().toLowerCase(), perFonte = {};
      for (const v of pos) (perFonte[fonte(v)] = perFonte[fonte(v)] || []).push(v);
      if (tb === 'circostanza') { for (const f of Object.values(perFonte)) { const b = f.reduce((a, v) => v[2] > a[2] ? v : a); add(k, b[2], [b[0]]); } continue; }
      if (tb === 'spiritico') { const best = Object.values(perFonte).reduce((a, f) => f.reduce((s, v) => s + v[2], 0) > a.reduce((s, v) => s + v[2], 0) ? f : a);
        add(k, best.reduce((s, v) => s + v[2], 0), best.map(v => v[0])); continue; }
      const b = pos.reduce((a, v) => v[2] > a[2] ? v : a); add(k, b[2], [b[0]]);
    }
  }
  const nonContano = el.filter(m => m.tipo === 'bonus' && m.mods && Object.keys(m.mods).some(k => k !== 'altro') && !conta.has(m.id)).map(m => m.id);
  return { tot, nonContano };
}
function motivoNonConta(el, m) {
  const altri = el.filter(x => x !== m && x.tipo === 'bonus' && (x.tb || 'senza tipo') === (m.tb || 'senza tipo'));
  return altri.length ? `non si somma con ${altri.map(x => x.nome).join(', ')} (bonus ${m.tb})` : '';
}
// AB3-2 modelli della finestra Malus/Bonus
function salvaModello(camp, nome, dati) {
  nome = String(nome || '').trim(); if (!nome) throw new Error('il modello non ha un nome');
  const c = clona(camp), x = clona(dati); delete x.causa; delete x.scadenza;
  const i = c.modelli.findIndex(m => m.nome.toLowerCase() === nome.toLowerCase());
  if (i >= 0) c.modelli[i].dati = x; else c.modelli.push({ id: prossimoId(c, 'mod'), nome, dati: x });
  c.modelli.sort((a, b) => a.nome.localeCompare(b.nome, 'it'));
  return c;
}
function eliminaModello(camp, id) { const c = clona(camp); c.modelli = c.modelli.filter(m => m.id !== id); return c; }

// ---- AB4-1 dadi: espressioni, vantaggio/svantaggio, tre modi del d20, ripeti una volta, storico
function tiraDadi(camp, espr, modo, opz, rng) {
  opz = opz || {}; modo = modo || 'libero';
  if (!['prova', 'colpire', 'libero'].includes(modo)) throw new Error('modo non valido');
  let e = String(espr || '').replace(/\s+/g, '').toLowerCase(); if (!e) throw new Error('scrivi un tiro');
  const d20 = (e.match(/(^|[+-])1?d20(?![0-9k])/g) || []).length;
  if ((opz.vantaggio || opz.svantaggio) && d20 !== 1) throw new Error('vantaggio e svantaggio valgono per un tiro con un solo d20');
  if (opz.vantaggio && opz.svantaggio) opz = { ...opz, vantaggio: false, svantaggio: false }; // si annullano (Vol. 1)
  const e2 = opz.vantaggio ? e.replace(/(^|[+-])1?d20(?![0-9k])/, '$12d20kh1') : opz.svantaggio ? e.replace(/(^|[+-])1?d20(?![0-9k])/, '$12d20kl1') : e;
  const r = tira(e2, rng);
  const out = { id: null, espr: String(espr).trim(), modo, vantaggio: !!opz.vantaggio, svantaggio: !!opz.svantaggio, totale: r.totale, dadi: r.dadi, nat: null, valore: r.totale, fallimento: false, ripetuto: false, ripete: null };
  if (d20 === 1) {
    const dd = r.dadi.find(x => x.facce === 20), nat = dd.tenuti[0]; out.nat = nat;
    if (modo === 'prova') out.valore = r.totale - nat + valoreD20(nat);
    if (modo === 'colpire') { if (nat === 1) out.fallimento = true; else if (nat === 20) out.valore = r.totale - nat + 30; }
  }
  const c = clona(camp); out.id = prossimoId(c, 't'); out.R = c.tempo.R;
  c.tiri.unshift(out); if (c.tiri.length > 50) c.tiri.length = 50;
  if (opz.log) log(c, `Dadi: ${testoTiro(out)}`);
  return { camp: c, esito: out };
}
function testoTiro(x) {
  const dadi = x.dadi.map(z => z.risultati.length > 1 || z.tenuti.length !== z.risultati.length ? `[${z.risultati.join(', ')}${z.tenuti.length !== z.risultati.length ? ' → ' + z.tenuti.join(', ') : ''}]` : `[${z.risultati[0]}]`).join(' ');
  return `${x.espr}${x.vantaggio ? ' con vantaggio' : x.svantaggio ? ' con svantaggio' : ''} ${dadi} = ${x.fallimento ? '1 naturale: Fallimento critico' : x.valore}` +
    (x.nat === 20 && x.modo !== 'libero' ? ' (20 naturale = 30)' : x.nat === 1 && x.modo === 'prova' ? ' (1 naturale = −10)' : '') + (x.ripete ? ' (ripetuto)' : '');
}
function ripetiTiro(camp, id, rng, opz) {
  const x = camp.tiri.find(t => t.id === id); if (!x) throw new Error('tiro non trovato');
  if (x.ripetuto || x.ripete) throw new Error('un tiro si ripete una sola volta (Vol. 1)');
  const r = tiraDadi(camp, x.espr, x.modo, { vantaggio: x.vantaggio, svantaggio: x.svantaggio, log: opz && opz.log }, rng);
  const c = r.camp; c.tiri.find(t => t.id === id).ripetuto = true; c.tiri[0].ripete = id;
  if (opz && opz.log) c.log[c.log.length - 1].testo = `Dadi: ${testoTiro(c.tiri[0])}`;
  return { camp: c, esito: c.tiri[0] };
}

// ---- AB4-2 fonti di luce: consumo con l'orologio, Fiamme dal meteo in vigore, al riparo
function infoLuce(STR, tipo) { const f = STR.luce.find(x => x.id === tipo); if (!f) throw new Error('fonte di luce sconosciuta'); return f; }
// dati di una fonte della campagna: dalla Guida o personalizzata (incantesimi e altre fonti: nome, raggio, durata o permanente, Fiamme)
const FIAMME_PERS = ['nessuna', 'candela', 'torcia', 'lanterna', 'impermeabile'];
function infoDi(STR, x) {
  if (x.tipo === 'personalizzata') return { id: 'personalizzata', nome: x.nome, raggio: x.raggio, fiamme: x.fiamme, olio: false, personalizzata: true, durata: x.durata };
  const f = infoLuce(STR, x.tipo); return { ...f, durata: f.ore * ROUND_ORA };
}
function nomeChiLuce(c, chi) {
  if (chi === 'gruppo') return 'gruppo';
  if (chi.startsWith('pg:')) { const p = c.pg.find(x => 'pg:' + x.id === chi); return p ? p.scheda.nome : '?'; }
  const a = compagnia(c).persone.find(x => 'acc:' + x.id === chi); return a ? a.nome : '?';
}
function aggiungiLuce(camp, STR, d) {
  const c = clona(camp), chi = d.chi || 'gruppo';
  if (chi !== 'gruppo' && nomeChiLuce(c, chi) === '?') throw new Error('a chi va la luce?');
  let x;
  if (d.tipo === 'personalizzata') {
    const nome = String(d.nome || '').trim(); if (!nome) throw new Error('la luce non ha un nome');
    if (!(Number.isInteger(d.raggio) && d.raggio > 0)) throw new Error('raggio non valido');
    const fi = d.fiamme || 'nessuna'; if (!FIAMME_PERS.includes(fi)) throw new Error('scegli come la spegne il meteo');
    let dur = null;
    if (!(d.durata && d.durata.tipo === 'permanente')) { const k = d.durata && UNITA_ROUND[d.durata.unita]; if (!k || !(Number.isInteger(d.durata.n) && d.durata.n > 0)) throw new Error('durata non valida'); dur = d.durata.n * k; }
    x = { id: prossimoId(c, 'l'), tipo: 'personalizzata', nome, raggio: d.raggio, fiamme: fi, durata: dur, chi, accesa: false, resta: dur, riparo: !!d.riparo, avvisata: false };
  } else { const f = infoLuce(STR, d.tipo); x = { id: prossimoId(c, 'l'), tipo: f.id, chi, accesa: false, resta: f.ore * ROUND_ORA, riparo: !!d.riparo, avvisata: false }; }
  c.luci.push(x); log(c, `Luce: ${infoDi(STR, x).nome} (${nomeChiLuce(c, chi)}${x.resta === null ? ', permanente' : ''})`); return c;
}
function luceDi(c, id) { const x = c.luci.find(l => l.id === id); if (!x) throw new Error('fonte di luce non trovata'); return x; }
// che cosa la spegne adesso (null = niente): voci del meteo in vigore, Sotterraneo con le Correnti d'aria
function motivoSpegne(c, meteo, STR, x, R) {
  const F = STR.fiamme, f = infoDi(STR, x), soglia = F.soglia[f.fiamme];
  if (f.fiamme === 'nessuna') return null; // luce magica o comunque non spegnibile dal tempo
  const sott = c.zona === meteo.sotterraneo.zona;
  if (x.riparo && !sott) return null;
  const voci = vociAllOra(c, meteo, R).filter(v => !sott || v === "Correnti d'aria");
  const v = voci.find(v => (F.livelli[v] || 0) >= soglia); return v || null;
}
function accendiLuce(camp, meteo, STR, id) {
  const c = clona(camp), x = luceDi(c, id), f = infoDi(STR, x);
  if (x.resta !== null && x.resta <= 0) throw new Error(f.olio ? 'serve una fiaschetta d’olio' : f.personalizzata ? 'è finita: rinnovala' : 'è consumata: sostituiscila');
  const v = motivoSpegne(c, meteo, STR, x, c.tempo.R); if (v) throw new Error(`non resta accesa: ${v}`);
  x.accesa = true; log(c, `${f.nome} (${nomeChiLuce(c, x.chi)}) accesa: ${x.resta === null ? 'permanente' : formatoDurata(x.resta)}`); return c;
}
function spegniLuce(camp, STR, id) { const c = clona(camp), x = luceDi(c, id); x.accesa = false; log(c, `${infoDi(STR, x).nome} (${nomeChiLuce(c, x.chi)}) spenta` + (x.resta === null ? '' : `: restano ${formatoDurata(x.resta)}`)); return c; }
function ricaricaLuce(camp, STR, id) {
  const c = clona(camp), x = luceDi(c, id), f = infoDi(STR, x);
  if (f.durata === null) throw new Error('è una luce permanente');
  x.resta = f.durata; x.avvisata = false; log(c, `${f.nome} (${nomeChiLuce(c, x.chi)}): ${f.olio ? 'nuova fiaschetta d’olio' : f.personalizzata ? 'rinnovata' : 'sostituita'}`); return c;
}
function riparoLuce(camp, id, si) { const c = clona(camp); luceDi(c, id).riparo = !!si; return c; }
function togliLuce(camp, STR, id) { const c = clona(camp), x = luceDi(c, id); c.luci = c.luci.filter(l => l !== x); log(c, `Luce tolta: ${infoDi(STR, x).nome} (${nomeChiLuce(c, x.chi)})`); return c; }
// il tempo che passa per le luci accese: consumo (×2 con l'Aria viziata), avviso 10 minuti prima, Fiamme a ogni cambio del tempo
function luciTempo(c, meteo, STR, da, a, rng) {
  if (!STR || !c.luci || !c.luci.some(l => l.accesa) || a <= da) return;
  const m = c.meteo, tagli = new Set([da, a]);
  if (m && m.durata) for (const t of [m.durata.da, m.durata.a]) if (t > da && t < a) tagli.add(t);
  if (m && m.nebbia && m.nebbia.fino > da && m.nebbia.fino < a) tagli.add(m.nebbia.fino);
  const punti = [...tagli].sort((x, y) => x - y), F = STR.fiamme, DIECI = 10 * ROUND_MIN;
  const sott = c.zona === meteo.sotterraneo.zona;
  for (const x of c.luci) {
    const f = infoDi(STR, x), chi = nomeChiLuce(c, x.chi), perm = x.resta === null;
    for (let i = 0; i < punti.length - 1 && x.accesa; i++) {
      const s = punti[i], e = punti[i + 1];
      const v = motivoSpegne(c, meteo, STR, x, s);
      if (v) { x.accesa = false; avvisoLuce(c, s, `${f.nome} (${chi}) si spegne: ${v}`); break; }
      const voci = vociAllOra(c, meteo, s);
      const k = sott && voci.includes(F.aria_viziata.voce) ? F.aria_viziata.consumo : 1;
      let fine = perm ? e : Math.min(e, s + Math.ceil(x.resta / k));
      // lanterna impermeabile o deluxe con il Vento molto forte: 50% ogni 10 minuti
      if (f.fiamme === 'impermeabile' && !x.riparo && !sott && voci.includes(F.vento_impermeabile.voce)) {
        for (let t = s + DIECI; t <= fine; t += DIECI) if (d(100, rng) <= F.vento_impermeabile.perc) { if (!perm) x.resta -= (t - s) * k; x.accesa = false; avvisoLuce(c, t, `${f.nome} (${chi}) si spegne: ${F.vento_impermeabile.voce} (50% ogni 10 minuti)`); break; }
        if (!x.accesa) break;
      }
      if (perm) continue; // luce permanente: niente consumo
      const prima = x.resta; x.resta = Math.max(0, x.resta - (fine - s) * k);
      if (!x.avvisata && prima > DIECI && x.resta <= DIECI && x.resta > 0) { x.avvisata = true; avvisoLuce(c, fine, `${f.nome} (${chi}): restano 10 minuti`); }
      if (x.resta <= 0) { x.accesa = false; avvisoLuce(c, fine, `${f.nome} (${chi}) si è consumata${f.olio ? ': serve una fiaschetta d’olio' : ''}`); }
    }
  }
}
function avvisoLuce(c, R, testo) { c.coda.push({ id: prossimoId(c, 'q'), R, tipo: 'luce', testo }); log(c, testo); }
// dopo un cambio del meteo fatto dal GM (Ritira, Imposta, Inizio…): le luci accese che il tempo spegne adesso
function controllaLuci(camp, meteo, STR) {
  const c = clona(camp);
  for (const x of c.luci || []) if (x.accesa) { const v = motivoSpegne(c, meteo, STR, x, c.tempo.R); if (v) { x.accesa = false; avvisoLuce(c, c.tempo.R, `${infoDi(STR, x).nome} (${nomeChiLuce(c, x.chi)}) si spegne: ${v}`); } }
  return c;
}

// ---- AB4-3 promemoria: a un'ora del calendario o fra X minuti/ore (in coda e nel log); quelli dei round vanno nel combattimento
function aggiungiPromemoria(camp, d) {
  const testo = String(d.testo || '').trim(); if (!testo) throw new Error('scrivi il promemoria');
  const c = clona(camp);
  if (d.round) {
    if (!c.combattimento) throw new Error('i promemoria dei round valgono in combattimento');
    if (!(Number.isInteger(d.round) && d.round >= 1)) throw new Error('round non valido');
    c.combattimento.promemoria.push({ round: d.round, testo }); c.combattimento.promemoria.sort((a, b) => a.round - b.round);
    log(c, `Promemoria al round ${d.round}: ${testo}`); return c;
  }
  let R = d.R;
  if (d.tra) { const k = UNITA_ROUND[d.tra.unita]; if (!k || !(Number.isInteger(d.tra.n) && d.tra.n > 0)) throw new Error('quando?'); R = c.tempo.R + d.tra.n * k; }
  if (!(Number.isInteger(R) && R > c.tempo.R)) throw new Error('il promemoria deve essere nel futuro');
  c.promemoria.push({ id: prossimoId(c, 'pr'), testo, R }); c.promemoria.sort((a, b) => a.R - b.R);
  log(c, `Promemoria per ${formatoData(c, R)}: ${testo}`); return c;
}
function togliPromemoria(camp, id) { const c = clona(camp); c.promemoria = c.promemoria.filter(p => p.id !== id); return c; }
function togliPromemoriaRound(camp, i) { const c = clona(camp), cb = c.combattimento; if (!cb || !cb.promemoria[i]) throw new Error('promemoria non trovato'); cb.promemoria.splice(i, 1); return c; }
function promemoriaTempo(c, da, a) {
  const scattano = c.promemoria.filter(p => p.R > da && p.R <= a);
  for (const p of scattano) { c.coda.push({ id: prossimoId(c, 'q'), R: p.R, tipo: 'promemoria', testo: `Promemoria: ${p.testo}`, ...(p.incontro ? { incontro: p.incontro } : {}) }); log(c, `Promemoria: ${p.testo}`); }
  if (scattano.length) c.promemoria = c.promemoria.filter(p => !scattano.includes(p));
}
// i promemoria dei round del combattimento in corso salvati nell'incontro da cui è partito
function salvaPromemoriaInIncontro(camp) {
  const c = clona(camp), cb = c.combattimento; if (!cb || !cb.incontro) throw new Error('il combattimento non viene da un incontro');
  const inc = c.incontri.find(x => x.id === cb.incontro); if (!inc) throw new Error('incontro non trovato');
  inc.promemoria = clona(cb.promemoria); log(c, `Promemoria salvati nell'incontro «${inc.titolo}»`); return c;
}

// ---- AB4-4 log: sessioni, filtri per tipo, esportazione
const TIPI_LOG = [
  ['combattimento', /^Round \d|iniziativa|[Cc]ombattimento|ritarda|prepara|Fallimento critico|entra nell'iniziativa|XP |Fatica finita|rinforz|fuori combattimento|turno/],
  ['ferite', /[Ff]erit[ae]|[Ee]morragia|[Cc]ura|danni|PF |PF$|Punti (Fatica|Ferita)|muore|[Mm]orente|[Mm]orto|cerusico|Rifiata|[Aa]mputazion|[Dd]ita perse|non letal/],
  ['scorte', /[Ss]corta|Foraggi|[Rr]azion|cibo|acqua|Fame|Sete|[Cc]ompagnia|[Ss]ciogli|Bolli|[Pp]urific|[Aa]ccompagnator|foraggio/],
  ['tempo', /^Meteo|[Cc]omincia:|^Finisce |Nebbia|→ \S+ \d+ \S+ \d+|Riposo|Predire|[Zz]ona|[Vv]ariante|[Ll]uce|accesa|spent[ao]|si spegne|consumata|Promemoria|Inizio sessione/],
  ['tiri', /^Dadi:/],
];
function tipoLog(testo) { if (/^Dadi:/.test(testo)) return 'tiri'; if (/^Event[oi]\b/.test(testo)) return 'tempo'; for (const [k, re] of TIPI_LOG) if (re.test(testo)) return k; return 'altro'; }
function iniziaSessione(camp) {
  const c = clona(camp), n = c.log.filter(e => e.sessione).length + 1;
  c.log.push({ R: c.tempo.R, testo: `— Inizio sessione ${n} —`, sessione: n }); return c;
}
function righeLog(camp, opz) {
  opz = opz || {}; let el = camp.log;
  if (opz.da === 'sessione') { let i = -1; for (let k = el.length - 1; k >= 0; k--) if (el[k].sessione) { i = k; break; } if (i >= 0) el = el.slice(i); }
  if (opz.tipi && opz.tipi.length) el = el.filter(e => e.sessione || opz.tipi.includes(tipoLog(e.testo)));
  return el;
}
function testoLog(camp, opz) { return righeLog(camp, opz).map(e => `[${formatoData(camp, e.R)}] ${e.testo}`).join('\n'); }

// ================================================================== Build 3b: Prontuario e incontri casuali (sezione AC)
// ---- AC3-4, AC4-2 medicinali ed erbe miste del gruppo (contatori 0–10, spenti nelle campagne salvate prima)
function impostaContatore(camp, chi, d) {
  if (!['medicinali', 'erbe'].includes(chi)) throw new Error('contatore non valido');
  const c = clona(camp), x = c[chi], lim = chi === 'medicinali' ? pront().cerusico.limite : pront().erborista.limite;
  if (d.attivo !== undefined) { x.attivo = !!d.attivo; log(c, `${chi === 'medicinali' ? 'Medicinali' : 'Erbe miste'}: contatore ${x.attivo ? 'acceso' : 'spento'}`); }
  if (d.delta !== undefined || d.n !== undefined) {
    const n = d.n !== undefined ? d.n : x.n + d.delta;
    if (!Number.isInteger(n)) throw new Error('numero non valido');
    x.n = Math.max(0, Math.min(lim, n)); log(c, `${chi === 'medicinali' ? 'Unità di medicinali' : 'Erbe miste'}: ${x.n}/${lim}`);
  }
  return c;
}
// scala n unità di medicinali (se il contatore è acceso); restituisce il testo per il log
function usaMedicinali(c, n) {
  const m = c.medicinali;
  if (!m || !m.attivo) return `${n} ${n === 1 ? 'unità' : 'unità'} di medicinali (contatore spento)`;
  if (m.n >= n) { m.n -= n; return `${n} ${n === 1 ? 'unità' : 'unità'} di medicinali (restano ${m.n})`; }
  const usate = m.n; m.n = 0; return `mancano i medicinali: ne servono ${n}, usate ${usate}`;
}

// ---- AC3-5 pronto soccorso: CD 15 (20 su sé stessi), metà dei gradi + 1d4 ogni 5 punti oltre la CD, solo Punti Ferita, una volta dopo ogni combattimento
function puoProntoSoccorso(camp, pazId) { const p = trova(camp, pazId); return p.stato.ps === undefined || p.stato.ps === null || p.stato.ps < (camp.n_comb || 0); }
function prontoSoccorso(camp, meteo, rng, d) {
  const C = pront().cerusico.pronto;
  const paz = trova(camp, d.paziente);
  if (!puoProntoSoccorso(camp, paz.id)) throw new Error(`${paz.scheda.nome} ha già avuto il pronto soccorso dopo l'ultimo combattimento`);
  let gradi, chi = 'il cerusico';
  if (d.curatore) { const q = trova(camp, d.curatore); gradi = q.scheda.cerusico || 0; chi = q.scheda.nome; } else gradi = d.gradi;
  if (!(Number.isInteger(gradi) && gradi >= 0)) throw new Error('gradi in Professione (cerusico) non validi');
  if (!Number.isInteger(d.totale)) throw new Error('risultato della prova mancante');
  let c = camp.combattimento || d.orologio === false ? clona(camp) : avanza(camp, 5 * ROUND_MIN, meteo, rng, 'Pronto soccorso');
  const p = trova(c, paz.id), se = d.curatore === paz.id, cd = C.cd + (se ? C.se_stesso : 0), med = usaMedicinali(c, C.unita);
  p.stato.ps = c.n_comb || 0;
  if (d.totale < cd) { log(c, `${chi}: pronto soccorso a ${p.scheda.nome}, Professione (cerusico) ${d.totale} su CD ${cd} fallita (${med})`); return { camp: c, riuscita: false, cd, cura: 0 }; }
  const extra = Math.floor((d.totale - cd) / C.ogni), dadi = Array.from({ length: extra }, () => d4(rng));
  const cura = Math.floor(gradi / 2) + dadi.reduce((a, b) => a + b, 0), mx = massimi(c, p), prima = p.stato.ferita;
  p.stato.ferita = Math.min(mx.ferita, p.stato.ferita + cura);
  log(c, `${chi}: pronto soccorso a ${p.scheda.nome}, Professione (cerusico) ${d.totale} su CD ${cd} riuscita: cura ${cura} (${Math.floor(gradi / 2)}${dadi.length ? ' + ' + dadi.length + 'd4 [' + dadi.join(', ') + ']' : ''}) solo ai Punti Ferita, ${prima} → ${p.stato.ferita} (${med})`);
  return { camp: c, riuscita: true, cd, cura };
}
const d4 = rng => d(4, rng);
// ---- AC3-6 fermare il sanguinamento (Sanguinante): Professione (cerusico) CD 10 o Sopravvivenza CD 15
function fermaSanguinamento(camp, chi, id, abilita, totale) {
  const c = clona(camp), { x, m } = trovaMalus(c, chi, id), S3 = pront().cerusico.sanguinamento;
  if (!(m.tipo === 'condizione' && m.nome === 'Sanguinante')) throw new Error('solo la condizione Sanguinante');
  if (!Number.isInteger(totale)) throw new Error('risultato della prova mancante');
  const cer = abilita !== 'sopravvivenza', cd = cer ? S3.cerusico : S3.sopravvivenza, med = cer ? `, ${usaMedicinali(c, S3.unita)}` : '';
  const ab = cer ? 'Professione (cerusico)' : 'Sopravvivenza';
  if (totale >= cd) togliDaElenco(c, x.elenco, m, `${x.nome}: sanguinamento fermato, ${ab} ${totale} su CD ${cd}${med}`);
  else log(c, `${x.nome}: ${ab} ${totale} su CD ${cd}, il sanguinamento continua${med}`);
  return { camp: c, riuscita: totale >= cd, cd };
}
// ---- AC3-7 trattare un veleno: CD del veleno; riuscita = effetto chiuso, il log ricorda i 2 danni alle caratteristiche curati
function trattaVeleno(camp, chi, id, totale) {
  const c = clona(camp), { x, m } = trovaMalus(c, chi, id), V = pront().cerusico.veleno;
  if (m.tipo !== 'veleno') throw new Error('solo i veleni');
  if (!Number.isInteger(totale)) throw new Error('risultato della prova mancante');
  const cd = m.per.cd, med = usaMedicinali(c, V.unita);
  if (totale >= cd) togliDaElenco(c, x.elenco, m, `${x.nome}: ${m.nome} trattato, Professione (cerusico) ${totale} su CD ${cd} (${med}): cura ${V.cura_caratteristiche} danni alle caratteristiche`);
  else log(c, `${x.nome}: ${m.nome}, Professione (cerusico) ${totale} su CD ${cd} fallita (${med})`);
  return { camp: c, riuscita: totale >= cd, cd };
}
// ---- AC3-8 trattare una malattia: «trattata stanotte»; alla scadenza giornaliera la coda chiede anche la prova del cerusico
function trattaMalattia(camp, chi, id, si) {
  const c = clona(camp), { x, m } = trovaMalus(c, chi, id);
  if (m.tipo !== 'malattia') throw new Error('solo le malattie');
  if (si && x.elenco.some(y => y !== m && y.trattata)) throw new Error('si tratta una sola malattia alla volta');
  if (!!m.trattata === !!si) return c;
  m.trattata = !!si;
  log(c, si ? `${x.nome}: ${m.nome} trattata stanotte (${usaMedicinali(c, pront().cerusico.malattia.unita)})` : `${x.nome}: ${m.nome}, trattamento tolto`);
  for (const q of c.coda) if (q.malus === m.id) q.trattata = !!si;
  return c;
}

// ---- AC4 Professione (erborista): raccolta, misture, medicinali
function risolviRaccolta(camp, qid, impossibilitato, rng) {
  const c = clona(camp), i = c.coda.findIndex(q => q.id === qid && q.tipo === 'erbe'); if (i < 0) throw new Error('promemoria non trovato');
  const q = c.coda[i]; c.coda.splice(i, 1);
  const p = c.pg.find(x => x.id === q.pg); if (!p) return { camp: c, unita: 0 };
  if (impossibilitato) { log(c, `${p.scheda.nome}: niente raccolta delle erbe (impossibilitato)`); return { camp: c, unita: 0, tiro: null }; }
  const E = pront().erborista, perc = E.raccolta.base + E.raccolta.per_grado * (p.scheda.erborista_gradi || 0), tiro = d(100, rng);
  let u = tiro <= perc ? (tiro <= Math.floor(perc / 2) ? 2 : 1) : 0;
  const prima = c.erbe.n; c.erbe.n = Math.min(E.limite, c.erbe.n + u);
  log(c, `${p.scheda.nome}: raccolta delle erbe, d% ${tiro} su ${perc}% → ${u} ${u === 1 ? 'unità' : 'unità'} di erbe miste` + (c.erbe.n - prima < u ? ` (al massimo ${E.limite}: ${c.erbe.n - prima} tenute)` : '') + ` (ora ${c.erbe.n})`);
  return { camp: c, unita: c.erbe.n - prima, tiro, perc };
}
function misturaDi(id) { const m = pront().erborista.misture.find(x => x.id === id); if (!m) throw new Error('mistura non trovata'); return m; }
function nomeMistura(m) { return `${m.tipo === '−' ? 'Mistura' : m.tipo} (${m.gruppo})`; }
// motivo per cui una mistura non si può preparare adesso (null = si può)
function bloccoMistura(c, m) {
  const E = pront().erborista;
  if (m.app.medicinali) { if (c.erbe.n < E.medicinali.erbe) return `servono ${E.medicinali.erbe} unità di erbe miste`; if (c.erbe.med_giorno === giornoDi(c.tempo.R)) return 'una sola volta al giorno'; return null; }
  if (c.erbe.n < 1) return 'nessuna unità di erbe miste';
  if (m.app.una_al_giorno && c.erbe.enigma_R !== null && c.tempo.R < c.erbe.enigma_R + ROUND_GIORNO) return 'una sola mistura di questo tipo ogni 24 ore';
  return null;
}
// d: {chi: id del PG che prepara, mistura, totale, a: [{pg} | {riga}] (fino alle dosi)}
function preparaMistura(camp, meteo, rng, d) {
  const m = misturaDi(d.mistura), E = pront().erborista;
  if (!camp.erbe.attivo) throw new Error('accendi il contatore delle erbe miste');
  const b = bloccoMistura(camp, m); if (b) throw new Error(b);
  if (!Number.isInteger(d.totale)) throw new Error('risultato della prova mancante');
  const chiP = trova(camp, d.chi), dest = (d.a || []).slice(0, m.dosi);
  const min = d4(rng);
  let c = avanza(camp, min * ROUND_MIN, meteo, rng, `Preparazione della mistura (${min} minuti)`);
  const usa = m.app.medicinali ? E.medicinali.erbe : 1; c.erbe.n -= usa;
  if (m.app.una_al_giorno) c.erbe.enigma_R = c.tempo.R;
  const testoB = `${chiP.scheda.nome}: ${nomeMistura(m)} CD ${m.cd}, Professione (erborista) ${d.totale}`;
  if (d.totale < m.cd) { log(c, `${testoB} fallita: ${usa} ${usa === 1 ? 'unità' : 'unità'} di erbe miste sprecata (restano ${c.erbe.n})`); return { camp: c, riuscita: false }; }
  log(c, `${testoB} riuscita (restano ${c.erbe.n} erbe miste)`);
  if (m.app.medicinali) {
    c.erbe.med_giorno = giornoDi(c.tempo.R); c.medicinali.n = Math.min(pront().cerusico.limite, c.medicinali.n + 1);
    log(c, `Unità di medicinali: +1 (ora ${c.medicinali.n}), da usare entro 1 ora`);
    c.promemoria.push({ id: prossimoId(c, 'pr'), testo: 'L\'unità di medicinali preparata con le erbe non è più utilizzabile (1 ora)', R: c.tempo.R + ROUND_ORA }); c.promemoria.sort((a, b) => a.R - b.R);
    return { camp: c, riuscita: true };
  }
  if (m.app.cibo) { log(c, `${nomeMistura(m)}: ${m.effetto}`); return { camp: c, riuscita: true }; }
  if (!dest.length) throw new Error('a chi va la mistura?');
  for (const chi of dest) {
    const x = creaturaDi(c, chi); if (!x) continue;
    if (m.app.poltiglia) {
      const st = x.p ? x.p.stato : x.r, g = giornoDi(c.tempo.R);
      if (st.poltiglia === g) { log(c, `${x.nome}: ha già preso una poltiglia oggi, questa non ha effetto`); continue; }
      st.poltiglia = g;
      const n = /^\d+$/.test(m.app.cura) ? +m.app.cura : tira(m.app.cura, rng).totale;
      c.promemoria.push({ id: prossimoId(c, 'pr'), testo: `${x.nome}: la poltiglia cura ${n} ${n === 1 ? 'danno' : 'danni'} a una caratteristica a scelta`, R: c.tempo.R + ROUND_ORA });
      c.promemoria.sort((a, b) => a.R - b.R); log(c, `${x.nome}: poltiglia, fra 1 ora cura ${n} ${n === 1 ? 'danno' : 'danni'} a una caratteristica`); continue;
    }
    if (m.tipo === 'Unguento') for (const y of x.elenco.filter(y => y.unguento)) togliDaElenco(c, x.elenco, y, `${x.nome}: un solo unguento alla volta, tolto ${y.nome}`);
    const dur = m.app.durata, dd = dur && typeof dur === 'object' ? dur : { tipo: 'libera' };
    nuovoMalus(c, chi, { tipo: 'bonus', tb: 'alchemico', nome: nomeMistura(m), mods: { altro: m.effetto }, durata: dd, fonte: 'Professione (erborista)',
      ...(dur === 'riposo' ? { finoRiposo: true } : {}), ...(m.tipo === 'Unguento' ? { unguento: true } : {}) }, rng);
  }
  return { camp: c, riuscita: true };
}

// ---- AC5 Viaggi: calcolatore di marcia ora per ora, marcia forzata, Orientarsi; AC6 incontri casuali ogni 6 ore di marcia
// velocità a piedi dal PG più lento (9 m = 3 miglia all'ora, in proporzione: regola di Pathfinder 1e)
function metriVelocita(s) { const m = String(s || '').match(/(\d+(?:[.,]\d+)?)\s*m\b/); return m ? +m[1].replace(',', '.') : null; }
function kmhPiedi(camp, ids) {
  const V = pront().viaggi, pg = camp.pg.filter(p => !ids || ids.includes(p.id));
  const mm = pg.map(p => metriVelocita(p.scheda.velocita)).filter(x => x);
  const m = mm.length ? Math.min(...mm) : V.piedi_m;
  const base = V.mezzi.find(x => x.id === 'piedi').kmh;
  return { kmh: Math.round(base * m / V.piedi_m * 10) / 10, metri: m, chi: mm.length ? pg.find(p => metriVelocita(p.scheda.velocita) === m).scheda.nome : null };
}
const frazione = ([a, b]) => a / b;
function oggiViaggio(c) {
  const g = giornoDi(c.tempo.R), v = c.viaggio;
  if (!v.oggi || v.oggi.giorno !== g) v.oggi = { giorno: g, min: 0, forzata: false, prove_forzata: 0, orientarsi: null };
  return v.oggi;
}
function suoloProposto(camp, meteo) {
  const V = pront().viaggi; let s = 'nessuno';
  for (const v of vociDelGiorno(camp, meteo)) { const x = V.suolo_meteo[v]; if (x === 'neve_fitta' || (x && s === 'nessuno')) s = x; }
  return s;
}
// moltiplicatore della velocità in quest'ora: terreno, suolo (fuori strada), tempeste in vigore, Orientarsi fallito
function moltMarcia(c, meteo, a, R) {
  const V = pront().viaggi, motivi = [];
  let k = 1;
  if (a.mezzo !== 'barca') {
    const t = V.terreni.find(x => x.id === a.terreno); k *= frazione(t.molt); if (frazione(t.molt) !== 1) motivi.push(`${t.nome} ×${t.molt[0]}/${t.molt[1]}`);
    if (a.fuori_strada && a.suolo !== 'nessuno') { const s = V.suolo.find(x => x.id === a.suolo), f = a.racchette && s.racchette ? s.racchette : s.molt; k *= frazione(f); motivi.push(`suolo ×${f[0]}/${f[1]}`); }
  }
  const tp = vociAllOra(c, meteo, R).find(v => V.tempeste.includes(v));
  if (tp) { k *= frazione(V.tempeste_molt); motivi.push(`${tp} ×1/4`); }
  const o = c.viaggio.oggi;
  if (o && o.orientarsi === 'perso' && a.fuori_strada) { k *= 0.5; motivi.push('persi (Orientarsi) ×1/2'); }
  return { k, motivi };
}
function cdOrientarsi(c, meteo) {
  const O = pront().viaggi.orientarsi, voci = vociAllOra(c, meteo, c.tempo.R); let cd = O.cd; const mot = [];
  for (const m of O.mods) { const v = voci.find(x => m.voci.includes(x)); if (v) { cd += m.cd; mot.push(`${v} +${m.cd}`); } }
  return { cd, motivi: mot };
}
// d: {mezzo: 'piedi'|'cavallo'|'pony'|'carro'|'barca'|'libera', kmh (libera o a piedi corretto), terreno, fuori_strada, racchette, suolo, ore | km, area, speciale}
function avviaMarcia(camp, meteo, rng, d) {
  const V = pront().viaggi;
  if (camp.viaggio.attivo) throw new Error('c\'è già una marcia in corso');
  if (camp.combattimento) throw new Error('prima chiudi il combattimento');
  const mezzo = d.mezzo || 'piedi';
  let kmh = d.kmh;
  if (mezzo !== 'libera' && (kmh === undefined || kmh === null)) kmh = mezzo === 'piedi' ? kmhPiedi(camp).kmh : V.mezzi.find(x => x.id === mezzo).kmh;
  if (!(typeof kmh === 'number' && kmh > 0)) throw new Error('velocità non valida');
  if (!V.terreni.some(t => t.id === d.terreno) && mezzo !== 'barca') throw new Error('scegli il terreno');
  const ore = d.ore, km = d.km;
  if (!(ore > 0) && !(km > 0)) throw new Error('scrivi le ore o i km');
  const c = clona(camp);
  c.viaggio.attivo = { mezzo, kmh, terreno: d.terreno || 'pianura', fuori_strada: !!d.fuori_strada, racchette: !!d.racchette, suolo: d.suolo || 'nessuno',
    resta_min: ore > 0 ? Math.round(ore * 60) : null, resta_km: ore > 0 ? null : km, min: 0, km: 0, R0: c.tempo.R, evento: null, sospesa: false, lasciati: [] };
  log(c, `Marcia: ${mezzo === 'libera' ? kmh + ' km/h' : V.mezzi.find(x => x.id === mezzo).nome + ' (' + kmh + ' km/h)'}` + (mezzo !== 'barca' ? `, ${V.terreni.find(x => x.id === c.viaggio.attivo.terreno).nome}${d.fuori_strada ? ' fuori strada' : ''}` : '') + `, ${ore > 0 ? ore + ' ore' : km + ' km'}`);
  return avanzaMarcia(c, meteo, rng);
}
const finita = a => (a.resta_min !== null && a.resta_min <= 0) || (a.resta_km !== null && a.resta_km <= 1e-9);
function avanzaMarcia(c, meteo, rng) {
  const V = pront().viaggi;
  for (let guardia = 0; guardia < 500; guardia++) {
    const a = c.viaggio.attivo; if (!a || a.evento || a.sospesa) return c;
    if (finita(a)) return fineMarcia(c, 'arrivo');
    const o = oggiViaggio(c);
    // Orientarsi: una volta al giorno fuori dalle strade
    if (a.fuori_strada && o.orientarsi === null) { const x = cdOrientarsi(c, meteo); a.evento = { tipo: 'orientarsi', ...x }; return c; }
    // marcia forzata: dalla 9ª ora di oggi, una prova di Costituzione per ogni ora in più
    if (o.min >= V.ore_giorno * 60 && o.prove_forzata < Math.floor((o.min - V.ore_giorno * 60) / 60) + 1) {
      const cd = V.forzata.cd + V.forzata.passo * o.prove_forzata;
      const cav = compagnia(c).animali.filter(x => x.tipo === 'cavalcatura').map(x => ({ id: x.id, nome: x.nome }));
      a.evento = { tipo: 'forzata', cd, ora: o.prove_forzata + V.ore_giorno + 1, pg: c.pg.filter(p => !a.lasciati.includes(p.id)).map(p => ({ id: p.id, nome: p.scheda.nome })), cavalcature: a.mezzo === 'piedi' || a.mezzo === 'barca' ? [] : cav };
      return c;
    }
    // AG4-B eventi casuali delle tabelle con i tiri automatici: la marcia si ferma all'ora dell'evento
    const qe = marciaEventi(c, rng);
    if (qe) { a.evento = { tipo: 'evento', q: qe.id }; return c; }
    // un'ora (o il resto) di marcia
    const { k, motivi } = moltMarcia(c, meteo, a, c.tempo.R), kmh = a.kmh * k;
    let passo = 60 - (o.min % 60);
    if (a.resta_min !== null) passo = Math.min(passo, a.resta_min);
    passo = Math.min(passo, passoMarciaEventi(c));
    if (a.resta_km !== null) { const serve = Math.ceil(a.resta_km / kmh * 60 - 1e-9); passo = Math.min(passo, Math.max(1, serve)); }
    const km = Math.min(kmh * passo / 60, a.resta_km !== null ? a.resta_km : Infinity);
    a.km += km; a.min += passo; if (a.resta_min !== null) a.resta_min -= passo; if (a.resta_km !== null) a.resta_km = Math.max(0, a.resta_km - km);
    a.ultimi = motivi;
    const R0 = c.tempo.R;
    c = avanza(c, passo * ROUND_MIN, meteo, rng, null, { marcia: true });
    const o2 = oggiViaggio(c); o2.min = o2.giorno === o.giorno ? o.min + passo : Math.round((c.tempo.R % ROUND_GIORNO) / ROUND_MIN); // dopo la mezzanotte contano i minuti del giorno nuovo
    dopoPassoMarcia(c, passo);
    if (c.tempo.R === R0) break;
  }
  return c;
}
function fineMarcia(c, motivo) {
  const a = c.viaggio.attivo; if (!a) return c;
  const km = Math.round(a.km * 10) / 10;
  log(c, `Marcia ${motivo === 'arrivo' ? 'finita' : 'interrotta (' + motivo + ')'}: ${String(km).replace('.', ',')} km in ${formatoDurata(a.min * ROUND_MIN)}, ${formatoData(c)}` + (c.viaggio.oggi && c.viaggio.oggi.orientarsi === 'sbagliata' ? ' — nella direzione sbagliata (Orientarsi)' : ''));
  c.viaggio.ultima = { km, min: a.min, R: c.tempo.R, motivo };
  c.viaggio.attivo = null; return c;
}
// risposte agli eventi: {orientarsi: totale} · {forzata: {falliti:[pg], cavalcature:[id], continua}} · {incontro: 'avvia'|'ignora'} · {riprendi} · {termina}
function rispondiMarcia(camp, meteo, rng, r) {
  const c = clona(camp), a = c.viaggio.attivo; if (!a) throw new Error('nessuna marcia in corso');
  if (r.termina) return fineMarcia(c, 'fermata dal GM');
  if (r.riprendi) { if (a.evento) throw new Error('prima rispondi all\'evento'); if (a.sospesa) log(c, 'La marcia riprende'); a.sospesa = false; return avanzaMarcia(c, meteo, rng); }
  const e = a.evento; if (!e) throw new Error('niente da rispondere');
  const o = oggiViaggio(c);
  if (e.tipo === 'orientarsi') {
    if (!Number.isInteger(r.orientarsi)) throw new Error('risultato della prova mancante');
    const sb = pront().viaggi.orientarsi.sbagliata;
    o.orientarsi = r.orientarsi >= e.cd ? 'ok' : r.orientarsi <= e.cd - sb ? 'sbagliata' : 'perso';
    log(c, `Orientarsi (Sopravvivenza) ${r.orientarsi} su CD ${e.cd}${e.motivi.length ? ' (' + e.motivi.join(', ') + ')' : ''}: ` + { ok: 'il gruppo non si perde', perso: 'il gruppo si perde, oggi metà della strada', sbagliata: 'tutto il giorno nella direzione sbagliata (la sceglie il GM)' }[o.orientarsi]);
  } else if (e.tipo === 'forzata') {
    const f = r.forzata || {}, falliti = f.falliti || [], cav = f.cavalcature || [], V = pront().viaggi;
    o.forzata = true; o.prove_forzata++;
    for (const id of falliti) { const p = trova(c, id); nuovoMalus(c, { pg: id }, { tipo: 'altro', nome: `${V.forzata.danno_pg} danno a Costituzione`, fonte: 'marcia forzata', durata: { tipo: 'libera' } }, rng); }
    for (const id of cav) { const x = compagnia(c).animali.find(y => y.id === id); if (x) log(c, `${x.nome}: ${V.forzata.danno_cavalcatura} danni a Costituzione (cavalcare veloci)`); }
    log(c, `Marcia forzata, ${e.ora}ª ora: Costituzione CD ${e.cd}` + (falliti.length || cav.length ? `, falliscono ${[...falliti.map(id => trova(c, id).scheda.nome), ...cav.map(id => (compagnia(c).animali.find(y => y.id === id) || {}).nome)].join(', ')}` : ', tutti superano'));
    if ((falliti.length || cav.length) && !f.continua) { a.evento = null; return fineMarcia(c, 'marcia forzata: c\'è chi deve fermarsi'); }
    if (falliti.length) { a.lasciati.push(...falliti); log(c, `Restano indietro: ${falliti.map(id => trova(c, id).scheda.nome).join(', ')}`); }
  } else if (e.tipo === 'incontro') {
    if (r.incontro === 'avvia') { a.sospesa = true; a.evento = null; log(c, 'La marcia si ferma per l\'incontro'); return c; }
    log(c, 'Incontro ignorato: la marcia continua');
  }
  a.evento = null;
  return avanzaMarcia(c, meteo, rng);
}
// ---- AC6 aree degli incontri casuali e tabelle d%
// ---- AC7 Pericoli: cadere, trattenere il fiato, fumo, alta quota
// metri → dadi della tabella (0 sotto i 3 m; null = morte)
function dadiCaduta(m) { const C = pront().cadere; if (m < C.righe[0].da) return 0; if (m >= C.morte) return null; return C.righe.find(r => m >= r.da && m <= r.a).dadi; }
// d: {metri, volontaria, acrobazia (totale), acqua}; restituisce i dadi e i danni tirati (letali e non letali)
function caduta(d, rng) {
  const C = pront().cadere; let m = d.metri; if (!(typeof m === 'number' && m >= 0)) throw new Error('metri non validi');
  const righe = [];
  if (d.volontaria) { m = Math.max(0, m - C.volontaria.meno); righe.push(`caduta volontaria: −${C.volontaria.meno} m`); }
  let dl = 0, dnl = 0, morte = false;
  if (d.acqua) { // AC7-3 (Z3b): fino a 6 m nulla, i 6 successivi non letali, oltre i 12 m la tabella per i metri in più
    const nl = Math.max(0, Math.min(m, C.acqua.nulla + C.acqua.non_letali) - C.acqua.nulla);
    dnl = nl > 0 ? dadiCaduta(Math.max(nl, C.righe[0].da)) : 0;
    const oltre = m - C.acqua.nulla - C.acqua.non_letali;
    if (oltre > 0) { const x = dadiCaduta(Math.max(oltre, C.righe[0].da)); if (x === null) morte = true; else dl = x; }
    righe.push(`in acqua: i primi ${C.acqua.nulla} m senza danni, i ${C.acqua.non_letali} successivi non letali`);
  } else { const x = dadiCaduta(m); if (x === null) morte = true; else dl = x; }
  if (d.volontaria && !morte && Number.isInteger(d.acrobazia) && d.acrobazia >= C.volontaria.cd && dl > 0) {
    const sposta = Math.min(dl, 1 + Math.floor((d.acrobazia - C.volontaria.cd) / C.volontaria.ogni)); dl -= sposta; dnl += sposta;
    righe.push(`Acrobazia ${d.acrobazia}: ${sposta}d6 non letali`);
  }
  const tl = Array.from({ length: dl }, () => d6(rng)), tn = Array.from({ length: dnl }, () => d6(rng));
  return { metri: d.metri, morte, dadi_letali: dl, dadi_non_letali: dnl, letali: tl.reduce((a, b) => a + b, 0), non_letali: tn.reduce((a, b) => a + b, 0), tiri: { letali: tl, non_letali: tn }, note: righe };
}
const d6 = rng => d(6, rng);
function applicaCaduta(camp, chi, e) {
  let c = clona(camp), fg = null;
  const x = creaturaDi(c, chi); if (!x) throw new Error('creatura non trovata');
  log(c, `${x.nome}: caduta da ${e.metri} m` + (e.morte ? ' — morte' : `: ${e.letali} danni${e.dadi_non_letali ? ` e ${e.non_letali} non letali` : ''}`) + (e.note.length ? ` (${e.note.join('; ')})` : ''));
  if (e.morte) { muore(c, x, 'caduta'); return { camp: c, feritaGrave: null }; }
  if (chi.pg) {
    if (e.letali > 0) { const r = danno(c, chi.pg, e.letali); c = r.camp; fg = r.feritaGrave; }
    if (e.non_letali > 0) c = dannoNonLetale(c, chi.pg, e.non_letali);
  } else if (e.letali > 0) { const r = c.combattimento.righe[chi.riga]; if (r.pf) { const x2 = dannoRiga(c, r.id, 0, e.letali); c = x2.camp || x2; } }
  if (e.letali > 0) nuovoMalus(c, chi, { tipo: 'condizione', nome: 'Prono', durata: { tipo: 'libera' }, fonte: 'caduta' });
  return { camp: c, feritaGrave: fg };
}
// trattenere il fiato: N round (2 × Costituzione, ×2 con Grande nuotatore); poi prova di Costituzione CD 10 +1 ogni round; fallita: annega in 3 round
function trattieniFiato(camp, chi, d) {
  const A = pront().pericoli.annegamento;
  if (!(Number.isInteger(d.cos) && d.cos > 0)) throw new Error('scrivi la Costituzione');
  const n = d.cos * A.per_cos * (d.grande_nuotatore ? A.grande_nuotatore : 1);
  const c = clona(camp);
  nuovoMalus(c, chi, { tipo: 'altro', nome: 'Trattenere il fiato', durata: { n, unita: 'round' }, apnea: { fase: 'fiato', cd: A.cd }, fonte: 'annegamento' });
  return c;
}
function menoUnRound(camp, chi, id) {
  const c = clona(camp), { x, m } = trovaMalus(c, chi, id);
  if (!m.apnea || m.apnea.fase !== 'fiato') throw new Error('solo mentre trattiene il fiato');
  m.durata.fine -= 1; log(c, `${x.nome}: azione standard o di round completo, −1 round di fiato (${descriviDurata(c, m)})`);
  if (m.durata.fine <= c.tempo.R) scadeApnea(c, x, m);
  return c;
}
function scadeApnea(c, x, m) {
  const A = pront().pericoli.annegamento;
  if (m.apnea.fase === 'fiato') { // finito il fiato: prova di Costituzione a ogni round, CD +1
    m.apnea.fase = 'prove'; m.durata = { tipo: 'libera' }; m.nome = 'Senza fiato';
    m.per = { kind: 'ts', ts: 'Costituzione', cd: A.cd, unita: 'round', ogni: 1, finisce: false, attesa: false, incr: true, prossimo: c.tempo.R };
    log(c, `${x.nome}: finisce il fiato, prova di Costituzione CD ${A.cd} a ogni round (+1 ogni round)`);
    dovuto(c, x, m, () => 0);
    return;
  }
  if (m.apnea.fase === 'annega') { togliDaElenco(c, x.elenco, m, null); muore(c, x, 'annegamento'); }
}
// esito dei TS dei pericoli (fumo, alta quota, apnea): true se il malus è stato già sistemato
function pericoloEsito(c, x, m, superato, rng) {
  if (m.apnea && m.apnea.fase === 'prove') {
    if (superato) return false;
    m.apnea.fase = 'annega'; m.per = null; m.nome = 'Annega'; m.durata = { tipo: 'round', fine: c.tempo.R + 2, n: 2 };
    nuovoMalus(c, x.chi, { tipo: 'condizione', nome: 'Privo di Sensi', durata: { tipo: 'libera' }, fonte: 'annegamento' });
    log(c, `${x.nome}: comincia ad annegare (1° round Privo di Sensi, 2° round resta Privo di Sensi, 3° round annega)`);
    return true;
  }
  if (m.fumo) {
    if (superato) { m.fumo.di_fila = 0; return false; }
    m.fumo.di_fila = (m.fumo.di_fila || 0) + 1;
    log(c, `${x.nome}: passa il round a tossire e soffocare`);
    if (m.fumo.di_fila >= pront().pericoli.fumo.di_fila) {
      m.fumo.di_fila = 0; const n = tira(pront().pericoli.fumo.danni, rng).totale;
      if (x.p) { x.p.stato.nonletali += n; log(c, `${x.nome}: soffoca per 2 round di fila, ${n} danni non letali (totale ${x.p.stato.nonletali})`); }
      else log(c, `${x.nome}: soffoca per 2 round di fila, ${n} danni non letali`);
    }
    return false;
  }
  if (m.quota && !superato) {
    const q = pront().pericoli.alta_quota.find(y => y.id === m.quota);
    if (q.effetto === 'Affaticato') nuovoMalus(c, x.chi, { tipo: 'condizione', nome: 'Affaticato', durata: { tipo: 'libera' }, fonte: 'alta quota' });
    else nuovoMalus(c, x.chi, { tipo: 'altro', nome: '1 danno a tutte le caratteristiche', durata: { tipo: 'libera' }, fonte: 'infermità d\'alta quota' });
  }
  return false;
}
// malus pronti dei pericoli (AC7-5)
function pericoloPronto(tipo) {
  const PE = pront().pericoli;
  if (tipo === 'fumo') return { tipo: 'altro', nome: 'Fumo', durata: { tipo: 'libera' }, fumo: { di_fila: 0 }, ts: { tipo: PE.fumo.ts, cd: PE.fumo.cd, ogni: 1, unita: 'round', finisce: false, incr: true }, fonte: 'fumo denso' };
  const q = PE.alta_quota.find(y => y.id === tipo); if (!q) throw new Error('pericolo sconosciuto');
  return { tipo: 'altro', nome: q.nome, durata: { tipo: 'libera' }, quota: q.id, ts: { tipo: q.ts, cd: q.cd, ogni: q.ore, unita: 'ore', finisce: false, incr: true }, fonte: 'alta quota' };
}

// ---- AC9 Riparare (Vol. 3): CD e tempi; artigiano PNG
function cdRiparare(tipo, chiave, stato) {
  const T = pront().riparare.tabella[tipo]; if (!T) throw new Error('tipo non valido');
  if (!['s', 'r'].includes(stato)) throw new Error('stato non valido');
  let riga;
  if (tipo === 'vari') { const v = Number(chiave); if (!(v > 0)) throw new Error('valore non valido'); riga = T.find(x => v <= x.fino); if (!riga) throw new Error('valore oltre la tabella (200.000 mo)'); }
  else { riga = T.find(x => x.voce === chiave); if (!riga) throw new Error('bonus non valido'); }
  return { cd: riga[stato], voce: riga.voce, minuti: pront().riparare.tempi[stato] };
}
function riparaOggetto(camp, meteo, rng, d) {
  const x = cdRiparare(d.tipo, d.chiave, d.stato);
  if (!Number.isInteger(d.totale)) throw new Error('risultato della prova mancante');
  const nome = String(d.nome || '').trim() || 'oggetto', ok = d.totale >= x.cd;
  const c = avanza(camp, x.minuti * ROUND_MIN, meteo, rng, `Riparare ${nome}`);
  log(c, `${nome} (${d.stato === 's' ? 'scheggiato' : 'rotto'}, ${x.voce}): Professione ${d.totale} su CD ${x.cd} — ${ok ? 'riparato' : 'peggiora di un grado (' + (d.stato === 's' ? 'rotto' : 'distrutto') + ')'}`);
  return { camp: c, riuscita: ok, cd: x.cd };
}
function artigiano(camp, rng, d) {
  const A = pront().riparare.artigiano;
  if (!(typeof d.valore === 'number' && d.valore > 0)) throw new Error('valore non valido');
  if (!['s', 'r'].includes(d.stato)) throw new Error('stato non valido');
  const mr = Math.max(A.minimo_mo * 100, Math.ceil(d.valore * 100 / A[d.stato])), c = clona(camp), nome = String(d.nome || '').trim() || 'oggetto';
  const ore = d.stato === 's' ? d4(rng) : 24, R = c.tempo.R + ore * ROUND_ORA;
  c.promemoria.push({ id: prossimoId(c, 'pr'), testo: `${nome}: l'artigiano lo riconsegna riparato`, R }); c.promemoria.sort((a, b) => a.R - b.R);
  log(c, `${nome} all'artigiano (${d.stato === 's' ? 'scheggiato' : 'rotto'}): ${moneta(mr)}, pronto ${formatoData(c, R)}`);
  return { camp: c, mr, R, ore };
}
function moneta(mr) { const mo = Math.floor(mr / 100), ma = Math.floor(mr % 100 / 10), r = mr % 10; return [mo ? mo + ' mo' : '', ma ? ma + ' ma' : '', r ? r + ' mr' : ''].filter(Boolean).join(' ') || '0 mr'; }

// ---- AC10 Locanda: servizi per PG, costo totale, pasti, bagno, compagnia; le stanze dopo il riposo; bevanda; stallaggio
const POSTI = { stanza_per_4_persone: 4, stanza_per_2_persone: 2, giro_di_bevute_per_quattro_persone: 4 };
// d: {servizi: {pgId: [id del servizio]}, bere: true}; restituisce {camp, mr, stanze: {pgId: id}}
function locanda(camp, rng, d) {
  const L = pront().locanda, c = clona(camp), servizi = d.servizi || {}, conta = {}, stanze = {};
  for (const [pid, el] of Object.entries(servizi)) { trova(c, pid); for (const s of el) { if (!L.find(x => x.id === s)) throw new Error('servizio sconosciuto'); conta[s] = (conta[s] || 0) + 1; } }
  for (const [pid, el] of Object.entries(servizi)) if (el.filter(s => L.find(x => x.id === s).app.stanza).length > 1) throw new Error(`${trova(c, pid).scheda.nome}: una stanza sola`);
  let mr = 0; for (const [s, n] of Object.entries(conta)) mr += L.find(x => x.id === s).mr * Math.ceil(n / (POSTI[s] || 1));
  const g = giornoDi(c.tempo.R), mezzanotte = (g + 1) * ROUND_GIORNO;
  for (const [pid, el] of Object.entries(servizi)) {
    const p = trova(c, pid);
    for (const s of el) {
      const x = L.find(y => y.id === s), a = x.app;
      if (a.stanza) { stanze[pid] = s; continue; }
      if (a.pasto) p.stato.pasto = { giorno: g, bere: d.bere !== false };
      if (a.mods) nuovoMalus(c, { pg: pid }, { tipo: a.mods.tempra < 0 ? 'altro' : 'bonus', nome: x.nome + (a.primo ? ` (${a.primo})` : ''), mods: a.mods, fonte: 'locanda',
        durata: a.fino === 'mezzanotte' ? { n: Math.max(1, Math.ceil((mezzanotte - c.tempo.R) / ROUND_MIN)), unita: 'minuti' } : { n: a.durata_ore, unita: 'ore' } }, rng);
      if (a.abilita_nome) { const lib = p.scheda.abilita_libere.map(z => z.nome.trim().toLowerCase()), ab = {}, altro = [];
        for (const [n, v] of Object.entries(a.abilita_nome)) { if (lib.includes(n.toLowerCase())) ab[n] = v; else altro.push(`+${v} ${n}`); }
        nuovoMalus(c, { pg: pid }, { tipo: 'bonus', nome: x.nome, mods: { abilita_nome: ab, altro: altro.join(', ') }, durata: { n: a.durata_giorni, unita: 'giorni' }, fonte: 'locanda' }, rng); }
    }
  }
  const nomi = Object.entries(servizi).filter(([, el]) => el.length).map(([pid, el]) => `${trova(c, pid).scheda.nome}: ${el.map(s => L.find(x => x.id === s).nome).join(', ')}`);
  if (nomi.length) log(c, `Locanda (${moneta(mr)}): ${nomi.join('; ')}` + (Object.values(servizi).some(el => el.some(s => L.find(x => x.id === s).app.pasto)) ? ` — il pasto vale come razione di oggi${d.bere !== false ? ' (anche da bere)' : ''}` : ''));
  return { camp: c, mr, stanze };
}
// stanze dopo il riposo (AC10-3): Dormitorio Fatica max −¼; Suite +1 per livello (3–10) su massimi e correnti; 24 ore
function stanzeLocanda(c, stanze, rng) {
  const L = pront().locanda;
  for (const [pid, s] of Object.entries(stanze)) {
    const p = trova(c, pid), x = L.find(y => y.id === s); if (!x) continue; const a = x.app;
    if (a.fatica_max_frazione) { const mx = massimi(c, p).fatica, n = Math.floor(mx / -a.fatica_max_frazione);
      if (n > 0) nuovoMalus(c, { pg: pid }, { tipo: 'altro', nome: x.nome, mods: { fatica_max: -n }, durata: { n: a.durata_ore, unita: 'ore' }, fonte: 'locanda' }, rng); }
    if (a.fatica_max_liv) { const n = Math.max(a.minimo, Math.min(a.massimo, p.scheda.livello * a.fatica_max_liv));
      nuovoMalus(c, { pg: pid }, { tipo: 'bonus', nome: 'Suite', mods: { fatica_max: n }, durata: { n: a.durata_ore, unita: 'ore' }, fonte: 'locanda' }, rng);
      p.stato.fatica = Math.min(massimi(c, p).fatica, p.stato.fatica + n); log(c, `${p.scheda.nome}: Suite, +${n} Punti Fatica massimi e correnti per 24 ore`); }
  }
}
function bevanda(camp, rng, d) {
  const a = pront().locanda.find(x => x.app.bevanda).app, p = trova(camp, d.pg);
  if (!(Number.isInteger(d.sorsi) && d.sorsi > 0) || !Number.isInteger(d.cos)) throw new Error('sorsi o bonus di Costituzione non validi');
  const soglia = a.sorsi_base + 2 * d.cos, c = clona(camp);
  log(c, `${p.scheda.nome}: ${d.sorsi} sorsi di bevanda alcolica forte (limite ${soglia})`);
  if (d.sorsi === soglia) nuovoMalus(c, { pg: p.id }, { tipo: 'condizione', nome: 'Barcollante', durata: { n: a.barcollante_ore, unita: 'ore' }, fonte: 'bevanda alcolica forte' }, rng);
  else if (d.sorsi > soglia) nuovoMalus(c, { pg: p.id }, { tipo: 'condizione', nome: 'Privo di Sensi', durata: { n: a.privo_ore, unita: 'ore' }, fonte: 'bevanda alcolica forte' }, rng);
  return { camp: c, soglia };
}
function stallaggio(camp, ids) {
  const c = clona(camp), an = compagnia(c).animali.filter(a => ids.includes(a.id)); if (!an.length) throw new Error('scegli gli animali');
  const g = giornoDi(c.tempo.R), S3 = pront().stalle.stallaggio;
  c.stallaggio = { giorno: g, ids: an.map(a => a.id) };
  log(c, `Stallaggio (${moneta(S3.mr * an.length)}): ${an.map(a => a.nome).join(', ')} — oggi non consumano foraggio né acqua`); return c;
}

// ================================================================== Build 4: finestra TV (sezione AD)
// AD1, AD2: nome sulla TV (nome per i giocatori, «×N» se l'impostazione è accesa)
function nomeTvDi(r, imp) { const base = r.nomeTv || r.nome; return r.n > 1 && (!imp || imp.tv_xn !== false) ? `${base} ×${r.n}` : base; }
// AD1, AD4: tutto ciò che la TV mostra (mai PF, malus, condizioni, tattiche, nomi veri)
// opz.meteo: carta del meteo chiesta dal GM («Sulla TV» nel pannello Meteo): tempo in vigore adesso e i suoi effetti
function cartaMeteoTV(camp, meteo) {
  let m = null; try { m = meteoCorrente(camp, meteo); } catch (e) { m = null; }
  if (!m) return null;
  const voci = m.ora && m.ora.length ? m.ora : m.voci;
  return { titolo: voci.join(' + '), effetti: effettiMeteo(meteo, voci).map(e => ({ nome: e.nome, testo: e.testo })),
    mare: m.mare ? `Mare ${m.mare.stato.toLowerCase()} · Nuotare CD ${m.mare.nuotare}` : null };
}
function statoTV(camp, meteo, oraReale, opz) {
  if (!camp) return { campagna: null, combattimento: false, data: null, meteo: null, vuota: true };
  const imp = { ...IMPOSTAZIONI, ...(camp.impostazioni || {}) }, cb = camp.combattimento;
  let met = null;
  if (imp.tv_meteo && meteo) { try { const m = meteoCorrente(camp, meteo); if (m) met = (m.ora && m.ora.length ? m.ora : m.voci).join(' + '); } catch (e) { met = null; } }
  const st = { campagna: camp.nome, combattimento: !!cb, data: imp.tv_ora ? formatoData(camp) : null, meteo: met, vuota: false,
    cartaMeteo: opz && opz.meteo && meteo ? cartaMeteoTV(camp, meteo) : null };
  st.contatori = contatoriTVSchermo(camp); st.altri = Math.max(0, (camp.contatori_tv || []).length - st.contatori.length); // AH
  if (!cb) { st.vuota = !st.data && !st.meteo && !st.cartaMeteo && !st.contatori.length; return st; }
  const n = cb.ordine.length, visibile = r => r && !r.nascosta && !(r.stato === 'fuori' && imp.tv_fuori === 'tolte');
  const agibile = r => visibile(r) && r.stato !== 'fuori';
  const tipo = r => r.tipo === 'pg' ? 'pg' : r.alleato ? 'alleato' : 'nemico';
  // chi agisce: il corrente o, se è nascosto, il prossimo visibile (il turno nascosto non si vede)
  let k0 = -1;
  for (let k = 0; k < n; k++) { const i = (cb.turno + k) % n; if (agibile(cb.righe[cb.ordine[i]])) { k0 = i; break; } }
  const anticipato = k0 >= 0 && k0 !== cb.turno;
  const round = cb.round + (k0 >= 0 && k0 < cb.turno ? 1 : 0);
  st.round = round; st.ordine = []; st.agisce = null;
  if (k0 >= 0) {
    let prossimi = 0;
    for (let k = 0; k < n; k++) {
      const i = (k0 + k) % n, r = cb.righe[cb.ordine[i]];
      if (k > 0 && i === 0) st.ordine.push({ separatore: true, round: round + 1 });
      if (!visibile(r)) continue;
      let livello = 'resto';
      if (k === 0) livello = 'agisce'; else if (r.stato !== 'fuori' && prossimi < 2) { livello = 'prossimo'; prossimi++; }
      const v = { nome: nomeTvDi(r, imp), tipo: tipo(r), fuori: r.stato === 'fuori', livello };
      st.ordine.push(v); if (k === 0) st.agisce = v;
    }
  } else for (const id of cb.ordine) { const r = cb.righe[id]; if (visibile(r)) st.ordine.push({ nome: nomeTvDi(r, imp), tipo: tipo(r), fuori: r.stato === 'fuori', livello: 'resto' }); }
  st.attesa = cb.attesa.map(id => cb.righe[id]).filter(agibile).map(r => nomeTvDi(r, imp));
  st.timer = null;
  if (imp.timer && imp.timer_tv && cb.timer && st.agisce && st.agisce.tipo !== 'nemico') {
    if (anticipato) st.timer = { testo: '0:00', oltre: false, pausa: false };
    else { const L = timerLetture(cb, oraReale || 0); st.timer = { testo: mmss(L.turno), oltre: imp.soglia_timer > 0 && L.turno > imp.soglia_timer * 1000, pausa: L.inPausa }; }
  }
  return st;
}
// AD1, AD3: la finestra è visibile? (manuale = F9 o menu fino al prossimo evento automatico; null = automatico)
function tvVisibile(st, camp, manuale) {
  if (manuale === true || manuale === false) return manuale;
  if (!st || !camp) return false;
  if (st.combattimento) return true;
  const imp = { ...IMPOSTAZIONI, ...(camp.impostazioni || {}) };
  return !imp.tv_solo_combattimento && !st.vuota;
}
// AD3: F10 attivo solo con l'impostazione accesa e un combattimento in corso
function f10Attivo(camp) { return !!(camp && camp.combattimento && camp.impostazioni && camp.impostazioni.f10); }

// ================================================================== Build 5a (sezione AG del design doc v21)
// ------------------------------------------------------------------ AG1-A/B: PG con più classi, Rifiatare per dado
// DV dai 34 manuali singoli correnti (letti l'08/11/2026)
const DV_CLASSI = { Alchimista: 8, Ammazzamostri: 12, Arcanista: 6, Barbaro: 12, Bardo: 8, Berserker: 12, Cavaliere: 10, Convocatore: 8, 'Custode grigio': 8,
  Dominatore: 8, Druido: 8, Erudito: 8, Fattucchiere: 6, 'Guardia nera': 10, Guerriero: 10, Inquisitore: 8, Intrepido: 10, Inventore: 8, Ladro: 8, Magus: 8,
  Malefactor: 8, Marzialista: 10, Morfico: 10, Necrarca: 6, Nobile: 8, Oracolo: 8, Paladino: 10, Pistolero: 10, Purificatore: 8, Ranger: 10, Ritualista: 8,
  Sacerdote: 8, Sigillatore: 8, Stregone: 6 };
const DADI_DV = [4, 6, 8, 10, 12];
function dvClasse(nome) { const k = Object.keys(DV_CLASSI).find(x => x.toLowerCase() === String(nome || '').trim().toLowerCase()); return k ? DV_CLASSI[k] : null; }
// campagne salvate: «Ladro 7» → una riga con il livello e il dado del Rifiatare di prima (AG1-B)
function classiDaTesto(s) {
  const nome = String(s.classe || '').replace(/\s*\d+\s*°?\s*$/, '').trim();
  return [{ classe: nome, archetipo: '', livello: Number.isInteger(s.livello) && s.livello >= 1 ? s.livello : 1, dv: DADI_DV.includes(s.rif_tipo) ? s.rif_tipo : 8 }];
}
function testoClassi(classi) { return (classi || []).map(k => `${k.classe || 'Classe'}${k.archetipo ? ` (${k.archetipo})` : ''} ${k.livello}`).join(' / '); }
function riserveMax(s) { const o = {}; for (const k of s.classi || []) if (Number.isInteger(k.livello) && k.livello > 0) o[k.dv] = (o[k.dv] || 0) + k.livello; return o; }
// classi → livello (somma), testo della classe, dadi del Rifiatare; i campi vecchi restano allineati per chi li legge ancora
function sincronizzaClassi(s) {
  if (!Array.isArray(s.classi) || !s.classi.length) s.classi = classiDaTesto(s);
  s.classi = s.classi.map(k => ({ classe: String(k.classe || '').trim(), archetipo: String(k.archetipo || '').trim(), livello: k.livello, dv: k.dv }));
  s.livello = s.classi.reduce((a, k) => a + (Number.isInteger(k.livello) ? k.livello : 0), 0);
  s.classe = testoClassi(s.classi); s.rif_dadi = s.livello;
  const pd = riserveMax(s), tipi = Object.keys(pd).map(Number).sort((a, b) => pd[b] - pd[a] || b - a);
  s.rif_tipo = tipi[0] || 8;
  return s;
}
function erroriClassi(classi) {
  const err = [];
  if (!Array.isArray(classi) || !classi.length) return ['serve almeno una classe'];
  classi.forEach((k, i) => { const n = classi.length > 1 ? ` (riga ${i + 1})` : '';
    if (!(Number.isInteger(k.livello) && k.livello >= 1 && k.livello <= 20)) err.push('livello della classe non valido' + n);
    if (!DADI_DV.includes(k.dv)) err.push('DV della classe non valido' + n); });
  return err;
}
const sommaRif = o => Object.values(o || {}).reduce((a, b) => a + b, 0);
// riserva corrente per tipo di dado; quella vecchia (un numero) si divide dai dadi più grandi
function riservaRif(p) {
  const st = p.stato, mx = riserveMax(p.scheda);
  if (!st.rif || typeof st.rif !== 'object') {
    let resto = Number.isInteger(st.rif_riserva) ? st.rif_riserva : sommaRif(mx); st.rif = {};
    for (const dv of Object.keys(mx).map(Number).sort((a, b) => b - a)) { const k = Math.min(mx[dv], Math.max(0, resto)); st.rif[dv] = k; resto -= k; }
  }
  for (const dv of Object.keys(st.rif)) if (!mx[dv]) delete st.rif[dv];
  for (const dv of Object.keys(mx)) st.rif[dv] = Math.max(0, Math.min(mx[dv], st.rif[dv] || 0));
  st.rif_riserva = sommaRif(st.rif);
  return st.rif;
}
function riservaPiena(p) { p.stato.rif = { ...riserveMax(p.scheda) }; p.stato.rif_riserva = sommaRif(p.stato.rif); }
// «Rifiatare 4/5 d8 · 2/2 d10»
function testoRiserva(p) {
  const mx = riserveMax(p.scheda), st = riservaRif(clona(p));
  return Object.keys(mx).map(Number).sort((a, b) => a - b).map(dv => `${st[dv] || 0}/${mx[dv]} d${dv}`).join(' · ');
}
// scelta automatica: i dadi più grandi prima
function sceltaRifiatare(p, n) {
  const st = riservaRif(clona(p)), o = {}; let resto = n;
  for (const dv of Object.keys(st).map(Number).sort((a, b) => b - a)) { const k = Math.min(st[dv], resto); if (k) o[dv] = k; resto -= k; }
  return o;
}

// ------------------------------------------------------------------ AG1-C/D: contatori personalizzati (PG e compagnia), anche a tempo
const UNITA_CONT = { round: 1, minuti: ROUND_MIN, ore: ROUND_ORA, giorni: ROUND_GIORNO };
const NOMI_UNITA = { round: ['round', 'round'], minuti: ['minuto', 'minuti'], ore: ['ora', 'ore'], giorni: ['giorno', 'giorni'] };
const RICARICHE = { mano: 'a mano', riposo: 'riposo 8 ore', alba: 'ogni giorno all\'alba', combattimento: 'fine del combattimento' };
function contatoriDi(c, chi) { if (!chi) return c.contatori || (c.contatori = []); const p = trova(c, chi); return p.contatori || (p.contatori = []); }
function nomeContatore(c, chi, x) { return (chi ? trova(c, chi).scheda.nome + ': ' : '') + x.nome; }
function descriviTempoCont(t) {
  if (!t) return '';
  const u = NOMI_UNITA[t.unita] || [t.unita, t.unita];
  return `${t.dir < 0 ? '−' : '+'}${t.n} ogni ${t.ogni === 1 ? u[0] : t.ogni + ' ' + u[1]}${t.pausa ? ' (in pausa)' : ''}`;
}
function salvaContatore(camp, chi, def) {
  const c = clona(camp), L = contatoriDi(c, chi), vecchio = def.id ? L.find(x => x.id === def.id) : null;
  if (def.id && !vecchio) throw new Error('contatore non trovato');
  const nome = String(def.nome || '').trim(); if (!nome) throw new Error('nome del contatore mancante');
  const valore = def.valore === undefined ? (vecchio ? vecchio.valore : 0) : def.valore;
  const max = def.max === '' || def.max === undefined || def.max === null ? null : def.max;
  if (!(Number.isInteger(valore) && valore >= 0)) throw new Error('valore del contatore non valido');
  if (max !== null && !(Number.isInteger(max) && max >= 0)) throw new Error('massimo del contatore non valido');
  const ricarica = def.ricarica || 'mano'; if (!RICARICHE[ricarica]) throw new Error('ricarica non valida');
  let tempo = null;
  if (def.tempo) {
    const t = def.tempo;
    if (![1, -1].includes(t.dir)) throw new Error('direzione del contatore non valida');
    if (!(Number.isInteger(t.n) && t.n >= 1)) throw new Error('quantità per intervallo non valida');
    if (!(Number.isInteger(t.ogni) && t.ogni >= 1)) throw new Error('intervallo non valido');
    if (!UNITA_CONT[t.unita]) throw new Error('unità dell\'intervallo non valida');
    const vt = vecchio && vecchio.tempo, uguale = vt && vt.ogni === t.ogni && vt.unita === t.unita;
    tempo = { dir: t.dir, n: t.n, ogni: t.ogni, unita: t.unita, pausa: !!t.pausa, rif: uguale && !vt.pausa ? vt.rif : c.tempo.R };
  }
  const x = { id: vecchio ? vecchio.id : prossimoId(c, 'k'), nome, valore: max !== null ? Math.min(valore, max) : valore, max,
    iniziale: vecchio && def.iniziale === undefined ? vecchio.iniziale : (Number.isInteger(def.iniziale) ? def.iniziale : valore), ricarica, tempo, finito: false };
  if (vecchio) L[L.indexOf(vecchio)] = x; else { L.push(x); log(c, `Contatore nuovo: ${nomeContatore(c, chi, x)} ${x.valore}${max !== null ? '/' + max : ''}`); }
  return c;
}
function eliminaContatore(camp, chi, id) { const c = clona(camp), L = contatoriDi(c, chi), i = L.findIndex(x => x.id === id); if (i < 0) throw new Error('contatore non trovato'); L.splice(i, 1); return c; }
function limitaCont(x, v) { return Math.max(0, x.max !== null ? Math.min(x.max, v) : v); }
function cambiaContatore(camp, chi, id, a) {
  const c = clona(camp), x = contatoriDi(c, chi).find(y => y.id === id); if (!x) throw new Error('contatore non trovato');
  const v = a.valore !== undefined ? a.valore : x.valore + (a.delta || 0);
  if (!Number.isInteger(v)) throw new Error('valore non valido');
  x.valore = limitaCont(x, v); x.finito = false; return c;
}
function ricaricaUno(c, chi, x, motivo) {
  const v = x.max !== null ? x.max : x.iniziale; x.valore = v; x.finito = false;
  log(c, `${nomeContatore(c, chi, x)}: ricaricato a ${v}${motivo ? ` (${motivo})` : ''}`);
}
function ricaricaContatore(camp, chi, id) { const c = clona(camp), x = contatoriDi(c, chi).find(y => y.id === id); if (!x) throw new Error('contatore non trovato'); ricaricaUno(c, chi, x, 'a mano'); return c; }
function pausaContatore(camp, chi, id, pausa) {
  const c = clona(camp), x = contatoriDi(c, chi).find(y => y.id === id); if (!x || !x.tempo) throw new Error('contatore a tempo non trovato');
  x.tempo.pausa = !!pausa; if (!pausa) x.tempo.rif = c.tempo.R; return c;
}
// ricarica automatica: quando = 'riposo' | 'alba' | 'combattimento'; ids = PG che riposano (la compagnia si ricarica a ogni riposo)
function ricaricaContatori(c, quando, ids) {
  for (const x of c.contatori || []) if (x.ricarica === quando) ricaricaUno(c, null, x, RICARICHE[quando]);
  for (const p of c.pg) { if (ids && !ids.includes(p.id)) continue; for (const x of p.contatori || []) if (x.ricarica === quando) ricaricaUno(c, p.id, x, RICARICHE[quando]); }
}
// contatori a tempo e ricarica all'alba fra due istanti (chiamata da avanza)
function contatoriTempo(c, da, a) {
  if (a <= da) return;
  const albe = Math.floor((a - ALBA * ROUND_ORA) / ROUND_GIORNO) - Math.floor((da - ALBA * ROUND_ORA) / ROUND_GIORNO);
  if (albe > 0) ricaricaContatori(c, 'alba');
  const tutti = [...(c.contatori || []).map(x => [null, x]), ...c.pg.flatMap(p => (p.contatori || []).map(x => [p.id, x]))];
  for (const [chi, x] of tutti) {
    const t = x.tempo; if (!t || t.pausa) continue;
    const I = t.ogni * UNITA_CONT[t.unita], k = Math.floor((a - t.rif) / I) - Math.floor((da - t.rif) / I);
    if (k <= 0) continue;
    const prima = x.valore; x.valore = limitaCont(x, x.valore + t.dir * t.n * k);
    const fine = t.dir < 0 ? x.valore === 0 : (x.max !== null && x.valore === x.max);
    if (fine && !x.finito && (prima !== x.valore || k > 0)) {
      x.finito = true;
      c.coda.push({ id: prossimoId(c, 'q'), R: a, tipo: 'contatore', testo: `${nomeContatore(c, chi, x)}: ${t.dir < 0 ? 'finito (0)' : `al massimo (${x.max})`}.` });
      log(c, `${nomeContatore(c, chi, x)}: ${t.dir < 0 ? 'finito' : 'al massimo'}`);
    }
  }
}

// ------------------------------------------------------------------ AG2: bestiario (tipi, sottotipi, Ambiente, etichette automatiche, ordine)
const TIPI_MOSTRO = ['Aberrazione', 'Animale', 'Bestia magica', 'Costrutto', 'Drago', 'Esterno', 'Folletto', 'Melma', 'Non morto', 'Parassita', 'Umanoide', 'Umanoide mostruoso', 'Vegetale'];
const TAGLIE_RE = '(?:Piccolissim|Minuscol|Minut|Piccol|Medi|Grand|Enorm|Mastodontic|Colossal)[oaie]?(?:\\s+speciale)?';
function tipoDi(s) {
  const r = String(s.razza_riga || '').toLowerCase();
  const ord = [...TIPI_MOSTRO].sort((a, b) => b.length - a.length);
  let best = null;
  for (const t of ord) { const i = r.search(new RegExp('(^|[^\\p{L}])' + t.toLowerCase() + '(?![\\p{L}])', 'u')); if (i >= 0 && (best === null || i < best.i)) best = { t, i }; }
  return best ? best.t : '';
}
function sottotipiDi(s) {
  const t = tipoDi(s); if (!t) return [];
  const m = String(s.razza_riga || '').match(new RegExp(t + `(?:\\s+${TAGLIE_RE})?\\s*\\(([^)]*)\\)`, 'iu'));
  return m ? m[1].split(/\s*[,;]\s*/).map(x => x.trim()).filter(x => x && !/^\d/.test(x)) : [];
}
function luoghiAmbiente(s) { return String(s.ambiente || '').split(/\s*;\s*/).map(x => x.trim().replace(/\.$/, '')).filter(Boolean); }
function etichetteAuto(s) {
  const out = [], visto = new Set(), metti = x => { const k = x.toLowerCase(); if (x && !visto.has(k)) { visto.add(k); out.push(x); } };
  const t = tipoDi(s); if (t) metti(t);
  sottotipiDi(s).forEach(metti); luoghiAmbiente(s).forEach(metti);
  return out;
}
// manuali che ripetono un'automatica non si contano due volte
function tutteEtichette(s) { const a = etichetteAuto(s), k = new Set(a.map(x => x.toLowerCase())); return [...a, ...(s.etichette || []).filter(x => !k.has(String(x).toLowerCase()))]; }
const gsNumero = s => { const g = String(s.gs || '').trim(); return /\//.test(g) ? 1 / +g.split('/')[1] : g === '' || isNaN(+g) ? null : +g; };
function ordinaSchede(lista, ordine) {
  const nome = (a, b) => String(a.nome).localeCompare(String(b.nome), 'it');
  const gs = (a, b, dir) => { const x = gsNumero(a), y = gsNumero(b); if (x === null && y === null) return nome(a, b); if (x === null) return 1; if (y === null) return -1; return (x - y) * dir || nome(a, b); };
  const f = ordine === 'nome_desc' ? (a, b) => -nome(a, b) : ordine === 'gs' ? (a, b) => gs(a, b, 1) : ordine === 'gs_desc' ? (a, b) => gs(a, b, -1) : nome;
  return [...lista].sort((a, b) => (b.preferito ? 1 : 0) - (a.preferito ? 1 : 0) || f(a, b));
}
// conteggi per i menu dei filtri (AG2-C)
function contaTipi(lista) { const o = Object.fromEntries(TIPI_MOSTRO.map(t => [t, 0])); for (const s of lista) { const t = tipoDi(s); if (t) o[t]++; } return o; }
function contaEtichette(lista) {
  const o = new Map();
  for (const s of lista) for (const e of tutteEtichette(s)) { const k = e.toLowerCase(), v = o.get(k) || { nome: e, n: 0 }; v.n++; o.set(k, v); }
  return [...o.values()].sort((a, b) => a.nome.localeCompare(b.nome, 'it'));
}


// ================================================================== Build 5b: incontri (sezione AG3 del design doc)
function ricompenseVuote() { return { xp_extra: [], tesoro: null, testo: '' }; }
// incontri salvati: il vecchio «tesoro» (testo) passa nelle note del 💰 (AG3-B)
function migraIncontro(inc) {
  if (inc.descrizione === undefined) inc.descrizione = '';
  if (!Array.isArray(inc.contatori_tv)) inc.contatori_tv = []; // AH
  if (!inc.ricompense) inc.ricompense = ricompenseVuote();
  if (inc.tesoro) { if (!inc.ricompense.tesoro) inc.ricompense.tesoro = { livello: '', quantita: '', dove: '', note: '' };
    inc.ricompense.tesoro.note = [inc.ricompense.tesoro.note, inc.tesoro].filter(Boolean).join('\n'); inc.tesoro = ''; }
  return inc;
}
function xpExtra(inc) { return ((inc.ricompense && inc.ricompense.xp_extra) || []).reduce((a, r) => a + (Number.isFinite(+r.xp) ? +r.xp : 0), 0); }
function controllaRicompense(r) {
  for (const x of r.xp_extra || []) if (!(Number.isInteger(x.xp) && x.xp >= 0)) throw new Error('ricompense: XP in più non validi');
}
// AG3-D: ordine degli incontri (manuale o alfabetico)
const cartellaDi = i => (i.atto || '') + '\u0001' + (i.capitolo || '');
function impostaOrdineIncontri(camp, modo) {
  if (!['manuale', 'alfabetico'].includes(modo)) throw new Error('ordine non valido');
  const c = clona(camp);
  if (modo === 'manuale' && c.ordine_incontri === 'alfabetico') { // si parte dall'ordine alfabetico
    const per = new Map(); for (const i of c.incontri) { const k = cartellaDi(i); if (!per.has(k)) per.set(k, []); per.get(k).push(i); }
    for (const L of per.values()) L.sort((a, b) => ordineNat(a.titolo, b.titolo));
    const usati = new Map([...per.keys()].map(k => [k, 0]));
    c.incontri = c.incontri.map(i => { const k = cartellaDi(i), j = usati.get(k); usati.set(k, j + 1); return per.get(k)[j]; });
  }
  c.ordine_incontri = modo; return c;
}
// sposta un incontro nella sua cartella: dir = -1 / +1, oppure {prima: id} (trascinamento)
function spostaIncontro(camp, id, dir) {
  const c = clona(camp), L = c.incontri, i = L.findIndex(x => x.id === id); if (i < 0) throw new Error('incontro non trovato');
  if (c.ordine_incontri === 'alfabetico') throw new Error('con l\'ordine alfabetico gli incontri non si spostano a mano');
  const k = cartellaDi(L[i]);
  if (typeof dir === 'object' && dir) {
    if (dir.prima === id) return c;
    const x = L.splice(i, 1)[0]; let j = dir.prima ? L.findIndex(y => y.id === dir.prima) : -1;
    if (j < 0 || cartellaDi(L[j]) !== k) { // in fondo alla cartella
      j = -1; L.forEach((y, n) => { if (cartellaDi(y) === k) j = n; }); L.splice(j + 1, 0, x);
    } else L.splice(j, 0, x);
    return c;
  }
  let j = i + dir; while (j >= 0 && j < L.length && cartellaDi(L[j]) !== k) j += dir;
  if (j < 0 || j >= L.length) return c;
  [L[i], L[j]] = [L[j], L[i]]; return c;
}

// AG3-C: «Copia come testo» dell'incontro
function testoTesoro(t) { return t ? [t.livello ? 'Livello di riferimento: ' + t.livello : '', t.quantita ? 'Quantità: ' + t.quantita : '', t.dove ? 'Dove: ' + t.dove : '', t.note ? 'Note: ' + t.note.replace(/\n/g, ' ') : ''].filter(Boolean).join(' · ') : ''; }
function testoIncontro(inc, schedaDi, opz = {}) {
  const L = [`INCONTRO — ${inc.titolo}`], dove = [inc.atto ? 'Atto: ' + inc.atto : '', inc.capitolo ? 'Capitolo: ' + inc.capitolo : '', inc.luogo ? 'Luogo: ' + inc.luogo : ''].filter(Boolean);
  if (dove.length) L.push(dove.join(' · '));
  if (inc.descrizione) L.push('', '📖 DESCRIZIONE', inc.descrizione);
  if (inc.note) L.push('', 'NOTE', inc.note);
  if (inc.partecipanti.length) {
    L.push('', 'PARTECIPANTI');
    for (const p of inc.partecipanti) { const s = p.rif ? schedaDi(p.rif) : null;
      L.push(`- ${p.nome} (×${p.n})` + [s && s.gs !== '' ? `GS ${s.gs}` : '', p.modo === 'singolo' && p.n > 1 ? 'iniziativa per singolo' : '', p.nascosto ? 'nascosto all\'inizio' : '', p.imp ? 'impreparato' : '', p.nomeTv ? 'TV: ' + p.nomeTv : '', p.nota || ''].filter(Boolean).map(x => ' · ' + x).join('')); }
  }
  if (inc.promemoria.length) { L.push('', 'PROMEMORIA'); for (const p of inc.promemoria) L.push(`Round ${p.round}: ${p.testo}`); }
  if ((inc.contatori_tv || []).length) { L.push('', 'CONTATORI TV'); for (const k of inc.contatori_tv) L.push(rigaCTV(k)); }
  const r = inc.ricompense || ricompenseVuote(), xp = schedaDi ? xpIncontro(inc, schedaDi).totale : 0;
  if (xp || r.xp_extra.length || r.tesoro || r.testo) {
    L.push('', '💰 RICOMPENSE');
    if (xp || r.xp_extra.length) L.push('XP: ' + [xp ? `${migliaia(xp)} (nemici)` : '', ...r.xp_extra.map(x => `+${migliaia(x.xp)} ${x.motivo || ''}`.trim())].filter(Boolean).join(' · '));
    if (r.tesoro) L.push('💰 TESORO — da generare · ' + testoTesoro(r.tesoro));
    if (r.testo) L.push(r.testo);
  }
  if (opz.statblock && schedaDi) {
    const visti = new Set();
    for (const p of inc.partecipanti) { const s = p.rif ? schedaDi(p.rif) : null; if (!s || visti.has(s.id)) continue; visti.add(s.id); L.push('', testoStatBlock(s, { xp: true })); }
  }
  return L.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

// AG3-C: «Incolla incontro» — riconosce titolo, sezioni, partecipanti e stat block
const SEZ_INC = [
  ['descrizione', /^(?:📖\s*)?(?:DESCRIZIONE|AMBIENTE|TESTO DA LEGGERE)\b(?:\s*[—–:-].*)?$/i],
  ['note', /^(?:⚠️?\s*)?(?:NOTA PER IL GM|NOTA DEL GM|NOTA GM|NOTE DEL GM|NOTE)\s*:?$/i],
  ['partecipanti', /^(?:PARTECIPANTI|NEMICI)\s*:?$/i],
  ['promemoria', /^PROMEMORIA(?: PER ROUND)?\s*:?$/i],
  ['contatori_tv', /^CONTATORI(?: TV| SULLA TV)\s*:?$/i],
  ['ricompense', /^(?:💰\s*)?RICOMPENS[EA]\b.*$/i],
  ['altro', /^(SVOLGIMENTO|SOLUZIONI ALTERNATIVE|RINFORZI|BOSS|FASI|CONDIZIONI DI VITTORIA)\b.*$/i],
];
const sezIncDi = r => { for (const [k, re] of SEZ_INC) if (re.test(r)) return k; return null; };
const RE_PARTE = /^(?:[-•]\s*)?(.+?)\s*\(\s*[x×]\s*(\d+)\s*([^)]*)\)\s*(.*?)\s*:?\s*$/i;
const normNome = x => String(x || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
function leggiIncontro(testo, trova) {
  const righe = String(testo || '').replace(/\r\n?/g, '\n').replace(/ /g, ' ').split('\n');
  const inc = { ...incontroVuoto(), descrizione: '', ricompense: ricompenseVuote() }, avvisi = [];
  // stat block: righe che appartengono ai blocchi
  const blocchi = leggiStatBlock(testo), inBlocco = new Array(righe.length).fill(false);
  const inizi = righe.map((r, i) => eTestata(r) ? i : -1).filter(i => i >= 0);
  inizi.forEach((i, j) => { const fine = j + 1 < inizi.length ? inizi[j + 1] : righe.length;
    for (let k = i; k < fine; k++) { const t = righe[k].trim(); if (k > i && (FINE_BLOCCO.test(t) || TITOLO_DESC.test(t) || (sezIncDi(t) && !/^NOTE$/i.test(t) && !/^Ambiente\s*:/i.test(t)) || RE_PARTE.test(t))) break; inBlocco[k] = true; } });
  let sez = null, titolo = '', altroTit = '';
  const parti = [], agg = (k, x) => { inc[k] = inc[k] ? inc[k] + '\n' + x : x; };
  for (let i = 0; i < righe.length; i++) {
    if (inBlocco[i]) continue;
    const t = righe[i].trim(); if (!t) continue;
    if (!titolo) { titolo = t.replace(/^INCONTRO\s*[—–:-]\s*/i, ''); continue; }
    let m;
    if ((m = t.match(/^(Atto|Capitolo|Luogo)\s*:/i)) && !sez) { for (const pz of t.split(/\s*·\s*/)) { const mm = pz.match(/^(Atto|Capitolo|Luogo)\s*:\s*(.*)$/i); if (mm) inc[mm[1].toLowerCase()] = mm[2].trim(); } continue; }
    const sz = sezIncDi(t);
    if (sz) { sez = sz; if (sz === 'altro') { altroTit = t.replace(/\s*:$/, ''); agg('note', `**${altroTit}**`); } continue; }
    if ((m = t.match(/^Round\s+(\d+)\s*[:.—–-]\s*(.+)$/i)) && (sez === 'promemoria' || sez === null)) { inc.promemoria.push({ round: +m[1], testo: m[2].trim() }); continue; }
    if ((m = t.match(RE_PARTE)) && (sez === 'partecipanti' || sez === null || sez === 'note' || sez === 'altro')) {
      const extra = [m[3].replace(/^[,;]\s*/, ''), m[4].replace(/^[·:,]\s*/, '')].filter(Boolean).join(' ').trim();
      parti.push({ nome: m[1].replace(/^[-•]\s*/, '').trim(), n: +m[2], nota: extra, riga: i }); continue; }
    if (sez === 'partecipanti' && (m = t.match(/^[-•]\s*(.+?)(?:\s*[×x]\s*(\d+))?(?:\s*·\s*(.*))?$/))) { parti.push({ nome: m[1].trim(), n: m[2] ? +m[2] : 1, nota: m[3] || '', riga: i }); continue; }
    if (sez === 'ricompense') {
      if (/^💰\s*TESORO/i.test(t)) { inc.ricompense.tesoro = leggiTesoroRiga(t); continue; }
      let resto = t;
      if (/^XP\s*:/i.test(t)) { // le righe «+N motivo» diventano XP in più; il resto resta nel testo
        const pezzi = t.replace(/^XP\s*:\s*/i, '').split(/\s*·\s*/), tenuti = [];
        for (const pz of pezzi) { const mm = pz.match(/^\+\s*([\d.]+)\s*(?:XP\s*)?(?:❓\s*)?(.*)$/i);
          if (mm) inc.ricompense.xp_extra.push({ xp: +mm[1].replace(/\./g, ''), motivo: mm[2].trim() }); else if (!/\(nemici\)\s*$/i.test(pz)) tenuti.push(pz); }
        resto = tenuti.length ? 'XP: ' + tenuti.join(' · ') : '';
      }
      if (resto) inc.ricompense.testo = inc.ricompense.testo ? inc.ricompense.testo + '\n' + resto : resto;
      continue;
    }
    if (sez === 'descrizione') { agg('descrizione', t); continue; }
    if (sez === 'promemoria') continue;
    if (sez === 'contatori_tv') { const k = leggiRigaCTV(t); if (k) inc.contatori_tv.push(k); else avvisi.push(`Contatore TV non riconosciuto: «${t}»`); continue; }
    agg('note', t); // note, sezioni senza campo, testo libero
  }
  inc.titolo = titolo;
  for (const bl of blocchi) bl.scheda.descrizione_estesa = ''; // il testo prima del blocco qui è dell'incontro, non della scheda
  // partecipanti: una riga «Nome (×N):» subito prima di uno stat block prende quel blocco
  const usati = new Set(), out = [];
  const bloccoDopo = riga => blocchi.findIndex((b, j) => !usati.has(j) && b.riga - 1 > riga && righe.slice(riga + 1, b.riga - 1).every(r => !r.trim() || TITOLO_DESC.test(r.trim()) || !sezIncDi(r.trim())) && b.riga - 1 - riga <= 3);
  for (const p of parti) {
    let j = bloccoDopo(p.riga);
    if (j < 0) j = blocchi.findIndex((b, k) => !usati.has(k) && normNome(b.scheda.nome) === normNome(p.nome));
    if (j >= 0) usati.add(j);
    out.push({ nome: j >= 0 ? blocchi[j].scheda.nome : p.nome, n: p.n, nota: p.nota, blocco: j >= 0 ? blocchi[j] : null });
  }
  blocchi.forEach((b, j) => { if (!usati.has(j)) out.push({ nome: b.scheda.nome, n: b.scheda.n_suggerito > 1 ? b.scheda.n_suggerito : 1, nota: '', blocco: b }); });
  // schede: stesso nome nel bestiario → quella; altrimenti nuova dallo stat block
  const voci = out.map(p => {
    const trovata = trova ? trova(p.nome) : null, s = p.blocco ? p.blocco.scheda : null;
    let stato = trovata ? 'trovata' : s ? 'nuova' : 'manca', diverso = false;
    if (trovata && s) diverso = testoStatBlock({ ...trovata.scheda, descrizione_estesa: '' }, { xp: true }) !== testoStatBlock({ ...s, descrizione_estesa: '' }, { xp: true });
    const dest = s && (s.ambiente || s.tipo_scheda === 'mostro_pf1' || /·\s*Mostro\b|—\s*Mostro\b/i.test(righe[p.blocco.riga - 1] || '')) ? 'mostro' : 'png';
    return { nome: p.nome, n: p.n, nota: p.nota, stato, rif: trovata ? trovata.rif : null, scheda: s, diverso, dest, scelta: diverso ? 'usa' : '' };
  });
  if (!inc.titolo) avvisi.push('titolo non trovato');
  return { incontro: inc, voci, avvisi };
}

// ------------------------------------------------------------------ AG4 eventi casuali (Build 5c)
const TIPI_EVENTO = [
  { id: 'sociale', icona: '🗣', nome: 'Incontro PNG' }, { id: 'ostacolo', icona: '🧱', nome: 'Ostacolo' }, { id: 'pericolo', icona: '🌿', nome: 'Pericolo naturale' },
  { id: 'scoperta', icona: '🔍', nome: 'Scoperta' }, { id: 'combattimento', icona: '⚔', nome: 'Combattimento' }, { id: 'libero', icona: '🎲', nome: 'A discrezione' }];
const DADI_EVENTI = [4, 6, 8, 10, 12, 20, 100];
const iconaTipo = t => (TIPI_EVENTO.find(x => x.id === t) || { icona: '' }).icona;
const nomeDado = f => f === 100 ? 'd%' : 'd' + f;
const fmtNum = (n, f) => f === 100 ? (n === 100 ? '00' : String(n).padStart(2, '0')) : String(n);
function tipoDaTesto(t) {
  const s = String(t || '');
  if (/🗣|social|\bPNG\b/i.test(s)) return 'sociale';
  if (/🧱|ostacol/i.test(s)) return 'ostacolo';
  if (/🌿|pericol/i.test(s)) return 'pericolo';
  if (/🔍|scopert/i.test(s)) return 'scoperta';
  if (/⚔|combatt/i.test(s)) return 'combattimento';
  if (/🎲|discrezion|liber/i.test(s)) return 'libero';
  return '';
}
const CAMPI_PROFILO = [
  ['nome', 'Nome'], ['titolo', 'Titolo o soprannome'], ['ruolo', 'Ruolo'], ['allineamento', 'Allineamento'], ['razza', 'Razza'],
  ['gancio', 'Gancio visivo'], ['aspetto', 'Aspetto'], ['voce', 'Voce e modo di muoversi'],
  ['bisogno', 'Bisogno profondo'], ['paura', 'Paura principale'], ['umore', 'Stato d\'animo'],
  ['aggettivi', 'Tre aggettivi'], ['tic', 'Tic verbale'], ['frase', 'Frase d\'apertura'], ['pressione', 'Sotto pressione'],
  ['obiettivo', 'Obiettivo'], ['metodo', 'Metodo'], ['leva', 'Leva'], ['limite', 'Limite'], ['informazioni', 'Informazioni'], ['altro', 'Altro del profilo']];
const GRUPPI_PROFILO = [['', ['ruolo', 'allineamento', 'razza']], ['Descrizione fisica', ['gancio', 'aspetto', 'voce']], ['Profilo emotivo', ['bisogno', 'paura', 'umore']],
  ['Profilo caratteriale', ['aggettivi', 'tic', 'frase', 'pressione']], ['Ruolo nell\'evento', ['obiettivo', 'metodo', 'leva', 'limite', 'informazioni']], ['', ['altro']]];
function profiloVuoto() { const p = {}; for (const [k] of CAMPI_PROFILO) p[k] = ''; return p; }
function schedaEventoVuota() { return { id: '', numero: '', titolo: '', tipo: '', difficolta: '', terreno: '', descrizione: '', nota_gm: '', indizi: '', profili: [], ricompense: ricompenseVuote(), altro: [], stato: 'da giocare', giocato_R: null, tabella: null }; }
function vocePorta(p) { return p && ['evento', 'incontro', 'creature', 'testo'].includes(p.tipo) ? p : { tipo: 'testo' }; }
function tabellaVuota() { return { id: '', nome: '', dado: 20, note: '', no_ripetere: false, territori: [], territorio: '', quando: [], auto: false, voci: [], uscite: [], conta: {}, origine: '' }; }
// Z8-7: righe del «Quando»: tipo marcia | tempo | riposo; ogni N ore o giorni (non per il riposo); % oppure dado con i valori
function oreQuando(q) { return q.tipo === 'riposo' ? 0 : q.unita === 'giorni' ? q.ogni * (q.tipo === 'marcia' ? pront().viaggi.ore_giorno : 24) : q.ogni; }
function controllaQuando(q) {
  if (!['marcia', 'tempo', 'riposo'].includes(q.tipo)) return 'tipo del «Quando» non valido';
  if (q.tipo !== 'riposo' && !(q.ogni > 0 && ['ore', 'giorni'].includes(q.unita))) return '«ogni» non valido';
  if (q.perc !== null && q.perc !== undefined) { if (!(Number.isInteger(q.perc) && q.perc >= 0 && q.perc <= 100)) return 'probabilità non valida'; return null; }
  const m = String(q.dado || '').match(/^(\d*)d(\d+)$/i); if (!m) return 'scrivi la probabilità (% o dado)';
  const v = valoriDado(q.valori, +(m[1] || 1) * +m[2]); if (!v) return 'valori del dado non validi';
  return null;
}
// «4-6», «5–6», «6», «1, 3-4»
function valoriDado(t, max) {
  const out = new Set(), s = String(t || '').replace(/[–—]/g, '-').trim(); if (!s) return null;
  for (const pz of s.split(/\s*[,;e]\s*/)) { const m = pz.match(/^(\d+)(?:\s*-\s*(\d+))?$/); if (!m) return null;
    const a = +m[1], b = m[2] ? +m[2] : a; if (a > b || a < 1 || (max && b > max)) return null; for (let i = a; i <= b; i++) out.add(i); }
  return out;
}
function testoQuando(q) {
  const p = q.perc !== null && q.perc !== undefined ? `${q.perc}%` : `${q.dado} ${String(q.valori).replace(/-/g, '–')}`;
  if (q.tipo === 'riposo') return `a ogni riposo: ${p}`;
  return `ogni ${q.ogni} ${q.unita === 'giorni' ? (q.ogni === 1 ? 'giorno' : 'giorni') : (q.ogni === 1 ? 'ora' : 'ore')} di ${q.tipo === 'marcia' ? 'marcia' : 'tempo'}: ${p}`;
}
function esitoProbabilita(q, rng) {
  if (q.perc !== null && q.perc !== undefined) { const t = d(100, rng); return { esce: t <= q.perc, testo: `d% ${t} su ${q.perc}%` }; }
  const m = q.dado.match(/^(\d*)d(\d+)$/i), t = tira(q.dado, rng).totale, v = valoriDado(q.valori, +(m[1] || 1) * +m[2]);
  return { esce: v.has(t), testo: `${q.dado} = ${t} su ${String(q.valori).replace(/-/g, '–')}` };
}
function controllaVoci(voci, facce) {
  const msg = [], usati = new Array(facce + 1).fill(0);
  for (const r of voci) {
    if (!(Number.isInteger(r.da) && Number.isInteger(r.a) && r.da >= 1 && r.a <= facce && r.da <= r.a)) { msg.push(`intervallo non valido: ${r.da}-${r.a}`); continue; }
    for (let i = r.da; i <= r.a; i++) usati[i]++;
  }
  const buchi = [], doppi = [];
  for (let i = 1; i <= facce; i++) { if (!usati[i]) buchi.push(i); if (usati[i] > 1) doppi.push(i); }
  const intervalli = l => { const out = []; for (const x of l) { const u = out[out.length - 1]; if (u && u[1] === x - 1) u[1] = x; else out.push([x, x]); }
    return out.map(([a, b]) => a === b ? fmtNum(a, facce) : `${fmtNum(a, facce)}-${fmtNum(b, facce)}`).join(', '); };
  if (voci.length && buchi.length) msg.push(`buchi: ${intervalli(buchi)}`);
  if (doppi.length) msg.push(`sovrapposizioni: ${intervalli(doppi)}`);
  return msg;
}
function controllaRighe(righe) { return controllaVoci(righe, 100); }
function intervalloVoce(v, facce) { return v.da === v.a ? fmtNum(v.da, facce) : `${fmtNum(v.da, facce)}–${fmtNum(v.a, facce)}`; }
function pulisciVoce(v, c) {
  const x = { id: v.id || prossimoId(c, 'vo'), da: v.da, a: v.a, titolo: String(v.titolo || '').trim(), tipo: TIPI_EVENTO.some(t => t.id === v.tipo) ? v.tipo : '',
    difficolta: String(v.difficolta || '').trim(), dove: String(v.dove || '').trim(), territori: (v.territori || []).map(String).filter(Boolean), ripetibile: !!v.ripetibile,
    note: String(v.note || '').trim(), testo: String(v.testo || '').trim(), porta: vocePorta(v.porta ? clona(v.porta) : null) };
  if (x.porta.tipo === 'creature') { x.porta.creature = (x.porta.creature || []).filter(p => String(p.nome || '').trim()).map(p => ({ nome: String(p.nome).trim(), dadi: String(p.dadi || '1').trim() || '1', rif: pulisciRif(p.rif) }));
    for (const p of x.porta.creature) tira(p.dadi, () => 0); if (!x.porta.creature.length) throw new Error(`voce ${x.da}-${x.a}: nessuna creatura`); }
  if ((x.porta.tipo === 'evento' || x.porta.tipo === 'incontro') && !x.porta.id) throw new Error(`voce ${x.da}-${x.a}: scegli ${x.porta.tipo === 'evento' ? 'la scheda evento' : 'l\'incontro'}`);
  if (x.porta.tipo === 'testo' && !x.testo && !x.titolo) throw new Error(`voce ${x.da}-${x.a} vuota`);
  return x;
}
function salvaTabella(camp, t) {
  const nome = String(t.nome || '').trim(); if (!nome) throw new Error('la tabella non ha un nome');
  if (!DADI_EVENTI.includes(t.dado)) throw new Error('dado non valido');
  const c = clona(camp); c.eventi = c.eventi || { tabelle: [], schede: [] };
  for (const q of t.quando || []) { const e = controllaQuando(q); if (e) throw new Error(e); }
  const voci = (t.voci || []).map(v => pulisciVoce(v, c)).sort((p, q) => p.da - q.da);
  const err = controllaVoci(voci, t.dado).filter(x => x.startsWith('intervallo')); if (err.length) throw new Error(err.join('; '));
  const vecchia = t.id ? c.eventi.tabelle.find(x => x.id === t.id) : null;
  const territori = [...new Set((t.territori || []).map(x => String(x).trim()).filter(Boolean))];
  const x = { ...tabellaVuota(), id: t.id || prossimoId(c, 'tb'), nome, dado: t.dado, note: String(t.note || '').trim(), no_ripetere: !!t.no_ripetere, territori,
    territorio: territori.includes(t.territorio) ? t.territorio : '',
    quando: (t.quando || []).map(q => ({ tipo: q.tipo, ogni: q.tipo === 'riposo' ? null : q.ogni, unita: q.tipo === 'riposo' ? null : q.unita, perc: q.perc !== null && q.perc !== undefined ? q.perc : null, dado: q.perc !== null && q.perc !== undefined ? null : q.dado, valori: q.perc !== null && q.perc !== undefined ? null : String(q.valori).replace(/[–—]/g, '-') })),
    auto: vecchia ? vecchia.auto : !!t.auto, voci, uscite: (t.uscite !== undefined ? t.uscite : vecchia ? vecchia.uscite : []).filter(id => voci.some(v => v.id === id)), conta: {}, origine: t.origine || (vecchia && vecchia.origine) || '' };
  // i conteggi restano se il «Quando» non cambia
  if (vecchia && JSON.stringify(vecchia.quando) === JSON.stringify(x.quando)) x.conta = vecchia.conta || {};
  else if (x.auto) x.conta = contaNuovi(x, c.tempo.R);
  for (const v of x.voci) v.territori = v.territori.filter(k => territori.includes(k));
  const i = c.eventi.tabelle.findIndex(y => y.id === x.id); if (i >= 0) c.eventi.tabelle[i] = x; else c.eventi.tabelle.push(x);
  log(c, `Eventi: tabella «${x.nome}» salvata (${nomeDado(x.dado)}, ${x.voci.length} voci)`); return c;
}
function contaNuovi(t, R) { const o = {}; t.quando.forEach((q, i) => { o[i] = q.tipo === 'marcia' ? { acc: 0, tirato: false, in: null, fatto: false } : q.tipo === 'tempo' ? { inizio: R } : {}; }); return o; }
function tabellaDi(c, id) { const t = ((c.eventi && c.eventi.tabelle) || []).find(x => x.id === id); if (!t) throw new Error('tabella non trovata'); return t; }
function eliminaTabella(camp, id) {
  const c = clona(camp), t = tabellaDi(c, id); c.eventi.tabelle = c.eventi.tabelle.filter(x => x !== t);
  c.coda = c.coda.filter(q => !(q.tipo === 'evento' && q.ev.tabella === id)); c.eventi.attesa = (c.eventi.attesa || []).filter(a => a.tabella !== id);
  log(c, `Eventi: tabella «${t.nome}» eliminata`); return c;
}
function impostaAuto(camp, id, on) {
  const c = clona(camp), t = tabellaDi(c, id); t.auto = !!on; t.conta = on ? contaNuovi(t, c.tempo.R) : {};
  if (!on) c.eventi.attesa = (c.eventi.attesa || []).filter(a => a.tabella !== id || a.manuale);
  log(c, `Eventi: tiri automatici ${on ? 'accesi' : 'spenti'} su «${t.nome}»`); return c;
}
function impostaTerritorio(camp, id, terr) { const c = clona(camp), t = tabellaDi(c, id); if (terr && !t.territori.includes(terr)) throw new Error('territorio non valido'); t.territorio = terr || ''; return c; }
function azzeraUscite(camp, id) { const c = clona(camp), t = tabellaDi(c, id); const n = t.uscite.length; t.uscite = []; log(c, `Eventi: «${t.nome}», uscite azzerate (${n})`); return c; }
function salvaSchedaEvento(camp, s) {
  const titolo = String(s.titolo || '').trim(); if (!titolo) throw new Error('la scheda evento non ha un titolo');
  const c = clona(camp); c.eventi = c.eventi || { tabelle: [], schede: [] };
  const x = { ...schedaEventoVuota(), ...clona(s), id: s.id || prossimoId(c, 'ev'), titolo };
  x.profili = (x.profili || []).map(p => ({ ...profiloVuoto(), ...p })).filter(p => CAMPI_PROFILO.some(([k]) => String(p[k] || '').trim()));
  x.altro = (x.altro || []).filter(a => String(a.titolo || '').trim() || String(a.testo || '').trim());
  x.ricompense = x.ricompense || ricompenseVuote(); const er = controllaRicompense(x.ricompense); if (er) throw new Error(er);
  const i = c.eventi.schede.findIndex(y => y.id === x.id); if (i >= 0) c.eventi.schede[i] = x; else c.eventi.schede.push(x);
  return c;
}
function eliminaSchedaEvento(camp, id) {
  const c = clona(camp), s = c.eventi.schede.find(x => x.id === id); if (!s) throw new Error('scheda evento non trovata');
  c.eventi.schede = c.eventi.schede.filter(x => x !== s);
  for (const t of c.eventi.tabelle) for (const v of t.voci) if (v.porta.tipo === 'evento' && v.porta.id === id) { v.porta = { tipo: 'testo' }; if (!v.titolo) v.titolo = s.titolo; }
  return c;
}
function segnaEventoGiocato(camp, id, giocato) {
  const c = clona(camp), s = c.eventi.schede.find(x => x.id === id); if (!s) throw new Error('scheda evento non trovata');
  s.stato = giocato ? 'giocato' : 'da giocare'; s.giocato_R = giocato ? c.tempo.R : null;
  if (giocato) { const xp = xpExtra(s); log(c, `Evento «${titoloEvento(s)}» giocato${xp ? ` (XP ${migliaia(xp)})` : ''}`); }
  return c;
}
const titoloEvento = s => (s.numero ? s.numero + ' — ' : '') + s.titolo;
// «+ Tabella → Dalla Guida»: le 6 aree della Guida del DM come tabelle d% vuote (Z8-5)
function tabellaDallaGuida(camp, i) {
  const a = pront().incontri.aree[i]; if (!a) throw new Error('area non trovata');
  return salvaTabella(camp, { nome: a.nome, dado: 100, quando: [{ tipo: 'marcia', ogni: pront().incontri.ogni_ore, unita: 'ore', perc: a.perc }], voci: [], origine: 'guida',
    note: `Guida del DM: ${a.perc}% ogni ${pront().incontri.ogni_ore} ore di marcia${a.speciale ? `; ${a.speciale.nome} ${a.speciale.perc}%` : ''}. Tiro a mano la notte al riparo: −${pront().incontri.riparo}% (Sopravvivenza CD 15).` });
}

// Z8-25/26: ultimo tiro di ogni tabella e tiri recenti (la pagina mostra i «nessun evento» come avviso)
function registraTiro(c, t, origine, testo, esce, R) {
  c.eventi.seq = (c.eventi.seq || 0) + 1;
  t.ultimo = { R: R === undefined ? c.tempo.R : R, origine, testo, esce };
  c.eventi.recenti = [...(c.eventi.recenti || []), { n: c.eventi.seq, tabella: t.nome, origine, testo, esce }].slice(-10);
}
function tiriNuovi(prima, dopo) { const a = (prima && prima.eventi && prima.eventi.seq) || 0; return ((dopo && dopo.eventi && dopo.eventi.recenti) || []).filter(x => x.n > a); }
// stato del conteggio di una riga del «Quando» (Z8-26): l'ora dell'evento in arrivo resta nascosta
function statoQuando(c, t, i) {
  const q = t.quando[i]; if (!t.auto || !q) return '';
  if (q.tipo === 'riposo') return 'al prossimo riposo';
  const st = t.conta[i] || {};
  if (q.tipo === 'tempo') { const att = (c.eventi.attesa || []).some(a => a.tabella === t.id && !a.manuale);
    return `prossimo tiro: ${formatoData(c, Math.max(st.inizio === undefined ? c.tempo.R : st.inizio, c.tempo.R))}${att ? ' · evento in arrivo' : ''}`; }
  const N = oreQuando(q), acc = st.acc || 0;
  return `${acc > 0 ? formatoDurata(Math.round(acc * 60) * ROUND_MIN) : '0 min'} su ${N} h di marcia di questo blocco · ` +
    (!st.tirato ? 'il tiro all\'inizio della prossima marcia' : st.in === null || st.in === undefined ? 'tiro fatto: nessun evento' : st.fatto ? 'evento già uscito' : 'tiro fatto: evento in arrivo');
}
function oreMarciaEventi(c) { return righeMarcia(clona(c)).map(r => ({ tabella: r.t.nome, acc: r.st.acc, N: r.N })); }
// ---- tiri sulla tabella (Z8-10)
function vocePerTiro(t, n) { return t.voci.find(v => n >= v.da && n <= v.a) || null; }
function motivoScarto(t, v, terr) {
  if (!v) return null;
  if (t.no_ripetere && !v.ripetibile && t.uscite.includes(v.id)) return 'già uscita';
  if (terr && v.territori.length && !v.territori.includes(terr)) return 'fuori dal territorio';
  return null;
}
function tiraVoce(t, rng, opz = {}) {
  const terr = opz.territorio !== undefined ? opz.territorio : t.territorio, escludi = opz.escludi || null;
  const valida = n => { const v = vocePerTiro(t, n); return v && !motivoScarto(t, v, terr) && v.id !== escludi; };
  const valide = []; for (let n = 1; n <= t.dado; n++) if (valida(n)) valide.push(n);
  const ritirati = [];
  if (!valide.length) return { tiro: null, voce: null, ritirati, testo: 'nessuna voce disponibile: scegli tu' };
  let n = d(t.dado, rng), giri = 0;
  while (!valida(n)) { const v = vocePerTiro(t, n); ritirati.push(`${fmtNum(n, t.dado)} (${v ? (v.id === escludi ? 'appena uscita' : motivoScarto(t, v, terr)) : 'nessuna voce'}, si ritira)`);
    n = ++giri < 30 ? d(t.dado, rng) : valide[Math.floor(rng() * valide.length)]; }
  const v = vocePerTiro(t, n);
  return { tiro: n, voce: v.id, ritirati, testo: `${ritirati.length ? ritirati.join(' → ') + ' → ' : ''}${fmtNum(n, t.dado)} su ${nomeDado(t.dado)}` };
}
function composizioneVoce(v, rng) { return v.porta.tipo === 'creature' ? v.porta.creature.map(p => ({ nome: p.nome, n: Math.max(1, tira(p.dadi, rng).totale), dadi: p.dadi, rif: p.rif })) : []; }
function nomeVoce(c, v) {
  if (v.titolo) return v.titolo;
  if (v.porta.tipo === 'evento') { const s = ((c.eventi && c.eventi.schede) || []).find(x => x.id === v.porta.id); if (s) return titoloEvento(s); }
  if (v.porta.tipo === 'incontro') { const i = (c.incontri || []).find(x => x.id === v.porta.id); if (i) return i.titolo; }
  if (v.porta.tipo === 'creature') return v.porta.creature.map(p => `${p.dadi !== '1' ? p.dadi + ' ' : ''}${p.nome}`).join(', ');
  return v.testo.slice(0, 60);
}
// crea l'avviso dell'evento nella coda (la voce conta come uscita dal momento del tiro, Z8-9)
function avvisoEvento(c, t, rng, R, origine, terr) {
  const tv = tiraVoce(t, rng, { territorio: terr }), v = tv.voce ? t.voci.find(x => x.id === tv.voce) : null;
  const comp = v ? composizioneVoce(v, rng) : [];
  if (v && !t.uscite.includes(v.id)) t.uscite.push(v.id);
  const ora = formatoData(c, R).split(', ').pop(), nome = v ? nomeVoce(c, v) : '';
  const q = { id: prossimoId(c, 'q'), R, tipo: 'evento', ev: { tabella: t.id, voce: v ? v.id : null, tiro: tv.tiro, comp, origine, terr: terr !== undefined ? terr : t.territorio },
    testo: v ? `${nome} (${fmtNum(tv.tiro, t.dado)} su ${nomeDado(t.dado)}) alle ${ora}${comp.length ? ' — ' + comp.map(p => `${p.n} ${p.nome}`).join(', ') : ''}` : `${t.nome}: ${tv.testo} (alle ${ora})` };
  q.ev.senza_terr = !!(t.territori.length && !q.ev.terr);
  c.coda.push(q);
  log(c, `Eventi (${t.nome}, ${origine}): ${tv.testo}${v ? ` → ${nome}` : ''}, alle ${ora}${comp.length ? ` (${comp.map(p => `${p.n} ${p.nome}`).join(', ')})` : ''}`);
  return q;
}
// «Tira» a mano (Z8-6): prob = prima la probabilità (prima riga del «Quando» con una probabilità); entro = ore (ora a caso) oppure adesso
function tiraEvento(camp, rng, o = {}) {
  const c = clona(camp), t = tabellaDi(c, o.tabella);
  if (o.territorio !== undefined && o.territorio && !t.territori.includes(o.territorio)) throw new Error('territorio non valido');
  if (o.prob) { const q = t.quando[0]; if (!q) throw new Error('la tabella non ha una probabilità nel «Quando»');
    const e = esitoProbabilita(q, rng); registraTiro(c, t, 'a mano', e.testo, e.esce); if (!e.esce) { log(c, `Eventi (${t.nome}, a mano): nessun evento (${e.testo})`); return { camp: c, esce: false, testo: e.testo }; }
    log(c, `Eventi (${t.nome}, a mano): ${e.testo} → evento`); }
  if (o.entro > 0) {
    const R = c.tempo.R + 1 + Math.floor(rng() * o.entro * ROUND_ORA);
    c.eventi.attesa = c.eventi.attesa || []; c.eventi.attesa.push({ tabella: t.id, R, origine: 'a mano', terr: o.territorio, manuale: true }); c.eventi.attesa.sort((a, b) => a.R - b.R);
    log(c, `Eventi (${t.nome}, a mano): evento alle ${formatoData(c, R)}`); return { camp: c, esce: true, R };
  }
  const q = avvisoEvento(c, t, rng, c.tempo.R, 'a mano', o.territorio);
  return { camp: c, esce: true, q };
}
// Apri · Avvia · Ritira · Ignora (Z8-9)
function rispondiEvento(camp, qid, azione, rng) {
  const c = clona(camp), i = c.coda.findIndex(q => q.id === qid); if (i < 0) throw new Error('avviso non trovato');
  const q = c.coda[i], t = ((c.eventi && c.eventi.tabelle) || []).find(x => x.id === q.ev.tabella);
  if (azione === 'ritira') {
    if (!t) throw new Error('tabella non trovata');
    const vecchia = q.ev.voce; if (vecchia) t.uscite = t.uscite.filter(x => x !== vecchia);
    const tv = tiraVoce(t, rng, { territorio: q.ev.terr, escludi: vecchia }), v = tv.voce ? t.voci.find(x => x.id === tv.voce) : null;
    q.ev.voce = v ? v.id : null; q.ev.tiro = tv.tiro; q.ev.comp = v ? composizioneVoce(v, rng) : [];
    if (v && !t.uscite.includes(v.id)) t.uscite.push(v.id);
    const ora = formatoData(c, q.R).split(', ').pop();
    q.testo = v ? `${nomeVoce(c, v)} (${fmtNum(tv.tiro, t.dado)} su ${nomeDado(t.dado)}) alle ${ora}${q.ev.comp.length ? ' — ' + q.ev.comp.map(p => `${p.n} ${p.nome}`).join(', ') : ''}` : `${t.nome}: ${tv.testo} (alle ${ora})`;
    log(c, `Eventi (${t.nome}): ritirato → ${tv.testo}${v ? ' → ' + nomeVoce(c, v) : ''}`);
    return c;
  }
  c.coda.splice(i, 1);
  if (azione === 'ignora') { if (t && q.ev.voce) t.uscite = t.uscite.filter(x => x !== q.ev.voce); log(c, `Evento ignorato: ${q.testo}`); }
  else log(c, `Evento ${azione === 'avvia' ? 'avviato' : 'aperto'}: ${q.testo}`);
  const a = c.viaggio && c.viaggio.attivo;
  if (a && a.evento && a.evento.tipo === 'evento' && a.evento.q === qid) {
    if (azione === 'ignora') { a.evento = null; return { camp: c, riprendi: true }; }
    a.evento = null; a.sospesa = true; log(c, 'La marcia si ferma per l\'evento');
  }
  return { camp: c, voce: t && q.ev.voce ? t.voci.find(x => x.id === q.ev.voce) : null, comp: q.ev.comp, tabella: t || null };
}
// Tempo (Z8-8): a ogni inizio d'intervallo si tira; l'evento arriva a un minuto a caso dell'intervallo
function eventiTempo(c, da, a, rng, inMarcia) {
  if (!c.eventi) return;
  const dR = a - da;
  for (const t of c.eventi.tabelle) {
    if (!t.auto) continue;
    const conMarcia = t.quando.some(q => q.tipo === 'marcia');
    t.quando.forEach((q, i) => {
      if (q.tipo !== 'tempo') return;
      const st = t.conta[i] = t.conta[i] || { inizio: da };
      if (inMarcia && conMarcia) { st.inizio += dR; return; } // le ore di marcia non contano per il Tempo
      const L = oreQuando(q) * ROUND_ORA;
      while (st.inizio < a) {
        const e = esitoProbabilita(q, rng);
        if (e.esce) { const R = st.inizio + Math.floor(rng() * L); c.eventi.attesa = c.eventi.attesa || []; c.eventi.attesa.push({ tabella: t.id, R, origine: 'tempo' });
          log(c, `Eventi (${t.nome}, tempo): ${e.testo} → evento alle ${formatoData(c, R)}`); }
        else log(c, `Eventi (${t.nome}, tempo): nessun evento (${e.testo})`);
        registraTiro(c, t, 'tempo', e.testo, e.esce, st.inizio);
        st.inizio += L;
      }
    });
  }
  const att = (c.eventi.attesa || []).filter(x => x.R <= a).sort((x, y) => x.R - y.R);
  for (const x of att) { const t = c.eventi.tabelle.find(y => y.id === x.tabella); if (t) avvisoEvento(c, t, rng, Math.max(x.R, da), x.origine, x.terr); }
  if (att.length) c.eventi.attesa = c.eventi.attesa.filter(x => !att.includes(x));
}
// Marcia (Z8-8): per ogni tabella e riga «marcia», blocchi di N ore di marcia; il tiro all'inizio del blocco, l'evento a un'ora a caso del blocco
function righeMarcia(c) {
  const out = [];
  for (const t of (c.eventi && c.eventi.tabelle) || []) if (t.auto) t.quando.forEach((q, i) => { if (q.tipo === 'marcia') { t.conta[i] = t.conta[i] || { acc: 0, tirato: false, in: null, fatto: false }; out.push({ t, q, st: t.conta[i], N: oreQuando(q) }); } });
  return out;
}
function marciaEventi(c, rng) { // restituisce l'avviso se l'evento scatta adesso
  for (const r of righeMarcia(c)) {
    const { t, q, st, N } = r;
    if (st.acc === 0 && !st.tirato) { st.tirato = true; const e = esitoProbabilita(q, rng);
      if (e.esce) { st.in = 1 + Math.floor(rng() * Math.ceil(N)); log(c, `Eventi (${t.nome}, marcia): ${e.testo} → evento alla ${st.in}ª ora del blocco di ${N} ore`); }
      else { st.in = null; log(c, `Eventi (${t.nome}, marcia): nessun evento (${e.testo})`); }
      registraTiro(c, t, 'marcia', e.testo, e.esce); }
    if (st.in !== null && st.in === Math.floor(st.acc + 1e-9) + 1 && !st.fatto) { st.fatto = true; return avvisoEvento(c, t, rng, c.tempo.R, 'marcia'); }
  }
  return null;
}
function passoMarciaEventi(c) { let p = 60; for (const r of righeMarcia(c)) if (r.st.in !== null && !r.st.fatto) p = Math.min(p, 60 - Math.round((r.st.acc % 1) * 60) || 60); return p; }
function dopoPassoMarcia(c, passo) {
  for (const r of righeMarcia(c)) { r.st.acc += passo / 60; if (r.st.acc >= r.N - 1e-9) { r.st.acc = 0; r.st.tirato = false; r.st.in = null; r.st.fatto = false; } }
}
// Riposo (Z8-8): un tiro per ogni «Riposa»; l'evento a un'ora a caso, il riposo si ferma lì
function riposoEventi(c, rng, ore) {
  for (const t of (c.eventi && c.eventi.tabelle) || []) {
    if (!t.auto) continue;
    for (const q of t.quando) { if (q.tipo !== 'riposo') continue;
      const e = esitoProbabilita(q, rng);
      registraTiro(c, t, 'riposo', e.testo, e.esce);
      if (e.esce) { const h = 1 + Math.floor(rng() * ore); log(c, `Eventi (${t.nome}, riposo): ${e.testo} → evento alla ${h}ª ora del riposo`); return { t, h }; }
      log(c, `Eventi (${t.nome}, riposo): nessun evento (${e.testo})`); }
  }
  return null;
}
function eventiInfo(c) { return ((c.eventi && c.eventi.tabelle) || []).filter(t => t.auto).map(t => t.nome); }

// Build 5c: le aree degli incontri casuali (AC6) diventano tabelle d% (Z8-5)
function notaGuida(a) { const I = pront().incontri; return `Guida del DM: ${a.perc}% ogni ${I.ogni_ore} ore di marcia${a.speciale ? `; ${a.speciale.nome} ${a.speciale.perc}%` : ''}. Tiro a mano la notte al riparo: −${I.riparo}% (Sopravvivenza CD 15).`; }
function migraEventi(x) {
  if (x.eventi) { x.eventi.tabelle = x.eventi.tabelle || []; x.eventi.schede = x.eventi.schede || []; x.eventi.attesa = x.eventi.attesa || [];
    for (const t of x.eventi.tabelle) { t.conta = t.conta || {}; t.uscite = t.uscite || []; t.territori = t.territori || []; }
    if (x.riposo_sospeso === undefined) x.riposo_sospeso = null; return; }
  x.eventi = { tabelle: [], schede: [], attesa: [] }; x.riposo_sospeso = null;
  const aree = x.aree || [], v = x.viaggio || {}, accesi = !!(x.impostazioni && x.impostazioni.incontri_casuali);
  for (const a of aree) {
    const g = AREE_GUIDA.find(y => y[0] === a.nome);
    const intatta = /^ar[1-6]$/.test(a.id) && g && g[1] === a.perc && JSON.stringify(g[2]) === JSON.stringify(a.speciale ? [a.speciale.nome, a.speciale.perc] : null) && !(a.righe || []).length;
    if (intatta && v.area !== a.id) continue; // aree della Guida mai toccate: si ricreano con «Dalla Guida»
    const voci = (a.righe || []).map(r => ({ id: prossimoId(x, 'vo'), da: r.da, a: r.a, titolo: '', tipo: (r.partecipanti || []).length ? 'combattimento' : 'libero', difficolta: '', dove: '', territori: [], ripetibile: false,
      note: '', testo: r.testo || '', porta: (r.partecipanti || []).length ? { tipo: 'creature', creature: r.partecipanti.map(p => ({ nome: p.nome, dadi: p.dadi || '1', rif: p.rif || null })) } : { tipo: 'testo' } }));
    const note = g ? notaGuida(a) : 'Dall\'area degli incontri casuali.';
    const mk = (nome, perc, sel) => {
      const t = { ...tabellaVuota(), id: prossimoId(x, 'tb'), nome, dado: 100, note, quando: [{ tipo: 'marcia', ogni: 6, unita: 'ore', perc, dado: null, valori: null }], voci: clona(voci), origine: 'area', auto: accesi && sel };
      if (t.auto) t.conta = { 0: { acc: v.accumulo || 0, tirato: !!v.tirato, in: v.incontro_in === undefined ? null : v.incontro_in, fatto: !!(v.attivo && v.attivo.incontro_fatto) } };
      x.eventi.tabelle.push(t);
    };
    mk(a.nome, a.perc, v.area === a.id && !(v.speciale && a.speciale));
    if (a.speciale) mk(`${a.nome} — ${a.speciale.nome}`, a.speciale.perc, v.area === a.id && !!v.speciale);
  }
  delete x.aree; if (x.impostazioni) delete x.impostazioni.incontri_casuali;
}

// ---- AG4-D importazione da docx (Z8-13…Z8-16): lo zip si apre nella pagina, l'XML si legge qui
function voceZip(u, nome) { // u: Uint8Array del .docx → { metodo (0 = nessuna compressione, 8 = deflate), dati }
  const le16 = i => u[i] | (u[i + 1] << 8), le32 = i => (u[i] | (u[i + 1] << 8) | (u[i + 2] << 16) | (u[i + 3] << 24)) >>> 0;
  let e = -1; for (let i = u.length - 22; i >= Math.max(0, u.length - 65557); i--) if (le32(i) === 0x06054b50) { e = i; break; }
  if (e < 0) throw new Error('il file non è un docx valido');
  const n = le16(e + 10); let p = le32(e + 16);
  for (let k = 0; k < n && le32(p) === 0x02014b50; k++) {
    const metodo = le16(p + 10), dim = le32(p + 20), ln = le16(p + 28), lx = le16(p + 30), lc = le16(p + 32), off = le32(p + 42);
    const nm = new TextDecoder().decode(u.subarray(p + 46, p + 46 + ln));
    if (nm === nome) { const ini = off + 30 + le16(off + 26) + le16(off + 28); return { metodo, dati: u.subarray(ini, ini + dim) }; }
    p += 46 + ln + lx + lc;
  }
  throw new Error(`nel docx manca ${nome}`);
}
const entitaXml = t => t.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, '\'')
  .replace(/&#(\d+);/g, (m, n) => String.fromCodePoint(+n)).replace(/&#x([0-9a-f]+);/gi, (m, n) => String.fromCodePoint(parseInt(n, 16))).replace(/&amp;/g, '&');
// document.xml → blocchi: { t: 'p', testo, stile } | { t: 'tab', righe: [[celle: righe di testo]] } (tabelle annidate come righe «A | B»)
function leggiDocxXml(xml) {
  const re = /<(\/?)w:(p|tbl|tr|tc|t|tab|br|cr|pStyle|delText|instrText)\b([^>]*?)(\/?)>/g;
  const root = { figli: [] }, pila = [root]; let p = null, tIni = -1, m;
  const top = () => pila[pila.length - 1];
  while ((m = re.exec(xml))) {
    const [tutto, chiude, tag, attr, auto] = m;
    if (tag === 't') { if (chiude) { if (tIni >= 0 && p) p.testo += entitaXml(xml.slice(tIni, m.index)); tIni = -1; } else if (!auto) tIni = m.index + tutto.length; continue; }
    if (tag === 'delText' || tag === 'instrText') { if (!chiude && !auto) { const f = xml.indexOf(`</w:${tag}>`, m.index); if (f > 0) re.lastIndex = f; } continue; }
    if ((tag === 'tab' || tag === 'br' || tag === 'cr') && p && !chiude) { if (tag === 'tab' && /w:val=/.test(attr)) continue; p.testo += tag === 'tab' ? '\t' : '\n'; continue; }
    if (tag === 'pStyle' && p) { const v = attr.match(/w:val="([^"]*)"/); if (v) p.stile = v[1]; continue; }
    if (tag === 'p') { if (auto) continue; if (chiude) { p = null; continue; } p = { t: 'p', testo: '', stile: '' }; const x = top(); if (x.figli) x.figli.push(p); continue; }
    if (tag === 'tbl') { if (chiude) { pila.pop(); continue; } const t = { t: 'tab', righe: [] }; const x = top(); if (x.figli) x.figli.push(t); pila.push(t); continue; }
    if (tag === 'tr') { if (chiude) { pila.pop(); continue; } const r = { celle: [] }; top().righe.push(r); pila.push(r); continue; }
    if (tag === 'tc') { if (chiude) { pila.pop(); continue; } const c = { figli: [] }; top().celle.push(c); pila.push(c); continue; }
  }
  const righeCella = cella => { const out = []; for (const f of cella.figli) { if (f.t === 'p') out.push(...f.testo.split('\n')); else for (const r of f.righe) out.push(r.celle.map(c => righeCella(c).join(' ').replace(/\s+/g, ' ').trim()).join(' | ')); } return out.map(r => r.replace(/ /g, ' ')); };
  return root.figli.map(b => b.t === 'p' ? { t: 'p', testo: b.testo.replace(/ /g, ' '), stile: b.stile } : { t: 'tab', righe: b.righe.map(r => r.celle.map(righeCella)) });
}
// riquadro: tabella a una colonna → righe non vuote
function boxDi(b) { if (b.t !== 'tab' || !b.righe.length || b.righe.some(r => r.length !== 1)) return null; return b.righe.flatMap(r => r[0]).map(x => x.trim()).filter(Boolean); }
const BOX_SCARTATI = /FILE SORGENTE|RAZZE DEI PNG|^INDICE|CHECKLIST|PROPOSTE DI QUESTO DOCUMENTO/i; // dati di produzione del documento (Z8-13)
const eTitolo = b => b.t === 'p' && /^(Heading|Titolo|Intestazione)/i.test(b.stile || '');
const eTitolo1 = b => b.t === 'p' && /^(Heading|Titolo|Intestazione)\s*1$/i.test(b.stile || '');
const RE_EVENTO = /^((?:EI|E)\s*(\d+)|(\d+))\s*[—–]\s*(.+)$/;
function titoloEventoDi(b) { if (b.t !== 'p') return null; const m = b.testo.trim().match(RE_EVENTO); if (!m) return null; if (m[3] && !eTitolo(b)) return null;
  return { numero: m[1].replace(/\s+/g, ' '), n: +(m[2] || m[3]), titolo: m[4].trim() }; }
const RE_DADO_COL = /^d\s*(4|6|8|10|12|20|%|100)$/i;
const eTabellaDado = b => b.t === 'tab' && b.righe.length > 1 && b.righe[0].length >= 2 && RE_DADO_COL.test(b.righe[0][0].join(' ').trim());
const cellaT = c => c.join(' ').replace(/\s+/g, ' ').trim();
const pulisciTitolo = t => String(t).replace(/^[^\p{L}\p{N}«"]+/u, '').trim();
function tabellaDaDocx(blocchi, i) {
  const b = blocchi[i], intest = b.righe[0].map(cellaT), m = intest[0].match(RE_DADO_COL), dado = m[1] === '%' || m[1] === '100' ? 100 : +m[1];
  let nome = ''; for (let k = i - 1; k >= 0 && !nome; k--) if (blocchi[k].t === 'p' && blocchi[k].testo.trim()) nome = blocchi[k].testo.trim(); else if (blocchi[k].t === 'tab') break;
  nome = pulisciTitolo(nome).replace(/\s*[—–-]\s*d\s*(\d+|%)\s*$/i, '').trim() || 'Eventi importati';
  const col = k => intest.findIndex(h => k.test(h));
  const cTipo = col(/^tipo/i), cEv = col(/^(evento|voce|risultato|incontro)/i), cDiff = col(/^difficolt/i), cDove = col(/^(dove|luogo|terreno|territorio)/i), cChi = col(/^chi lo risolve/i);
  const voci = [], avvisi = [];
  for (const r of b.righe.slice(1)) {
    const c = r.map(cellaT), mr = c[0].replace(/\s/g, '').match(/^(\d+)(?:[–—-](\d+))?$/);
    if (!mr) { if (c.some(Boolean)) avvisi.push(`riga della tabella non letta: ${c.join(' | ')}`); continue; }
    const num = x => { const n = +x; return dado === 100 && (x === '00' || n === 0) ? 100 : n; };
    const ev = c[cEv >= 0 ? cEv : 1] || '', sep = ev.match(/^(.+?)\s+[—–]\s+(.+)$/);
    const note = []; c.forEach((x, k) => { if (k > 0 && ![cTipo, cEv, cDiff, cDove].includes(k) && x && !(cEv < 0 && k === 1)) note.push(k === cChi ? `Chi lo risolve: ${x}` : `${intest[k]}: ${x}`); });
    voci.push({ da: num(mr[1]), a: num(mr[2] || mr[1]), titolo: sep ? sep[1].trim() : ev, testo: sep ? sep[2].trim() : '', tipo: tipoDaTesto(cTipo >= 0 ? c[cTipo] : ''), difficolta: cDiff >= 0 ? c[cDiff] : '',
      dove: cDove >= 0 ? c[cDove] : '', territori: [], ripetibile: false, note: note.join('\n'), porta: { tipo: 'testo' } });
  }
  return { nome, dado, voci, avvisi };
}
// Z8-15 «Come si tira»: frequenza e ripetizioni riconosciute, il resto segnalato
function leggiComeSiTira(righe, tab) {
  const quando = [], non = [], controlla = []; let dadoPrec = null;
  for (const r of righe) {
    const t = r.trim(); let mm;
    if ((mm = t.match(/^Ripetizion\w*\s*:\s*(.*)$/i))) {
      if (/già uscit|non si ripet|si ritira/i.test(mm[1])) { tab.no_ripetere = true;
        const sv = mm[1].match(/salvo\s+([\d\s,e–-]+)/i); if (sv) for (const n of (sv[1].match(/\d+/g) || []).map(Number)) for (const v of tab.voci) if (n >= v.da && n <= v.a) v.ripetibile = true; }
      else non.push(t);
      continue;
    }
    if (!(mm = t.match(/^Quando\s*:\s*(.*)$/i))) continue;
    const pezzi = mm[1].split(/\s+·\s+/).flatMap(x => x.split(/\.\s+(?=[A-ZÀ-Ú])/)).map(x => x.trim()).filter(Boolean);
    for (const pz of pezzi) {
      if (/tacca|orologio/i.test(pz)) { non.push(pz); continue; }
      const dm = pz.match(/\b(\d*)d(\d+)\b/i); if (dm) dadoPrec = (dm[1] || '1') + 'd' + dm[2];
      const tipo = /nott|ripos|campo|accamp|dorm/i.test(pz) ? 'riposo' : /tapp|viagg|marci|cammin/i.test(pz) ? 'marcia' : /ogni\s+\d+\s*(or[ae]|giorn)/i.test(pz) ? 'tempo' : null;
      const rng = [...pz.matchAll(/(\d+)\s*[–—-]\s*(\d+)/g)].filter(x => !/^[\s,;:)]*(non succede|nulla|niente|tranquill)/i.test(pz.slice(x.index + x[0].length)));
      const perc = pz.match(/(\d+)\s*%/);
      if (!tipo || (!perc && (!rng.length || !dadoPrec))) { non.push(pz); continue; }
      const q = { tipo, ogni: null, unita: null, perc: perc ? +perc[1] : null, dado: perc ? null : dadoPrec, valori: perc ? null : `${rng[0][1]}-${rng[0][2]}` };
      if (tipo !== 'riposo') {
        let o;
        if (/mezza\s+giornata/i.test(pz)) { q.ogni = tipo === 'marcia' ? pront().viaggi.ore_giorno / 2 : 12; q.unita = 'ore'; }
        else if ((o = pz.match(/ogni\s+(\d+)\s*(or[ae]|giorn\w*)/i))) { q.ogni = +o[1]; q.unita = /^or/i.test(o[2]) ? 'ore' : 'giorni'; }
        else if (/(al|per|ogni)\s+giorn(o|ata)/i.test(pz)) { q.ogni = 1; q.unita = 'giorni'; }
        else { q.ogni = 1; q.unita = 'giorni'; controlla.push(`«${pz}»: ogni quanto non è scritto, proposto 1 giorno di ${tipo === 'marcia' ? 'marcia' : 'tempo'}`); }
      }
      quando.push(q);
    }
  }
  tab.quando = quando; tab.non_riconosciuti = non; tab.da_controllare = controlla;
}
// Profilo PNG (§20): etichette nei campi, il resto in «Altro del profilo»
const ETICH_PROFILO = [[/^ruolo$/, 'ruolo'], [/^allineamento$/, 'allineamento'], [/^razza$/, 'razza'], [/^gancio( visivo)?$/, 'gancio'], [/^aspetto$/, 'aspetto'],
  [/^(voce( e modo di muoversi)?|comunica|modo di muoversi)$/, 'voce'], [/^bisogno( profondo)?$/, 'bisogno'], [/^paura( principale)?$/, 'paura'], [/^(stato d.animo( attuale)?|umore)$/, 'umore'],
  [/^((tre )?aggettivi( chiave)?|carattere)$/, 'aggettivi'], [/^tic( verbale)?$/, 'tic'], [/^frase( d.apertura)?( tipica)?$/, 'frase'], [/^((come reagisce )?sotto pressione)$/, 'pressione'],
  [/^obiettivo$/, 'obiettivo'], [/^metodo$/, 'metodo'], [/^leva$/, 'leva'], [/^limite$/, 'limite'], [/^informazioni( che possiede)?$/, 'informazioni'], [/^(profilo emotivo|descrizione fisica|profilo caratteriale|ruolo nell.evento)$/, '']];
const campoProfilo = et => { const n = String(et).toLowerCase().replace(/[’']/g, '\'').trim(); for (const [re, k] of ETICH_PROFILO) if (re.test(n)) return k; return null; };
const RE_SOTTO = /(?:^|[.;]\s+)(Bisogno(?: profondo)?|Paura(?: principale)?|Stato d['’]animo|Tic verbale|Sotto pressione|Gancio visivo|Frase d['’]apertura|Tre aggettivi|Obiettivo|Leva|Limite|Metodo|Informazioni)\s*:?\s+/gi;
function metti(p, k, v) { v = String(v || '').trim(); if (!v) return; if (!k) { p.altro = p.altro ? p.altro + '\n' + v : v; return; } p[k] = p[k] ? p[k] + ' ' + v : v; }
function mettiEtichetta(p, et, val) {
  const k = campoProfilo(et), tagli = []; let m; RE_SOTTO.lastIndex = 0;
  while ((m = RE_SOTTO.exec(val))) { const punto = /^[.;]/.test(m[0]) ? 1 : 0; tagli.push({ ini: m.index + punto, dopo: m.index + m[0].length, k: campoProfilo(m[1]) }); }
  if (!tagli.length) { if (k === null) metti(p, '', `${et}: ${val}`); else metti(p, k, val); return; }
  let prima = val.slice(0, tagli[0].ini);
  const parti = tagli.map((x, i) => ({ k: x.k, v: val.slice(x.dopo, i + 1 < tagli.length ? tagli[i + 1].ini : val.length) }));
  if (!prima.trim() && k && parti.length === 1) { const sp = parti[0].v.match(/^(.+?[.!?»])\s+(.+)$/); if (sp) { parti[0].v = sp[1]; prima = sp[2]; } }
  metti(p, k || '', k === null && prima.trim() ? `${et}: ${prima}` : prima); for (const x of parti) metti(p, x.k, x.v);
}
function leggiProfilo(righe) {
  const p = profiloVuoto(); let h = righe[0].replace(/^PROFILO\s*[—–-]\s*/i, '').trim();
  const tit = h.match(/«([^»]+)»/); if (tit) { p.titolo = tit[1].trim(); }
  const nm = h.split(/\s*(?:,|«|\s[—–]\s)\s*/)[0].trim(); p.nome = nomeProprio(nm);
  let resto = h.slice(nm.length).replace(/^\s*,?\s*/, '').replace(/«[^»]+»/, '').replace(/^\s*[—–]\s*/, '').trim();
  if (!tit && resto) { p.titolo = resto; resto = ''; }
  if (resto) metti(p, '', resto);
  for (const r of righe.slice(1)) {
    const t = r.trim(); if (!t || /^[═=]{2,}/.test(t)) continue;
    if (t.includes(' | ')) { const [et, ...v] = t.split(' | '); mettiEtichetta(p, et, v.join(' · ')); continue; }
    const pezzi = t.split(/\s+·\s+/); let cur = null, buf = [];
    const chiudi = () => { if (cur !== null) mettiEtichetta(p, cur, buf.join(' · ')); else if (buf.length) metti(p, '', buf.join(' · ')); };
    for (const pz of pezzi) { const m = pz.match(/^([^:]{2,40}):\s*(.*)$/); if (m && campoProfilo(m[1]) !== null) { chiudi(); cur = m[1]; buf = [m[2]]; } else buf.push(pz); }
    chiudi();
  }
  return p;
}
function testoProfilo(p) {
  const L = [`${p.nome}${p.titolo ? ', «' + p.titolo + '»' : ''}`];
  for (const [k, et] of CAMPI_PROFILO) if (!['nome', 'titolo'].includes(k) && String(p[k] || '').trim()) L.push(k === 'altro' ? p[k] : `${et}: ${p[k]}`);
  return L.join('\n');
}
// tabelle delle prove → righe «| … |» (con l'intestazione dalle 3 colonne in su)
function righeTabellaPipe(b, titolo) {
  const L = titolo ? [`**${titolo}**`] : [], righe = b.righe.map(r => r.map(c => cellaT(c).replace(/\|/g, '/')));
  righe.forEach((r, k) => { L.push(`| ${r.join(' | ')} |`); if (k === 0 && r.length >= 3) L.push(`|${r.map(() => '---').join('|')}|`); });
  return L;
}
// Ricompense di una scheda evento: XP (anche senza «+»), tesoro, testo
function leggiRighePremio(righe, base) {
  const r = ricompenseVuote(), testo = [];
  for (const riga of righe) {
    const t = riga.trim(); if (!t) continue;
    if (/^💰\s*TESORO/i.test(t)) { r.tesoro = leggiTesoroRiga(t); continue; }
    const mx = t.match(/^XP\b\s*:?\s*(.*)$/i);
    if (!mx) { testo.push(t); continue; }
    const tenuti = [];
    mx[1].split(/\s+·\s+/).forEach((pz, k) => {
      const m = pz.match(/^(\+)?\s*(\d[\d.]*)\s*(?:XP\b)?\s*(.*)$/i);
      if (m && (m[1] || (base && k === 0))) { let mot = m[3], dopo = ''; const sp = mot.match(/^(.*?[.)])\s+(.+)$/); if (sp && !m[1]) { mot = sp[1]; dopo = sp[2]; }
        r.xp_extra.push({ xp: +m[2].replace(/\./g, ''), motivo: mot.replace(/^\((.*)\)\.?$/, '$1').replace(/\.$/, '').trim() }); if (dopo) tenuti.push(dopo); }
      else tenuti.push(pz);
    });
    if (tenuti.length) testo.push(tenuti.join(' · '));
  }
  r.testo = testo.join('\n'); return r;
}
function leggiTesoroRiga(t) {
  const tz = { livello: '', quantita: '', dove: '', note: '' };
  for (const pz of t.split(/\s*·\s*/)) { const mm = pz.match(/^(Livello(?: di riferimento)?|Quantità|Dove(?:\/chi lo porta)?|Note(?: di contesto)?)\s*:\s*(.*)$/i);
    if (mm) tz[/^liv/i.test(mm[1]) ? 'livello' : /^quant/i.test(mm[1]) ? 'quantita' : /^dove/i.test(mm[1]) ? 'dove' : 'note'] = mm[2].trim(); }
  return tz;
}
// un evento del documento → sezioni
function sezioniEvento(bl) {
  const ev = { ...titoloEventoDi(bl[0]), riga: '', tipo: '', difficolta: '', terreno: '', descrizione: [], nota: [], profili: [], premio: [], tesoro: null, stat: [], altro: [], indizi: [] };
  let partePend = null, titoloPend = null, ultimoProf = null;
  const prossimo = i => { for (let k = i + 1; k < bl.length; k++) if (bl[k].t === 'tab' || bl[k].testo.trim()) return bl[k]; return null; };
  for (let i = 1; i < bl.length; i++) {
    const b = bl[i];
    if (b.t === 'p') {
      const t = b.testo.trim(); if (!t) continue;
      if (!ev.riga && !ev.descrizione.length && (/Difficolt|Terreno/i.test(t) || (tipoDaTesto(t.split('·')[0]) && t.includes('·')))) {
        ev.riga = t; for (const pz of t.split(/\s+·\s+/)) { let m;
          if ((m = pz.match(/^Difficolt\S*\s*:\s*(.*)$/i))) ev.difficolta = m[1].trim(); else if ((m = pz.match(/^Terreno\s*:\s*(.*)$/i))) ev.terreno = m[1].trim(); else if (!ev.tipo) ev.tipo = tipoDaTesto(pz); }
        continue; }
      const nx = prossimo(i), nxBox = nx && boxDi(nx);
      if (nxBox && eTestata(nxBox[0])) { let m; partePend = RE_PARTE.test(t) ? t : (m = t.match(/^(.+?)\s*\((\d*d\d+(?:[+-]\d+)?)\)\s*,?\s*(.*?)\s*:?\s*$/i)) ? `${m[1]} (×1, ${m[2]}) ${m[3]}:` : null; if (partePend) continue; }
      if (nx && nx.t === 'tab' && !nxBox) { titoloPend = t; continue; }
      ev.nota.push(t); continue;
    }
    const box = boxDi(b);
    if (!box) { // tabella a più colonne: righe del profilo appena letto o tabella delle prove
      const et = b.righe.map(r => cellaT(r[0]));
      if (ultimoProf && b.righe[0].length === 2 && et.every(x => campoProfilo(x) !== null || /^carattere$/i.test(x))) { for (const r of b.righe) mettiEtichetta(ultimoProf, cellaT(r[0]), cellaT(r[1])); continue; }
      ev.nota.push(...righeTabellaPipe(b, titoloPend)); titoloPend = null; ultimoProf = null; continue;
    }
    if (titoloPend) { ev.nota.push(titoloPend); titoloPend = null; }
    const h = box[0]; ultimoProf = null;
    if (BOX_SCARTATI.test(h)) continue;
    if (eTestata(h)) { ev.stat.push({ righe: box, parte: partePend }); partePend = null; continue; }
    if (/^(📖\s*)?(DESCRIZIONE|TESTO DA LEGGERE)\b/i.test(h)) { ev.descrizione.push(...box.slice(1)); continue; }
    if (/^(⚠️?\s*)?NOTA (PER IL |DEL )?GM\b/i.test(h)) { ev.nota.push(...box.slice(1)); continue; }
    if (/^PROFILO\b/i.test(h)) { ev.profili.push(ultimoProf = leggiProfilo(box)); continue; }
    if (/^[🏅💰]?\s*RICOMPENS/u.test(h)) { ev.premio.push(...box.slice(1)); continue; }
    if (/^💰\s*TESORO/u.test(h)) { ev.tesoro = [h.replace(/\s*\/\s*$/, ''), ...box.slice(1)].join(' · '); continue; }
    if (/^(🔍\s*)?(INDIZI|INFORMAZIONI)\b/iu.test(h)) { ev.indizi.push(...box.slice(1)); continue; }
    const lettere = (h.match(/\p{L}/gu) || []); const maiusc = lettere.length >= 3 && lettere.every(l => l === l.toUpperCase());
    if (maiusc && box.slice(1).every(r => r.includes(' | ')) && box.length >= 1) { ev.profili.push(ultimoProf = leggiProfilo(box)); continue; }
    ev.altro.push({ titolo: pulisciTitolo(h), testo: box.slice(1).join('\n') });
  }
  if (titoloPend) ev.nota.push(titoloPend);
  return ev;
}
// scheda del bestiario per un partecipante importato (come l'Incolla della 5b)
function statoScheda(nome, s, primaRiga, trova) {
  const trovata = trova ? trova(nome) : null;
  const diverso = !!(trovata && s) && testoStatBlock({ ...trovata.scheda, descrizione_estesa: '' }, { xp: true }) !== testoStatBlock({ ...s, descrizione_estesa: '' }, { xp: true });
  const dest = s && (s.ambiente || s.tipo_scheda === 'mostro_pf1' || /·\s*Mostro\b|—\s*Mostro\b/i.test(primaRiga || '')) ? 'mostro' : 'png';
  return { stato: trovata ? 'trovata' : s ? 'nuova' : 'manca', rif: trovata ? trovata.rif : null, diverso, dest, scelta: diverso ? 'usa' : '' };
}
function aggiungiSchedaImp(ant, v, primaRiga, evTitolo, trova) {
  const k = normNome(v.nome); let x = ant.schede.find(y => y.chiave === k);
  if (!x) { x = { chiave: k, nome: v.nome, scheda: v.scheda || null, eventi: [], ...(v.stato ? { stato: v.stato, rif: v.rif, diverso: v.diverso, dest: v.dest, scelta: v.scelta } : statoScheda(v.nome, v.scheda, primaRiga, trova)) }; ant.schede.push(x); }
  else if (!x.scheda && v.scheda) Object.assign(x, { scheda: v.scheda, ...statoScheda(v.nome, v.scheda, primaRiga, trova) });
  if (!x.eventi.includes(evTitolo)) x.eventi.push(evTitolo);
  return k;
}
function leggiEventiDocx(blocchi, trova) {
  const avvisi = [], iTab = blocchi.findIndex(eTabellaDado);
  const iniziEv = blocchi.map((b, i) => titoloEventoDi(b) ? i : -1).filter(i => i >= 0);
  if (iTab < 0 && !iniziEv.length) throw new Error('nel documento non ci sono né una tabella col dado nella prima colonna né eventi «EI N — Titolo»');
  const tab = iTab >= 0 ? tabellaDaDocx(blocchi, iTab) : { nome: 'Eventi importati', dado: 20, voci: [], avvisi: [] };
  avvisi.push(...tab.avvisi); delete tab.avvisi;
  const primo = iniziEv.length ? iniziEv[0] : blocchi.length, h1 = blocchi.findIndex(eTitolo);
  const note = [], cst = []; let indice = false;
  for (let i = 0; i < primo; i++) {
    const b = blocchi[i]; if (i === iTab) continue;
    if (b.t === 'p') { const t = b.testo.trim(); if (!t) continue;
      if (eTitolo(b)) { indice = /^(indice|sommario)$/i.test(t); continue; }
      if (indice || /\t\s*\d*\s*$/.test(b.testo) || (iTab >= 0 && i === iTab - 1)) continue;
      if ((h1 < 0 || i < h1) && !/^[⚠📌]/u.test(t)) continue;
      note.push(t); continue; }
    const box = boxDi(b);
    if (box) { if (BOX_SCARTATI.test(box[0])) continue;
      if (/COME SI TIRA/i.test(box[0])) cst.push(...box.slice(1));
      note.push([`**${pulisciTitolo(box[0])}**`, ...box.slice(1)].join('\n')); continue; }
    for (const r of b.righe) { const c = r.map(cellaT); if (/^frequenza/i.test(c[0])) cst.push('Quando: ' + c.slice(1).join(' ')); note.push(c.length > 1 ? `${c[0]}: ${c.slice(1).join(' · ')}` : c[0]); }
  }
  tab.note = note.join('\n\n'); tab.no_ripetere = false; tab.territori = [];
  leggiComeSiTira(cst, tab);
  const ant = { tabella: tab, eventi: [], schede: [], avvisi };
  iniziEv.forEach((ini, j) => {
    let fine = j + 1 < iniziEv.length ? iniziEv[j + 1] : blocchi.length;
    for (let k = ini + 1; k < fine; k++) if (eTitolo1(blocchi[k]) && !titoloEventoDi(blocchi[k])) { fine = k; break; }
    ant.eventi.push(eventoDaSezioni(sezioniEvento(blocchi.slice(ini, fine)), tab.nome, ant, trova));
  });
  collegaVoci(ant);
  return ant;
}
function rigaTesta(ev) { return ev.riga || [ev.tipo ? iconaTipo(ev.tipo) + ' ' + (TIPI_EVENTO.find(t => t.id === ev.tipo) || {}).nome : '', ev.difficolta ? 'Difficoltà: ' + ev.difficolta : '', ev.terreno ? 'Terreno: ' + ev.terreno : ''].filter(Boolean).join(' · '); }
function eventoDaSezioni(ev, nomeTab, ant, trova) {
  const titEv = `${ev.numero} — ${ev.titolo}`;
  if (!ev.stat.length) {
    const premio = leggiRighePremio(ev.premio, true); if (ev.tesoro) premio.tesoro = leggiTesoroRiga(ev.tesoro);
    return { numero: ev.numero, n: ev.n, titolo: ev.titolo, dest: 'evento', scheda: { ...schedaEventoVuota(), numero: ev.numero, titolo: ev.titolo, tipo: ev.tipo, difficolta: ev.difficolta, terreno: ev.terreno,
      descrizione: ev.descrizione.join('\n'), nota_gm: ev.nota.join('\n'), indizi: ev.indizi.join('\n'), profili: ev.profili, ricompense: premio, altro: ev.altro } };
  }
  // con stat block: un incontro (Z8-14), letto come l'Incolla della 5b
  const L = [titEv]; if (ev.riga) L.push(ev.riga);
  if (ev.descrizione.length) L.push('📖 DESCRIZIONE', ...ev.descrizione);
  const note = [...ev.nota, ...ev.altro.flatMap(a => [`**${a.titolo}**`, ...a.testo.split('\n')]), ...(ev.indizi.length ? ['**Indizi e informazioni**', ...ev.indizi] : [])];
  if (note.length) L.push('NOTA PER IL GM', ...note);
  for (const s of ev.stat) { if (s.parte) L.push(s.parte); L.push(...s.righe); }
  if (ev.premio.length || ev.tesoro) L.push('💰 RICOMPENSE', ...ev.premio.map(r => /^💰\s*TESORO/u.test(r) ? r : r), ...(ev.tesoro ? [ev.tesoro] : []));
  const r = leggiIncontro(L.join('\n'), trova), inc = r.incontro;
  inc.titolo = titEv; inc.atto = nomeTab;
  const prime = new Map(ev.stat.map(s => [normNome(leggiStatBlock(s.righe.join('\n'))[0] ? leggiStatBlock(s.righe.join('\n'))[0].scheda.nome : ''), s.righe[0]]));
  for (const p of ev.profili) {
    const k = normNome(p.nome), v = r.voci.find(x => { const n = normNome(x.nome); return n && k && (n === k || n.startsWith(k + ' ') || k.startsWith(n + ' ')); });
    if (v && v.scheda && v.stato === 'nuova') v.scheda.descrizione_estesa = testoProfilo(p);
    else inc.note = (inc.note ? inc.note + '\n' : '') + `**Profilo — ${p.nome}**\n` + testoProfilo(p).split('\n').slice(1).join('\n');
  }
  const partecipanti = r.voci.map(v => ({ chiave: aggiungiSchedaImp(ant, v, prime.get(normNome(v.nome)), titEv, trova), nome: v.nome, n: v.n, nota: v.nota }));
  return { numero: ev.numero, n: ev.n, titolo: ev.titolo, dest: 'incontro', tipo: ev.tipo, incontro: { ...inc, partecipanti } };
}
function collegaVoci(ant) {
  const voci = ant.tabella.voci, usati = new Set();
  for (const v of voci) { const k = normNome(v.titolo); const j = ant.eventi.findIndex((e, i) => !usati.has(i) && normNome(e.titolo) === k); if (j >= 0) { v.evento = j; usati.add(j); } }
  for (const v of voci) if (v.evento === undefined) { const j = ant.eventi.findIndex((e, i) => !usati.has(i) && Number.isInteger(e.n) && v.da === v.a && e.n === v.da); if (j >= 0) { v.evento = j; usati.add(j); } }
  for (const v of voci) { if (v.evento === undefined) v.evento = null; else { const e = ant.eventi[v.evento]; if (!v.tipo) v.tipo = e.tipo || (e.scheda && e.scheda.tipo) || ''; if (e.scheda && !e.scheda.tipo) e.scheda.tipo = v.tipo; if (e.scheda && !e.scheda.difficolta && v.difficolta) e.scheda.difficolta = v.difficolta; } }
  ant.eventi.forEach((e, i) => { if (!usati.has(i) && voci.length) ant.avvisi.push(`${e.numero} — ${e.titolo}: nessuna voce della tabella, diventa una scheda sciolta`); });
  for (const v of voci) if (v.evento === null && ant.eventi.length) ant.avvisi.push(`voce ${intervalloVoce(v, ant.tabella.dado)} «${v.titolo}»: nessun evento collegato (resta un testo)`);
}

// ---- JSON «schermo-eventi» v1 (Z8-17): importazione con la stessa anteprima, esportazione di una tabella con i suoi eventi
const FORMATO_EVENTI = 'schermo-eventi';
function leggiEventiJson(testo, trova) {
  let j; try { j = typeof testo === 'string' ? JSON.parse(testo) : testo; } catch (e) { throw new Error('il file non è un JSON valido'); }
  if (!j || j.formato !== FORMATO_EVENTI) throw new Error(`formato non riconosciuto (atteso ${FORMATO_EVENTI})`);
  const tj = (j.tabelle || [])[0]; if (!tj && !(j.eventi || []).length) throw new Error('il file non contiene tabelle né eventi');
  const avvisi = []; if ((j.tabelle || []).length > 1) avvisi.push(`il file ha ${j.tabelle.length} tabelle: si importa la prima`);
  const dado = tj ? (tj.dado === 'd%' || tj.dado === 100 || tj.dado === '100' ? 100 : +String(tj.dado || 20).replace(/^d/i, '')) : 20;
  if (!DADI_EVENTI.includes(dado)) throw new Error('dado della tabella non valido');
  const tab = { nome: String((tj && tj.nome) || 'Eventi importati').trim(), dado, note: String((tj && tj.note) || ''), no_ripetere: !!(tj && tj.ripetizioni === false || tj && tj.no_ripetere),
    territori: (tj && tj.territori) || [], quando: ((tj && tj.quando) || []).map(q => ({ tipo: q.tipo, ogni: q.tipo === 'riposo' ? null : +q.ogni, unita: q.tipo === 'riposo' ? null : (q.unita || 'ore'),
      perc: q.perc !== undefined && q.perc !== null ? +q.perc : null, dado: q.perc !== undefined && q.perc !== null ? null : q.dado, valori: q.perc !== undefined && q.perc !== null ? null : String(q.valori || '') })),
    non_riconosciuti: [], da_controllare: [], voci: [] };
  for (const q of tab.quando) { const e = controllaQuando(q); if (e) avvisi.push(`«Quando»: ${e}`); }
  // stat block in testo (come nei documenti)
  const blocchi = [];
  for (const x of j.schede || []) { const t = typeof x === 'string' ? x : x.testo; const b = leggiStatBlock(t || '')[0]; if (!b) { avvisi.push('uno stat block del file non si legge'); continue; }
    if (typeof x === 'object' && x.descrizione_estesa) b.scheda.descrizione_estesa = x.descrizione_estesa; else b.scheda.descrizione_estesa = b.scheda.descrizione_estesa || '';
    blocchi.push({ scheda: b.scheda, prima: String(t).split('\n')[0] }); }
  const bloccoDi = nome => blocchi.find(b => normNome(b.scheda.nome) === normNome(nome));
  const ant = { tabella: tab, eventi: [], schede: [], avvisi };
  const chiaveEv = {};
  (j.eventi || []).forEach((e, i) => {
    const numero = String(e.numero || '').trim(), titolo = String(e.titolo || '').trim() || `Evento ${i + 1}`, tit = numero ? `${numero} — ${titolo}` : titolo;
    chiaveEv[numero || '#' + (i + 1)] = i;
    const r = e.ricompense || {}, ric = { ...ricompenseVuote(), xp_extra: (r.xp_extra || []).map(x => ({ xp: +x.xp, motivo: String(x.motivo || '') })), testo: String(r.testo || ''), tesoro: r.tesoro || null };
    const tipo = TIPI_EVENTO.some(t => t.id === e.tipo) ? e.tipo : tipoDaTesto(e.tipo);
    if ((e.partecipanti || []).length) {
      const testa = rigaTesta({ tipo, difficolta: e.difficolta, terreno: e.terreno });
      const inc = { ...incontroVuoto(), titolo: tit, atto: tab.nome, descrizione: String(e.descrizione || ''), note: [testa, String(e.nota_gm || ''), ...(e.profili || []).map(p => `**Profilo — ${p.nome}**\n` + testoProfilo({ ...profiloVuoto(), ...p }).split('\n').slice(1).join('\n'))].filter(Boolean).join('\n'),
        ricompense: ric, promemoria: (e.promemoria || []).map(p => ({ round: +p.round, testo: String(p.testo) })) };
      const partecipanti = e.partecipanti.map(p => { const b = bloccoDi(p.nome), s = b ? clona(b.scheda) : null;
        const pr = (e.profili || []).find(x => s && normNome(x.nome) === normNome(s.nome)); if (pr && s && !s.descrizione_estesa) s.descrizione_estesa = testoProfilo({ ...profiloVuoto(), ...pr });
        return { chiave: aggiungiSchedaImp(ant, { nome: s ? s.nome : p.nome, scheda: s }, b ? b.prima : '', tit, trova), nome: s ? s.nome : p.nome, n: Math.max(1, +p.n || 1), nota: String(p.nota || '') }; });
      ant.eventi.push({ numero, n: parseInt(numero.replace(/\D+/g, ''), 10), titolo, dest: 'incontro', tipo, incontro: { ...inc, partecipanti } });
    } else ant.eventi.push({ numero, n: parseInt(numero.replace(/\D+/g, ''), 10), titolo, dest: 'evento', scheda: { ...schedaEventoVuota(), numero, titolo, tipo, difficolta: String(e.difficolta || ''), terreno: String(e.terreno || ''),
      descrizione: String(e.descrizione || ''), nota_gm: String(e.nota_gm || ''), indizi: String(e.indizi || ''), profili: (e.profili || []).map(p => ({ ...profiloVuoto(), ...p })), ricompense: ric, altro: (e.altro || []).map(a => ({ titolo: String(a.titolo || ''), testo: String(a.testo || '') })) } });
  });
  for (const v of (tj && tj.voci) || []) {
    const x = { da: +v.da, a: +(v.a !== undefined ? v.a : v.da), titolo: String(v.titolo || ''), testo: String(v.testo || ''), tipo: TIPI_EVENTO.some(t => t.id === v.tipo) ? v.tipo : tipoDaTesto(v.tipo), difficolta: String(v.difficolta || ''),
      dove: String(v.dove || ''), territori: v.territori || [], ripetibile: !!v.ripetibile, note: String(v.note || ''), porta: { tipo: 'testo' }, evento: null };
    if (v.evento !== undefined && v.evento !== null) { const k = chiaveEv[String(v.evento)]; if (k === undefined) avvisi.push(`voce ${x.da}-${x.a}: l'evento «${v.evento}» non c'è nel file`); else x.evento = k; }
    else if ((v.creature || []).length) x.porta = { tipo: 'creature', creature: v.creature.map(p => { const t = trova ? trova(p.nome) : null; return { nome: String(p.nome), dadi: String(p.dadi || '1'), rif: t ? t.rif : null }; }) };
    tab.voci.push(x);
  }
  // le creature delle voci senza scheda si creano dagli stat block del file
  for (const v of tab.voci) if (v.porta.tipo === 'creature') for (const p of v.porta.creature) if (!p.rif) { const b = bloccoDi(p.nome); if (b) p.chiave = aggiungiSchedaImp(ant, { nome: b.scheda.nome, scheda: clona(b.scheda) }, b.prima, `voce ${v.da}-${v.a}`, trova); }
  ant.eventi.forEach((e, i) => { if (tab.voci.length && !tab.voci.some(v => v.evento === i)) avvisi.push(`${e.numero ? e.numero + ' — ' : ''}${e.titolo}: nessuna voce della tabella, diventa una scheda sciolta`); });
  return ant;
}
function esportaEventi(camp, tabId, schedaDi) {
  const t = tabellaDi(camp, tabId), eventi = [], schede = new Map(), chiavi = {};
  const aggScheda = rif => { const s = rif && schedaDi ? schedaDi(rif) : null; if (s && !schede.has(s.nome)) schede.set(s.nome, { testo: testoStatBlock({ ...s, descrizione_estesa: '' }, { xp: true }), descrizione_estesa: s.descrizione_estesa || '' }); };
  const evDaScheda = s => ({ numero: s.numero, titolo: s.titolo, tipo: s.tipo, difficolta: s.difficolta, terreno: s.terreno, descrizione: s.descrizione, nota_gm: s.nota_gm, indizi: s.indizi,
    profili: s.profili, ricompense: s.ricompense, altro: s.altro });
  const chiave = (k, fn) => { if (chiavi[k] === undefined) { const e = fn(); if (!e.numero) e.numero = '#' + (eventi.length + 1); chiavi[k] = e.numero; eventi.push(e); } return chiavi[k]; };
  const voci = t.voci.map(v => {
    const x = { da: v.da, a: v.a, titolo: v.titolo, tipo: v.tipo, difficolta: v.difficolta, dove: v.dove, territori: v.territori, ripetibile: v.ripetibile, note: v.note, testo: v.testo };
    if (v.porta.tipo === 'evento') { const s = camp.eventi.schede.find(y => y.id === v.porta.id); if (s) x.evento = chiave('e' + s.id, () => evDaScheda(s)); }
    if (v.porta.tipo === 'incontro') { const inc = camp.incontri.find(y => y.id === v.porta.id);
      if (inc) x.evento = chiave('i' + inc.id, () => { const m = inc.titolo.match(RE_EVENTO); inc.partecipanti.forEach(p => aggScheda(p.rif));
        return { numero: m ? m[1] : '', titolo: m ? m[4] : inc.titolo, tipo: v.tipo, descrizione: inc.descrizione, nota_gm: inc.note, ricompense: inc.ricompense, promemoria: inc.promemoria,
          partecipanti: inc.partecipanti.map(p => ({ nome: p.nome, n: p.n, nota: p.nota || '' })) }; }); }
    if (v.porta.tipo === 'creature') { x.creature = v.porta.creature.map(p => ({ nome: p.nome, dadi: p.dadi })); v.porta.creature.forEach(p => aggScheda(p.rif)); }
    return x;
  });
  for (const s of camp.eventi.schede.filter(y => y.tabella === t.id)) chiave('e' + s.id, () => evDaScheda(s));
  return JSON.stringify({ formato: FORMATO_EVENTI, versione: 1, tabelle: [{ nome: t.nome, dado: nomeDado(t.dado), note: t.note, no_ripetere: t.no_ripetere, territori: t.territori,
    quando: t.quando.map(q => q.tipo === 'riposo' ? { tipo: q.tipo, ...(q.perc !== null ? { perc: q.perc } : { dado: q.dado, valori: q.valori }) } : { tipo: q.tipo, ogni: q.ogni, unita: q.unita, ...(q.perc !== null ? { perc: q.perc } : { dado: q.dado, valori: q.valori }) }), voci }],
    eventi, schede: [...schede.values()] }, null, 1);
}
// «Crea tutto» (Z8-16): le schede del bestiario sono già state create dalla pagina (ant.schede[].rif); opz: { sostituisci: id della tabella | null, nome }
function applicaImportazione(camp, ant, opz = {}) {
  let c = clona(camp); c.eventi = c.eventi || { tabelle: [], schede: [], attesa: [] };
  const vecchia = opz.sostituisci ? tabellaDi(c, opz.sostituisci) : null, T = ant.tabella;
  const nome = vecchia ? vecchia.nome : String(opz.nome || T.nome).trim() || 'Eventi importati';
  const tabId = vecchia ? vecchia.id : prossimoId(c, 'tb');
  if (vecchia) { c.eventi.schede = c.eventi.schede.filter(s => s.tabella !== vecchia.id); c.incontri = c.incontri.filter(i => !(i.da_tabella === vecchia.id && i.stato !== 'giocato')); }
  const rifDi = k => { const s = ant.schede.find(x => x.chiave === k); return s && s.rif ? s.rif : null; };
  const nomeDi = (k, n) => { const s = ant.schede.find(x => x.chiave === k); return s && s.nome_finale ? s.nome_finale : n; };
  const porte = ant.eventi.map(e => {
    if (e.dest === 'evento') { const id = prossimoId(c, 'ev'); c.eventi.schede.push({ ...schedaEventoVuota(), ...clona(e.scheda), id, tabella: tabId }); return { tipo: 'evento', id }; }
    const inc = { ...clona(e.incontro), atto: nome, da_tabella: tabId, id: '', partecipanti: e.incontro.partecipanti.map(p => ({ rif: rifDi(p.chiave), nome: nomeDi(p.chiave, p.nome), n: p.n, nota: p.nota || '', modo: 'tipo', nascosto: false, nomeTv: '', imp: false })) };
    c = salvaIncontro(c, inc); return { tipo: 'incontro', id: c.incontri[c.incontri.length - 1].id };
  });
  const voci = T.voci.map(v => { const x = { ...clona(v), id: prossimoId(c, 'vo') }; delete x.evento;
    if (v.evento !== null && v.evento !== undefined && porte[v.evento]) x.porta = porte[v.evento];
    if (x.porta.tipo === 'creature') x.porta.creature = x.porta.creature.map(p => ({ nome: p.chiave ? nomeDi(p.chiave, p.nome) : p.nome, dadi: p.dadi, rif: p.rif || (p.chiave ? rifDi(p.chiave) : null) }));
    if (vecchia) { const w = vecchia.voci.find(y => y.da === v.da && y.a === v.a); if (w) x.territori = w.territori; }
    return x; });
  const t = { id: tabId, nome, dado: T.dado, note: T.note, no_ripetere: T.no_ripetere, territori: vecchia ? vecchia.territori : (T.territori || []), territorio: vecchia ? vecchia.territorio : '',
    quando: T.quando, voci, origine: 'importata', auto: false,
    uscite: vecchia ? voci.filter(x => vecchia.voci.some(w => w.da === x.da && w.a === x.a && vecchia.uscite.includes(w.id))).map(x => x.id) : [] };
  c = salvaTabella(c, t);
  log(c, `Eventi: importata la tabella «${nome}» (${voci.length} voci, ${porte.filter(p => p.tipo === 'evento').length} schede evento, ${porte.filter(p => p.tipo === 'incontro').length} incontri)${vecchia ? ' al posto della precedente' : ''}`);
  return { camp: c, tabella: tabId };
}

// ================================================================== AH: contatori temporanei sulla TV (design doc v29)
// { id, nome, valore, unita: round|minuti|ore|mano, dir: -1 scende | 1 sale, nascondi (numero), pausa, rif (R di partenza), turnoDi (riga), scaduto (R) }
const UNITA_CTV = { round: 1, minuti: ROUND_MIN, ore: ROUND_ORA, mano: 0 };
const NOMI_CTV = { round: ['round', 'round'], minuti: ['minuto', 'minuti'], ore: ['ora', 'ore'], mano: ['', ''] };
const MAX_CTV_TV = 4;
function controllaCTV(d) {
  const nome = String(d.nome || '').trim(); if (!nome) throw new Error('scrivi il nome del contatore per i giocatori');
  const unita = d.unita || 'round'; if (!(unita in UNITA_CTV)) throw new Error('unità del contatore non valida');
  const dir = d.dir === 1 ? 1 : -1;
  if (!(Number.isInteger(d.valore) && d.valore >= (dir < 0 ? 1 : 0))) throw new Error(dir < 0 ? 'il valore del contatore deve essere almeno 1' : 'valore del contatore non valido');
  return { nome, valore: d.valore, unita, dir, nascondi: !!d.nascondi };
}
const modelloCTV = k => ({ nome: k.nome, valore: k.valore, unita: k.unita, dir: k.dir, nascondi: !!k.nascondi });
function testoValoreCTV(k) { if (k.unita === 'mano') return String(k.valore); const u = NOMI_CTV[k.unita]; return `${k.valore} ${k.valore === 1 ? u[0] : u[1]}`; }
function aggiungiCTV(c, d) {
  const k = { id: prossimoId(c, 'tv'), ...controllaCTV(d), pausa: false, rif: c.tempo.R, turnoDi: null, scaduto: null };
  c.contatori_tv = c.contatori_tv || []; c.contatori_tv.push(k);
  log(c, `Contatore TV: ${k.nome} ${testoValoreCTV(k)}${k.dir > 0 ? ' (sale)' : ''}`); return k;
}
function salvaContatoreTV(camp, d) {
  const c = clona(camp); c.contatori_tv = c.contatori_tv || [];
  const cb = c.combattimento, turnoDi = d.turnoDi || null;
  if (turnoDi && !((d.unita || 'round') === 'round' && cb && cb.righe[turnoDi])) throw new Error('«al turno di…» vale solo per i round, in combattimento');
  let k;
  if (d.id) {
    k = c.contatori_tv.find(x => x.id === d.id); if (!k) throw new Error('contatore non trovato');
    const n = controllaCTV(d), cambiaPasso = n.unita !== k.unita || turnoDi !== k.turnoDi;
    Object.assign(k, n); if (cambiaPasso) k.rif = c.tempo.R; k.scaduto = null;
  } else k = aggiungiCTV(c, d);
  k.turnoDi = turnoDi;
  return c;
}
function trovaCTV(c, id) { const k = (c.contatori_tv || []).find(x => x.id === id); if (!k) throw new Error('contatore non trovato'); return k; }
function scadeCTV(c, k, R) {
  k.valore = 0; k.scaduto = R;
  c.coda.push({ id: prossimoId(c, 'q'), R, tipo: 'contatore', testo: `Contatore TV «${k.nome}»: scaduto.` });
  log(c, `Contatore TV: ${k.nome} scaduto`);
}
// passo di un contatore: k volte nel suo verso
function passoCTV(c, k, n, R) {
  if (n <= 0 || k.scaduto !== null) return;
  if (k.dir > 0) { k.valore += n; return; }
  k.valore = Math.max(0, k.valore - n); if (k.valore === 0) scadeCTV(c, k, R);
}
function cambiaContatoreTV(camp, id, a) {
  const c = clona(camp), k = trovaCTV(c, id), v = a.valore !== undefined ? a.valore : k.valore + (a.delta || 0);
  if (!Number.isInteger(v)) throw new Error('valore non valido');
  k.valore = Math.max(0, v);
  if (k.dir < 0 && k.valore === 0) { if (k.scaduto === null) scadeCTV(c, k, c.tempo.R); }
  else k.scaduto = null;
  return c;
}
function pausaContatoreTV(camp, id, pausa) { const c = clona(camp), k = trovaCTV(c, id); k.pausa = !!pausa; if (!pausa) k.rif = c.tempo.R; return c; }
function togliContatoreTV(camp, id) { const c = clona(camp), k = trovaCTV(c, id); c.contatori_tv = c.contatori_tv.filter(x => x !== k); log(c, `Contatore TV tolto: ${k.nome}`); return c; }
// il riferimento «al turno di…» vale finché la riga è nell'ordine
function ancoraCTV(c, k) { const cb = c.combattimento; return k.unita === 'round' && k.turnoDi && cb && cb.ordine.includes(k.turnoDi) ? k.turnoDi : null; }
// l'orologio che avanza (chiamata da avanza): via gli scaduti da almeno un round, poi i passi
function contatoriTVTempo(c, da, a, daTurno) {
  if (a <= da || !(c.contatori_tv || []).length) return;
  const via = c.contatori_tv.filter(k => k.scaduto !== null && a > k.scaduto);
  if (via.length) c.contatori_tv = c.contatori_tv.filter(k => !via.includes(k));
  for (const k of c.contatori_tv) {
    const U = UNITA_CTV[k.unita]; if (!U || k.pausa) continue;
    if (daTurno && ancoraCTV(c, k)) continue; // scende all'inizio del turno della sua creatura
    passoCTV(c, k, Math.floor((a - k.rif) / U) - Math.floor((da - k.rif) / U), a);
  }
}
function inizioTurnoCTV(c, rigaId) {
  for (const k of c.contatori_tv || []) if (!k.pausa && ancoraCTV(c, k) === rigaId) passoCTV(c, k, 1, c.tempo.R);
}
function fineCombattimentoCTV(c) {
  const via = (c.contatori_tv || []).filter(k => k.unita === 'round');
  if (!via.length) return;
  c.contatori_tv = c.contatori_tv.filter(k => !via.includes(k));
  log(c, `Contatori TV tolti a fine combattimento: ${via.map(k => k.nome).join(', ')}`);
}
// ordine di scadenza: scaduti, poi quelli che scendono col tempo (meno tempo prima), a mano, quelli che salgono
function ordinaCTV(lista) {
  const chiave = k => k.scaduto !== null ? [0, 0] : k.dir < 0 && UNITA_CTV[k.unita] ? [1, k.valore * UNITA_CTV[k.unita]] : k.dir < 0 ? [2, k.valore] : [3, 0];
  return lista.map((k, i) => ({ k, i, c: chiave(k) })).sort((a, b) => a.c[0] - b.c[0] || a.c[1] - b.c[1] || a.i - b.i).map(x => x.k);
}
function contatoriTVSchermo(c) {
  return ordinaCTV(c.contatori_tv || []).slice(0, MAX_CTV_TV).map(k => ({ nome: k.nome, testo: k.scaduto !== null ? 'Scaduto' : k.nascondi ? '' : testoValoreCTV(k),
    scaduto: k.scaduto !== null, ultimo: k.scaduto === null && k.dir < 0 && k.valore === 1, pausa: k.pausa && k.scaduto === null }));
}
// nell'app: come scende («al turno di Aria», «al cambio di round», «ogni minuto»…)
function descriviCTV(c, k) {
  const cb = c.combattimento, r = k.turnoDi && cb && cb.righe[k.turnoDi];
  const verso = k.dir < 0 ? 'scende' : 'sale';
  if (k.unita === 'mano') return `a mano, ${verso}`;
  if (k.unita === 'round') return r ? `${verso} all'inizio del turno di ${etichetta(r)}` : `${verso} al cambio di round`;
  return `${verso} ogni ${NOMI_CTV[k.unita][0]}`;
}
function salvaContatoriTVInIncontro(camp) {
  const c = clona(camp), cb = c.combattimento; if (!cb || !cb.incontro) throw new Error('il combattimento non viene da un incontro');
  const inc = c.incontri.find(x => x.id === cb.incontro); if (!inc) throw new Error('incontro non trovato');
  inc.contatori_tv = (c.contatori_tv || []).filter(k => k.scaduto === null).map(modelloCTV); log(c, `Contatori TV salvati nell'incontro «${inc.titolo}»`); return c;
}
// testo dell'incontro: «- Il ponte crolla: 3 round · sale · numero nascosto»
function rigaCTV(k) { return `- ${k.nome}: ${testoValoreCTV(k)}${k.unita === 'mano' ? ' (a mano)' : ''}${k.dir > 0 ? ' · sale' : ''}${k.nascondi ? ' · numero nascosto' : ''}`; }
function leggiRigaCTV(t) {
  const m = String(t).trim().match(/^[-•]?\s*(.+?)\s*:\s*(\d+)\s*(round|minut[oi]|or[ae])?\s*(\(a mano\))?\s*((?:·\s*[^·]+)*)$/i);
  if (!m) return null;
  const u = !m[3] ? (m[4] ? 'mano' : 'round') : /^round$/i.test(m[3]) ? 'round' : /^minut/i.test(m[3]) ? 'minuti' : 'ore', extra = (m[5] || '').toLowerCase();
  try { return modelloCTV(controllaCTV({ nome: m[1], valore: +m[2], unita: u, dir: /\bsale\b/.test(extra) ? 1 : -1, nascondi: /nascost/.test(extra) })); } catch (e) { return null; }
}

return { FORMATO, ROUND_MIN, ROUND_ORA, ROUND_GIORNO, SCHEDA_VUOTA, IMPOSTAZIONI, clona,
  d, valoreD20, tira, calendarioReale, lunghezzaAnno, controllaCalendario, dataDaGiornoAnno, giornoAnnoDaData, scomponi, tempoAssoluto,
  formatoData, formatoDurata, durataInRound, stagione, esitoMeteo, effettiMeteo, tiraMeteo, impostaMeteo, scegliOpzioneMeteo, cambiaZona,
  meteoCorrente, nomeZona, nomeStagione, vociAllOra, vociDelGiorno, statoMare, prediciTempo, impostaInizioDurata, impostaVariante, nuovaZonaGallerie, zonaDi, ZONE_VECCHIE,
  creaCampagna, duplicaCampagna, esporta, importa, migra, mostriUsati, condiviseUsate,
  aggiungiPG, modificaPG, rimuoviPG, controllaScheda, danno, dannoNonLetale, statoNonLetali, cura, pfTemporanei, rifiatare, puntoEroe, valoriPG,
  avanza, vaiA, riposo, consumoGiornaliero, bastanoPer, modificaScorta, impostaAccompagnatori, togliDallaCoda,
  risolviRazionamento, razionamentoAperto, puoRiposare, datiRazionamento, consumatori, fabbisogno, moltiplicatoreAcqua, numeroAccompagnatori, impostaRecipienti,
  aggiungiAccompagnatore, modificaAccompagnatore, togliAccompagnatore, aggiungiAnimale, modificaAnimale, togliAnimale, nomePadrone, partecipanteCompagnia, TIPI_ANIMALE,
  infoForaggiare, esitoForaggiare, foraggia, haForaggiato, quotaForaggio, motivoNeve, sciogliNeve, bolliAcqua, purificaAcqua, NOMI_SCORTA,
  tiroIniziativa, avviaCombattimento, comando, indietro, fineCombattimento, attuale, etichetta, attivaTimer, timerLetture, mmss,
  UNITA_ROUND, EFFETTI_COND, aggiungiMalus, togliMalus, descriviMalus, descriviDurata, nomeEsteso, esitoPromemoria, doseAggiuntiva, togliDallaCodaId, risolviMorte,
  scomponiFerita, descriviComponente, attaccaFerita, feritaDaTabella, mettiUltimo, curaDiretta, cerusico, spendiRoundCompleto, rigaFermare, conStoria, massimi, divisoreOrgano, amputazioniAttive, tiraEffetto, normalizza,
  XP_GS, migliaia, MEDIE_DV, TAGLIE_PNG, CLASSI, ABIL_CAR, TATTICHE, schedaVuota, guidaVuota, nomeProprio, tettoSintonia, gsDaLivello, xpDi, leggiStatBlock, calcolaGuida, applicaGuida,
  segnalazioni, sommaScomposizione, testoStatBlock, nuovaScheda, salvaScheda, cercaSchede, salvaPNG, eliminaPNG, unisciMostri, incontroVuoto, salvaIncontro, duplicaIncontro,
  eliminaIncontro, cartelle, xpIncontro, nemicoDaPartecipante, pfDaScheda, dannoRiga, curaRiga, separaPerFerita, faticaFinita, tatticheTurno, promemoriaRound,
  usaStrumenti, anteprimaCondizione, divisioneLivelli, tiroConfuso, CONFUSO, fallimentoCritico, descriviFallimento, applicaFallimento, DIREZIONI,
  bonusEffettivi, motivoNonConta, salvaModello, eliminaModello, tiraDadi, testoTiro, ripetiTiro,
  aggiungiLuce, accendiLuce, spegniLuce, ricaricaLuce, riparoLuce, togliLuce, controllaLuci, motivoSpegne, nomeChiLuce, infoLuce, infoDi, FIAMME_PERS,
  aggiungiPromemoria, togliPromemoria, togliPromemoriaRound, salvaPromemoriaInIncontro, tipoLog, iniziaSessione, righeLog, testoLog,
  usaProntuario, AREE_GUIDA, areeGuida, impostaContatore, usaMedicinali, puoProntoSoccorso, prontoSoccorso, fermaSanguinamento, trattaVeleno, trattaMalattia,
  risolviRaccolta, misturaDi, nomeMistura, bloccoMistura, preparaMistura, metriVelocita, kmhPiedi, suoloProposto, moltMarcia, cdOrientarsi,
  avviaMarcia, rispondiMarcia, controllaRighe, dadiCaduta, caduta, applicaCaduta,
  trattieniFiato, menoUnRound, pericoloPronto, cdRiparare, riparaOggetto, artigiano, moneta, locanda, bevanda, stallaggio,
  nomeTvDi, statoTV, cartaMeteoTV, tvVisibile, f10Attivo, esportaBestiario, importaPNG,
  DV_CLASSI, DADI_DV, dvClasse, testoClassi, riserveMax, sincronizzaClassi, riservaRif, testoRiserva, sceltaRifiatare,
  UNITA_CONT, NOMI_UNITA, RICARICHE, salvaContatore, eliminaContatore, cambiaContatore, ricaricaContatore, pausaContatore, descriviTempoCont,
  TIPI_MOSTRO, tipoDi, sottotipiDi, luoghiAmbiente, etichetteAuto, tutteEtichette, ordinaSchede, contaTipi, contaEtichette,
  ricompenseVuote, migraIncontro, xpExtra, impostaOrdineIncontri, spostaIncontro, testoIncontro, testoTesoro, leggiIncontro, normNome,
  TIPI_EVENTO, DADI_EVENTI, CAMPI_PROFILO, GRUPPI_PROFILO, iconaTipo, nomeDado, fmtNum, tipoDaTesto, profiloVuoto, schedaEventoVuota, tabellaVuota, oreQuando, controllaQuando, valoriDado, testoQuando,
  esitoProbabilita, controllaVoci, intervalloVoce, salvaTabella, eliminaTabella, impostaAuto, impostaTerritorio, azzeraUscite, salvaSchedaEvento, eliminaSchedaEvento, segnaEventoGiocato, titoloEvento,
  tabellaDallaGuida, tiraVoce, nomeVoce, tiraEvento, rispondiEvento, eventiInfo, riprendiRiposo, interrompiRiposo, migraEventi,
  UNITA_CTV, NOMI_CTV, MAX_CTV_TV, salvaContatoreTV, cambiaContatoreTV, pausaContatoreTV, togliContatoreTV, contatoriTVSchermo, descriviCTV, testoValoreCTV, salvaContatoriTVInIncontro, rigaCTV, leggiRigaCTV,
  tiriNuovi, statoQuando, oreMarciaEventi, voceZip, leggiDocxXml, leggiEventiDocx, leggiProfilo, testoProfilo, leggiRighePremio, leggiTesoroRiga, leggiEventiJson, esportaEventi, applicaImportazione, FORMATO_EVENTI };
})();
if (typeof module !== 'undefined') module.exports = Motore;
