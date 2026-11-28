// Gera os Lottie do Conversa a partir do roteiro do artboard (animacao/artboard.html):
// as formas, os tempos e as curvas vêm de lá, então o Lottie é igual à prévia aprovada.
// Uso: node gerar-lottie.mjs
//
// Saída (em animacao/):
//   conversa-splash.json / .lottie   A: ícone completo, 512×512, 60 fps, 264 quadros
//                                     (marcadores "entrada" 0–120 e "loop" 120–264), fundo transparente
//   conversa-cabeca.json / .lottie   B: só a cabeça, 512×512, 60 fps, 156 quadros em loop
import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { deflateRawSync } from 'node:zlib'

const pasta = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const FPS = 60

// ---------- O roteiro, tirado do artboard ----------
const html = readFileSync(join(pasta, 'artboard.html'), 'utf8')
const js = html.match(/<script>([\s\S]*?)<\/script>/)[1].split('// ---------- Montagem da página ----------')[0]
const R = new Function(
  js +
    '\nreturn { A, B, estado, padrao, boca, CORPO_SEM_CRISTA, PENA1, PENA2, CABECA_SEM_CRISTA, BARRIGA, BICO, MANDIBULA, ASA, PENAS1, PENAS2, BALAO }',
)()

// ---------- Caminho SVG → forma do Lottie ----------
function arcoParaCubicas(x1, y1, rx, ry, fi, grande, horario, x2, y2) {
  const rad = (fi * Math.PI) / 180, cos = Math.cos(rad), sen = Math.sin(rad)
  const dx = (x1 - x2) / 2, dy = (y1 - y2) / 2
  const x1p = cos * dx + sen * dy, y1p = -sen * dx + cos * dy
  let l = (x1p * x1p) / (rx * rx) + (y1p * y1p) / (ry * ry)
  if (l > 1) { rx *= Math.sqrt(l); ry *= Math.sqrt(l) }
  const sinal = grande === horario ? -1 : 1
  const num = rx * rx * ry * ry - rx * rx * y1p * y1p - ry * ry * x1p * x1p
  const co = sinal * Math.sqrt(Math.max(0, num / (rx * rx * y1p * y1p + ry * ry * x1p * x1p)))
  const cxp = (co * rx * y1p) / ry, cyp = (-co * ry * x1p) / rx
  const cx = cos * cxp - sen * cyp + (x1 + x2) / 2, cy = sen * cxp + cos * cyp + (y1 + y2) / 2
  const ang = (ux, uy, vx, vy) => Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy)
  const t1 = ang(1, 0, (x1p - cxp) / rx, (y1p - cyp) / ry)
  let dt = ang((x1p - cxp) / rx, (y1p - cyp) / ry, (-x1p - cxp) / rx, (-y1p - cyp) / ry)
  if (!horario && dt > 0) dt -= 2 * Math.PI
  if (horario && dt < 0) dt += 2 * Math.PI
  const n = Math.ceil(Math.abs(dt) / (Math.PI / 2))
  const passo = dt / n, k = (4 / 3) * Math.tan(passo / 4)
  const ponto = (t) => [cx + rx * Math.cos(t) * cos - ry * Math.sin(t) * sen, cy + rx * Math.cos(t) * sen + ry * Math.sin(t) * cos]
  const deriv = (t) => [-rx * Math.sin(t) * cos - ry * Math.cos(t) * sen, -rx * Math.sin(t) * sen + ry * Math.cos(t) * cos]
  const segs = []
  for (let i = 0; i < n; i++) {
    const a = t1 + i * passo, b = a + passo
    const p0 = ponto(a), p1 = ponto(b), d0 = deriv(a), d1 = deriv(b)
    segs.push([[p0[0] + k * d0[0], p0[1] + k * d0[1]], [p1[0] - k * d1[0], p1[1] - k * d1[1]], p1])
  }
  return segs
}

function forma(d, { juntar = true } = {}) {
  const tok = d.match(/[MLCQAZ]|-?\d*\.?\d+(?:e-?\d+)?/gi)
  let i = 0, cmd = null
  const num = () => Number(tok[i++])
  const v = [], ent = [], sai = []
  let atual = null
  const cubica = (c1, c2, p) => {
    sai[sai.length - 1] = [c1[0] - atual[0], c1[1] - atual[1]]
    v.push(p); ent.push([c2[0] - p[0], c2[1] - p[1]]); sai.push([0, 0])
    atual = p
  }
  while (i < tok.length) {
    if (/[A-Z]/i.test(tok[i])) cmd = tok[i++]
    if (cmd === 'M') { atual = [num(), num()]; v.push(atual); ent.push([0, 0]); sai.push([0, 0]); cmd = 'L' }
    else if (cmd === 'L') { const p = [num(), num()]; cubica(atual, p, p) }
    else if (cmd === 'C') { const c1 = [num(), num()], c2 = [num(), num()], p = [num(), num()]; cubica(c1, c2, p) }
    else if (cmd === 'Q') {
      const q = [num(), num()], p = [num(), num()], a = atual
      cubica([a[0] + (2 / 3) * (q[0] - a[0]), a[1] + (2 / 3) * (q[1] - a[1])], [p[0] + (2 / 3) * (q[0] - p[0]), p[1] + (2 / 3) * (q[1] - p[1])], p)
    } else if (cmd === 'A') {
      const rx = num(), ry = num(), fi = num(), grande = num(), horario = num(), p = [num(), num()]
      for (const [c1, c2, q] of arcoParaCubicas(atual[0], atual[1], rx, ry, fi, grande, horario, p[0], p[1])) cubica(c1, c2, q)
    } else if (cmd === 'Z') {
      const ult = v.length - 1
      if (juntar && ult > 0 && Math.hypot(v[ult][0] - v[0][0], v[ult][1] - v[0][1]) < 0.01) {
        ent[0] = ent[ult]; v.pop(); ent.pop(); sai.pop()
      }
      cmd = null
    } else throw new Error('comando de caminho não tratado: ' + cmd)
  }
  const r = (p) => p.map((x) => Math.round(x * 100) / 100)
  return { i: ent.map(r), o: sai.map(r), v: v.map(r), c: true }
}

// ---------- Propriedades animadas ----------
const arred = (x) => Math.round(x * 1000) / 1000
const fixo = (k) => ({ a: 0, k })
// série de valores por quadro → quadros-chave lineares, só onde a reta não basta
function animado(serie, eps = 0.02) {
  const vet = serie.map((x) => (Array.isArray(x) ? x : [x]))
  const dims = vet[0].length
  if (vet.every((x) => x.every((c, d) => Math.abs(c - vet[0][d]) < eps))) return fixo(Array.isArray(serie[0]) ? serie[0].map(arred) : arred(serie[0]))
  const manter = [0]
  let k = 0
  for (let j = 2; j < vet.length; j++) {
    let cabe = true
    for (let m = k + 1; m < j && cabe; m++) {
      const f = (m - k) / (j - k)
      for (let d = 0; d < dims; d++) if (Math.abs(vet[k][d] + (vet[j][d] - vet[k][d]) * f - vet[m][d]) > eps) cabe = false
    }
    if (!cabe) { manter.push(j - 1); k = j - 1 }
  }
  manter.push(vet.length - 1)
  const lin = { o: { x: Array(dims).fill(0), y: Array(dims).fill(0) }, i: { x: Array(dims).fill(1), y: Array(dims).fill(1) } }
  return {
    a: 1,
    k: manter.map((q, n) => (n < manter.length - 1 ? { t: q, s: vet[q].map(arred), ...lin } : { t: q, s: vet[q].map(arred) })),
  }
}
// liga/desliga (opacidade do brilho do olho): quadros "hold"
function degraus(serie) {
  const k = []
  serie.forEach((x, q) => { if (q === 0 || x !== serie[q - 1]) k.push({ t: q, s: [x], h: 1 }) })
  return k.length === 1 ? fixo(serie[0]) : { a: 1, k }
}
// forma animada (a boca): um quadro-chave por quadro em que ela muda
function formaAnimada(formas) {
  const k = []
  formas.forEach((f, q) => {
    const s = JSON.stringify(f)
    if (q === 0 || s !== JSON.stringify(formas[q - 1]) || q === formas.length - 1) k.push({ t: q, s: [f], o: { x: [0], y: [0] }, i: { x: [1], y: [1] } })
  })
  delete k[k.length - 1].o; delete k[k.length - 1].i
  return { a: 1, k }
}

// ---------- Peças do Lottie ----------
const cor = (h) => [1, 3, 5].map((i) => Math.round((parseInt(h.slice(i, i + 2), 16) / 255) * 1000) / 1000)
const preenche = (h) => ({ ty: 'fl', nm: 'cor', c: fixo([...cor(h), 1]), o: fixo(100), r: 1 })
function degrade(paradas, s, e, tipo = 1, alfas = null) {
  const k = paradas.flatMap(([pos, h]) => [pos, ...cor(h)])
  const g = { ty: 'gf', nm: 'degradê', o: fixo(100), r: 1, s: fixo(s), e: fixo(e), t: tipo, g: { p: paradas.length, k: fixo(alfas ? [...k, ...alfas.flat()] : k) } }
  if (tipo === 2) { g.h = fixo(0); g.a = fixo(0) }
  return g
}
const tr = (o = {}) => ({
  ty: 'tr', p: o.p ?? fixo([0, 0]), a: o.a ?? fixo([0, 0]), s: o.s ?? fixo([100, 100]), r: o.r ?? fixo(0), o: o.o ?? fixo(100), sk: fixo(0), sa: fixo(0),
})
const grupo = (nm, itens, t = {}) => ({ ty: 'gr', nm, it: [...itens, tr(t)] })
const caminho = (d, nm = 'forma') => ({ ty: 'sh', nm, ks: fixo(forma(d)) })
const elipse = (cx, cy, rx, ry) => ({ ty: 'el', nm: 'elipse', p: fixo([cx, cy]), s: fixo([rx * 2, ry * 2]) })
const retangulo = (w, h, raio) => ({ ty: 'rc', nm: 'retângulo', p: fixo([w / 2, h / 2]), s: fixo([w, h]), r: fixo(raio) })

let indice = 0
function camada(nm, tipo, { pai, t = {}, formas, mascara, ref, efeitos, quadros }) {
  const c = {
    ddd: 0, ind: ++indice, ty: tipo, nm, sr: 1,
    ks: { o: t.o ?? fixo(100), r: t.r ?? fixo(0), p: t.p ?? fixo([0, 0, 0]), a: t.a ?? fixo([0, 0, 0]), s: t.s ?? fixo([100, 100, 100]) },
    ao: 0, ip: 0, op: quadros, st: 0, bm: 0,
  }
  if (pai) c.parent = pai.ind
  if (formas) c.shapes = formas
  if (mascara) { c.hasMask = true; c.masksProperties = [{ inv: false, mode: 'a', pt: mascara, o: fixo(100), x: fixo(0), nm: 'máscara' }] }
  if (ref) { c.refId = ref; c.w = 1024; c.h = 1024 }
  if (efeitos) c.ef = efeitos
  return c
}
const ponto3 = (x, y) => fixo([x, y, 0])

// ---------- Séries por quadro ----------
function series(anim) {
  const n = Math.round((anim.duracao / 1000) * FPS)
  return Array.from({ length: n + 1 }, (_, q) => ({ ...R.padrao, ...R.estado(anim, (q * 1000) / FPS) }))
}
const col = (es, f) => es.map(f)

// As peças do rosto e do bico (iguais em A e B): em coordenadas do desenho original
function camadasRosto(es, pai, Q) {
  // no Lottie, o primeiro item do grupo fica por cima: o brilho vem antes da pupila
  const olho = grupo('olho', [
    grupo('brilho', [elipse(598, 300, 12, 12), preenche('#FFFFFF')], { o: degraus(col(es, (e) => (e.olho > 0.5 ? 100 : 0))) }),
    grupo('pupila', [elipse(584, 318, 42, 42), preenche('#0A1E35')]),
  ],{ a: fixo([584, 318]), p: fixo([584, 318]), s: animado(col(es, (e) => [100, Math.max(e.olho, 0.06) * 100]), 0.05) })
  const bocaF = formaAnimada(col(es, (e) => forma(R.boca(e.boca), { juntar: false })))
  const lingua = grupo('língua', [
    grupo('elipse', [elipse(702, 440, 34, 13), preenche('#E8798F')], { a: fixo([702, 440]), p: fixo([702, 440]), r: fixo(12) }),
  ], { a: fixo([646, 432]), p: fixo([646, 432]), r: animado(col(es, (e) => e.boca)) })
  return [
    camada('bico', 4, { pai, quadros: Q, t: { a: ponto3(650, 410), p: ponto3(650, 410), r: animado(col(es, (e) => -e.boca * 0.25)) },
      formas: [grupo('bico', [caminho(R.BICO), degrade([[0, '#FFFFFF'], [1, '#C7D5E3']], [632, 278], [706, 526])])] }),
    camada('mandíbula', 4, { pai, quadros: Q, t: { a: ponto3(646, 432), p: ponto3(646, 432), r: animado(col(es, (e) => e.boca)) },
      formas: [grupo('mandíbula', [caminho(R.MANDIBULA), preenche('#2A4D72')])] }),
    camada('língua', 4, { pai, quadros: Q, formas: [lingua], mascara: bocaF }),
    camada('boca', 4, { pai, quadros: Q, formas: [grupo('boca', [{ ty: 'sh', nm: 'boca', ks: bocaF }, preenche('#0A1E35')])] }),
    camada('olho', 4, { pai, quadros: Q, formas: [olho] }),
    camada('rosto', 4, { pai, quadros: Q, formas: [grupo('rosto', [elipse(578, 350, 90, 108), preenche('#FFFFFF')], { a: fixo([578, 350]), p: fixo([578, 350]), r: fixo(-14) })] }),
  ]
}
function camadasCrista(es, pai, Q, gradCorpo) {
  return [
    camada('pena de baixo', 4, { pai, quadros: Q, t: { a: ponto3(372, 232), p: ponto3(372, 232), r: animado(col(es, (e) => e.crista)) },
      formas: [grupo('pena', [caminho(R.PENA1), gradCorpo()])] }),
    camada('pena de cima', 4, { pai, quadros: Q, t: { a: ponto3(440, 170), p: ponto3(440, 170), r: animado(col(es, (e) => e.crista2)) },
      formas: [grupo('pena', [caminho(R.PENA2), gradCorpo()])] }),
  ]
}

function lottie(nm, Q, camadas, extra = {}) {
  return { v: '5.7.4', fr: FPS, ip: 0, op: Q, w: 512, h: 512, nm, ddd: 0, assets: extra.assets ?? [], layers: camadas, markers: extra.markers ?? [] }
}

// ---------- A: ícone completo (splash) ----------
function gerarA() {
  indice = 0
  const es = series(R.A), Q = es.length - 1
  const corpoA = () => degrade([[0, '#45BEF8'], [1, '#1C8FE0']], [0, 155], [0, 865])
  // dentro do papagaio (pré-composição, no espaço do desenho original)
  const cabeca = camada('cabeça (inclina)', 3, { quadros: Q, t: { a: ponto3(560, 600), p: ponto3(560, 600), r: animado(col(es, (e) => e.cabeca)) } })
  cabeca.ks.o = fixo(0)
  const internas = [
    camada('asa', 4, { quadros: Q, t: { a: ponto3(450, 450), p: ponto3(450, 450), r: animado(col(es, (e) => e.asa)) }, mascara: fixo(forma(R.ASA)),
      formas: [
        grupo('penas de baixo', [caminho(R.PENAS2), preenche('#054A98')]),
        grupo('penas do meio', [caminho(R.PENAS1), preenche('#0A64C0')]),
        grupo('asa', [caminho(R.ASA), degrade([[0, '#1478D6'], [1, '#0757AD']], [168, 425], [276, 915])]),
      ] }),
    ...camadasRosto(es, cabeca, Q),
    camada('barriga', 4, { pai: cabeca, quadros: Q, mascara: fixo(forma(R.CORPO_SEM_CRISTA)), t: { o: fixo(55) },
      formas: [grupo('barriga', [caminho(R.BARRIGA), preenche('#1580D2')])] }),
    ...camadasCrista(es, cabeca, Q, corpoA),
    camada('corpo', 4, { pai: cabeca, quadros: Q, formas: [grupo('corpo', [caminho(R.CORPO_SEM_CRISTA), corpoA()])] }),
    cabeca,
  ]
  const salvaIndice = indice
  indice = 100
  // composição principal (512): "raiz" leva o espaço de 1024 do ícone para 512, com o deslocamento do desenho
  const raiz = camada('raiz', 3, { quadros: Q, t: { p: ponto3(-24, -5), s: fixo([50, 50, 100]) } })
  raiz.ks.o = fixo(0)
  const sombra = [{
    ty: 25, nm: 'Drop Shadow', np: 8, mn: 'ADBE Drop Shadow', ix: 1, en: 1,
    ef: [
      { ty: 2, nm: 'Shadow Color', mn: 'ADBE Drop Shadow-0001', ix: 1, v: fixo([0.008, 0.063, 0.141, 1]) },
      { ty: 0, nm: 'Opacity', mn: 'ADBE Drop Shadow-0002', ix: 2, v: animado(col(es, (e) => (e.sombra > 0.02 ? e.sombra * 115 : 0)), 0.5) },
      { ty: 0, nm: 'Direction', mn: 'ADBE Drop Shadow-0003', ix: 3, v: fixo(180) },
      { ty: 0, nm: 'Distance', mn: 'ADBE Drop Shadow-0004', ix: 4, v: fixo(14) },
      { ty: 0, nm: 'Softness', mn: 'ADBE Drop Shadow-0005', ix: 5, v: fixo(32) },
      { ty: 7, nm: 'Shadow Only', mn: 'ADBE Drop Shadow-0006', ix: 6, v: fixo(0) },
    ],
  }]
  const papagaio = camada('papagaio', 0, { pai: raiz, quadros: Q, ref: 'papagaio', efeitos: sombra, t: {
    a: ponto3(470, 860),
    p: animado(col(es, (e) => [494, 784 + 0.8 * e.sobe, 0])),
    s: animado(col(es, (e) => [80 * e.papagaio, 80 * e.papagaio, 100])),
    o: animado(col(es, (e) => e.opac * 100), 0.5),
  } })
  const balao = camada('balão', 4, { pai: raiz, quadros: Q, t: {
    a: ponto3(560, 470), p: ponto3(560, 470),
    s: animado(col(es, (e) => [e.balao * 100, e.balao * 100, 100]), 0.1),
    o: animado(col(es, (e) => Math.min(1, e.balao * 2) * 100), 0.5),
  }, formas: [grupo('balão', [caminho(R.BALAO), degrade([[0, '#143A61'], [1, '#071A2F']], [230, 140], [363, 826])])] })
  void salvaIndice
  return lottie('Conversa — splash', Q, [papagaio, balao, raiz], {
    assets: [{ id: 'papagaio', nm: 'papagaio', fr: FPS, layers: internas }],
    markers: [{ tm: 0, cm: 'entrada', dr: Math.round((R.A.entrada / 1000) * FPS) }, { tm: Math.round((R.A.entrada / 1000) * FPS), cm: 'loop', dr: Q - Math.round((R.A.entrada / 1000) * FPS) }],
  })
}

// ---------- B: só a cabeça (loop) ----------
function gerarB() {
  indice = 0
  const es = series(R.B), Q = es.length - 1
  const corpoB = () => degrade([[0, '#45BEF8'], [1, '#1C8FE0']], [0, 155], [0, 592])
  const raiz = camada('raiz', 3, { quadros: Q, t: { s: fixo([50, 50, 100]) } })
  raiz.ks.o = fixo(0)
  // a cabeça ampliada: x' = 506 + 1,44 (x − 565), y' = 512 + 1,44 (y − 374)
  const zoom = camada('zoom da cabeça', 3, { pai: raiz, quadros: Q, t: { a: ponto3(565, 374), p: ponto3(506, 512), s: fixo([144, 144, 100]) } })
  zoom.ks.o = fixo(0)
  const cabeca = camada('cabeça (inclina)', 3, { pai: zoom, quadros: Q, t: { a: ponto3(520, 470), p: ponto3(520, 470), r: animado(col(es, (e) => e.cabeca)) } })
  cabeca.ks.o = fixo(0)
  const pontinho = (nm, x, kp, kd) => camada(nm, 4, { pai: raiz, quadros: Q, t: {
    a: ponto3(x, 872), p: animado(col(es, (e) => [x, 872 + e[kd], 0]), 0.1), o: animado(col(es, (e) => e[kp] * 100), 0.5),
  }, formas: [grupo(nm, [elipse(x, 872, 26, 26), preenche('#45BEF8')])] })
  const fundo = camada('fundo', 4, { pai: raiz, quadros: Q, formas: [
    grupo('brilho', [retangulo(1024, 1024, 230), degrade([[0, '#2BB8F7'], [1, '#2BB8F7']], [430, 461], [1044, 461], 2, [[0, 0.28], [1, 0]])]),
    grupo('fundo', [retangulo(1024, 1024, 230), degrade([[0, '#16406B'], [1, '#06172A']], [0, 0], [307, 1024])]),
  ] })
  return lottie('Conversa — cabeça', Q, [
    pontinho('pontinho 3', 920, 'p3', 'd3'), pontinho('pontinho 2', 850, 'p2', 'd2'), pontinho('pontinho 1', 780, 'p1', 'd1'),
    ...camadasRosto(es, cabeca, Q),
    ...camadasCrista(es, cabeca, Q, corpoB),
    camada('cabeça', 4, { pai: cabeca, quadros: Q, formas: [grupo('cabeça', [caminho(R.CABECA_SEM_CRISTA), corpoB()])] }),
    cabeca, zoom, fundo, raiz,
  ])
}

// ---------- .lottie (dotLottie: um zip com manifest.json e animations/<id>.json) ----------
const TABELA = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0 })
const crc32 = (b) => { let c = 0xffffffff; for (const x of b) c = TABELA[(c ^ x) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0 }
function zip(arquivos) {
  const locais = [], centrais = []
  let pos = 0
  for (const [nome, texto] of arquivos) {
    const dados = Buffer.from(texto), comp = deflateRawSync(dados), n = Buffer.from(nome)
    const crc = crc32(dados)
    const h = Buffer.alloc(30); h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(20, 4); h.writeUInt16LE(0x0800, 6); h.writeUInt16LE(8, 8)
    h.writeUInt32LE(crc, 14); h.writeUInt32LE(comp.length, 18); h.writeUInt32LE(dados.length, 22); h.writeUInt16LE(n.length, 26)
    const c = Buffer.alloc(46); c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(20, 4); c.writeUInt16LE(20, 6); c.writeUInt16LE(0x0800, 8); c.writeUInt16LE(8, 10)
    c.writeUInt32LE(crc, 16); c.writeUInt32LE(comp.length, 20); c.writeUInt32LE(dados.length, 24); c.writeUInt16LE(n.length, 28); c.writeUInt32LE(pos, 42)
    locais.push(h, n, comp); centrais.push(c, n)
    pos += 30 + n.length + comp.length
  }
  const central = Buffer.concat(centrais)
  const fim = Buffer.alloc(22); fim.writeUInt32LE(0x06054b50, 0); fim.writeUInt16LE(arquivos.length, 8); fim.writeUInt16LE(arquivos.length, 10)
  fim.writeUInt32LE(central.length, 12); fim.writeUInt32LE(pos, 16)
  return Buffer.concat([...locais, central, fim])
}

for (const [id, anim] of [['conversa-splash', gerarA()], ['conversa-cabeca', gerarB()]]) {
  const texto = JSON.stringify(anim)
  writeFileSync(join(pasta, `${id}.json`), texto)
  const manifesto = { version: '1', generator: 'conversa/icone/animacao/fonte/gerar-lottie.mjs', animations: [{ id, loop: id === 'conversa-cabeca', autoplay: true }] }
  writeFileSync(join(pasta, `${id}.lottie`), zip([['manifest.json', JSON.stringify(manifesto)], [`animations/${id}.json`, texto]]))
  console.log(`${id}: ${anim.op} quadros, ${(texto.length / 1024).toFixed(1)} KB (.json)`)
}
