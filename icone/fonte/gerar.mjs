// Gera o ícone do Conversa: os SVGs de cada plataforma e os PNG/ICO.
// Uso: node gerar.mjs <pasta com node_modules (@resvg/resvg-js, png-to-ico)>
import { createRequire } from 'node:module'
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const ferramentas = resolve(process.argv[2] ?? '.')
const req = createRequire(join(ferramentas, 'package.json'))
const { Resvg } = req('@resvg/resvg-js')
const pngToIco = req('png-to-ico').default ?? req('png-to-ico')

const raiz = resolve(dirname(fileURLToPath(import.meta.url)), '..')

// ---------- Paleta ----------
const C = {
  fundoTopo: '#2BB8F7',
  fundoBase: '#0A4FA8',
  balaoTopo: '#143A61',
  balaoBase: '#071A2F',
  corpoTopo: '#45BEF8',
  corpoBase: '#1C8FE0',
  barriga: '#1580D2',
  asaTopo: '#1478D6',
  asaBase: '#0757AD',
  pena1: '#0A64C0',
  pena2: '#054A98',
  olho: '#0A1E35',
  bicoTopo: '#FFFFFF',
  bicoBase: '#C7D5E3',
  mandibula: '#2A4D72',
}

// ---------- Desenho do papagaio (espaço 1024, virado para a direita) ----------
const CORPO =
  'M300 420 C315 330 340 270 372 232 C355 222 338 214 322 212 C345 204 372 202 392 206 ' +
  'C378 190 352 170 338 155 C380 168 410 175 440 170 C520 150 620 150 680 185 ' +
  'C715 205 735 240 742 275 L660 470 C690 540 700 640 670 720 C630 810 520 865 390 865 ' +
  'L300 860 C280 700 280 560 300 420 Z'
const ASA =
  'M260 500 C300 440 370 420 430 425 C500 432 535 490 528 560 C520 680 440 800 300 880 ' +
  'C250 905 200 915 168 912 C190 820 205 700 230 580 C238 545 248 520 260 500 Z'
const PENAS1 = 'M120 712 Q225 740 265 640 Q300 702 360 580 Q412 640 472 520 L620 500 L620 1000 L80 1000 Z'
const PENAS2 = 'M120 832 Q220 852 255 762 Q296 816 352 702 Q404 760 462 648 L620 630 L620 1000 L80 1000 Z'
const BARRIGA = 'M330 790 C470 820 610 770 705 650 L760 1000 L250 1000 Z'
const BICO =
  'M640 412 C632 342 672 292 738 278 C792 300 816 362 808 422 C803 470 780 506 748 526 ' +
  'C752 500 750 472 744 456 C720 432 680 430 640 426 Z'
const MANDIBULA = 'M640 426 C680 430 720 432 744 456 C734 482 700 492 662 494 C646 472 640 448 640 426 Z'

function papagaio(id, { detalhe = true, sombra = true } = {}) {
  return `
  <g ${sombra ? `filter="url(#${id}-sombra)"` : ''}>
    <path d="${CORPO}" fill="url(#${id}-corpo)"/>
    ${detalhe ? `<path d="${BARRIGA}" fill="${C.barriga}" clip-path="url(#${id}-clipCorpo)" opacity=".55"/>` : ''}
    <ellipse cx="578" cy="350" rx="90" ry="108" transform="rotate(-14 578 350)" fill="#FFFFFF"/>
    <circle cx="584" cy="318" r="${detalhe ? 42 : 48}" fill="${C.olho}"/>
    <circle cx="598" cy="300" r="${detalhe ? 12 : 14}" fill="#FFFFFF"/>
    <path d="${MANDIBULA}" fill="${C.mandibula}"/>
    <path d="${BICO}" fill="url(#${id}-bico)"/>
    <path d="${ASA}" fill="url(#${id}-asa)"/>
    ${
      detalhe
        ? `<path d="${PENAS1}" fill="${C.pena1}" clip-path="url(#${id}-clipAsa)"/>
    <path d="${PENAS2}" fill="${C.pena2}" clip-path="url(#${id}-clipAsa)"/>`
        : `<path d="${PENAS1}" fill="${C.pena2}" clip-path="url(#${id}-clipAsa)" opacity=".7"/>`
    }
  </g>`
}

function defsPapagaio(id) {
  return `
    <linearGradient id="${id}-corpo" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="${C.corpoTopo}"/><stop offset="1" stop-color="${C.corpoBase}"/>
    </linearGradient>
    <linearGradient id="${id}-asa" x1="0" y1="0" x2="0.3" y2="1">
      <stop offset="0" stop-color="${C.asaTopo}"/><stop offset="1" stop-color="${C.asaBase}"/>
    </linearGradient>
    <linearGradient id="${id}-bico" x1="0" y1="0" x2="0.4" y2="1">
      <stop offset="0" stop-color="${C.bicoTopo}"/><stop offset="1" stop-color="${C.bicoBase}"/>
    </linearGradient>
    <clipPath id="${id}-clipCorpo"><path d="${CORPO}"/></clipPath>
    <clipPath id="${id}-clipAsa"><path d="${ASA}"/></clipPath>
    <filter id="${id}-sombra" x="-20%" y="-20%" width="140%" height="140%">
      <feDropShadow dx="0" dy="14" stdDeviation="16" flood-color="#021024" flood-opacity=".45"/>
    </filter>`
}

// Balão: círculo + rabicho embaixo à direita
function balao(cx, cy, r) {
  // ponto de saída do rabicho em ~50° e ~78° (sentido horário a partir do leste)
  const p = (g) => [cx + r * Math.cos((g * Math.PI) / 180), cy + r * Math.sin((g * Math.PI) / 180)]
  const [ax, ay] = p(38)
  const [bx, by] = p(70)
  const tx = cx + r * 1.02
  const ty = cy + r * 1.08
  return (
    `M${ax.toFixed(1)} ${ay.toFixed(1)} ` +
    `A${r} ${r} 0 1 0 ${bx.toFixed(1)} ${by.toFixed(1)} ` +
    `Q${(bx + 60).toFixed(1)} ${(ty - 25).toFixed(1)} ${tx.toFixed(1)} ${ty.toFixed(1)} ` +
    `Q${(ax + 10).toFixed(1)} ${(ay + 90).toFixed(1)} ${ax.toFixed(1)} ${ay.toFixed(1)} Z`
  )
}

function defsFundo(id) {
  return `
    <linearGradient id="${id}-fundo" x1="0" y1="0" x2="0.35" y2="1">
      <stop offset="0" stop-color="${C.fundoTopo}"/><stop offset="1" stop-color="${C.fundoBase}"/>
    </linearGradient>
    <linearGradient id="${id}-balao" x1="0" y1="0" x2="0.2" y2="1">
      <stop offset="0" stop-color="${C.balaoTopo}"/><stop offset="1" stop-color="${C.balaoBase}"/>
    </linearGradient>
    <radialGradient id="${id}-brilho" cx="0.3" cy="0.05" r="0.9">
      <stop offset="0" stop-color="#FFFFFF" stop-opacity=".22"/><stop offset=".6" stop-color="#FFFFFF" stop-opacity="0"/>
    </radialGradient>`
}

// Marca (balão + papagaio) no espaço 1024, centrada; escala/posição pelo chamador
function marca(id, opc = {}) {
  return `
  <path d="${balao(560, 470, 330)}" fill="url(#${id}-balao)"/>
  <g transform="translate(118 96) scale(0.8)">${papagaio(id, opc)}</g>`
}

const svg = (vb, defs, corpo, extra = '') =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vb}" ${extra}>\n  <defs>${defs}\n  </defs>${corpo}\n</svg>\n`

// Formas de fundo
const squircle = (s, id) =>
  `<rect width="${s}" height="${s}" rx="${s * 0.225}" fill="url(#${id}-fundo)"/>
  <rect width="${s}" height="${s}" rx="${s * 0.225}" fill="url(#${id}-brilho)"/>`
const quadrado = (s, id) =>
  `<rect width="${s}" height="${s}" fill="url(#${id}-fundo)"/>
  <rect width="${s}" height="${s}" fill="url(#${id}-brilho)"/>`

// Encaixa a marca (espaço 1024) num quadro: escala e deslocamento
const encaixe = (escala, dx = 0, dy = 0) =>
  `translate(${512 + dx} ${512 + dy}) scale(${escala}) translate(-512 -512)`

const id = 'c'
const D = defsFundo(id) + defsPapagaio(id)

const arquivos = {
  // Completo: squircle com balão e papagaio (o ícone principal)
  'conversa-icone.svg': svg('0 0 1024 1024', D, `\n  ${squircle(1024, id)}\n  <g transform="${encaixe(1.0, -48, -10)}">${marca(id)}</g>`),
  // Marca sem fundo (logo)
  'conversa-marca.svg': svg('0 0 1024 1024', D, `\n  <g transform="${encaixe(1.0)}">${marca(id)}</g>`),
  // Só o papagaio, sem balão (para ilustrações, tela de login, splash)
  'conversa-papagaio.svg': svg('100 120 760 820', defsPapagaio(id), papagaio(id, { sombra: false })),
  // Quadrado cheio (iOS: o sistema arredonda; sem transparência)
  'ios/conversa-ios.svg': svg('0 0 1024 1024', D, `\n  ${quadrado(1024, id)}\n  <g transform="${encaixe(1.0, -48, -10)}">${marca(id)}</g>`),
  // Favicon simplificado: sem as fileiras de penas nem sombra
  'web/favicon.svg': svg(
    '0 0 1024 1024',
    D,
    `\n  ${squircle(1024, id)}\n  <g transform="${encaixe(1.08, -52, -12)}">${marca(id, { detalhe: false, sombra: false })}</g>`,
  ),
  // Maskable (web/PWA): conteúdo dentro do círculo seguro de 80%
  'web/maskable.svg': svg('0 0 1024 1024', D, `\n  ${quadrado(1024, id)}\n  <g transform="${encaixe(0.8, -38, -8)}">${marca(id)}</g>`),
  // Android adaptativo: 108dp, área segura 66dp (61%)
  'android/ic_launcher_background.svg': svg('0 0 1024 1024', defsFundo(id), `\n  ${quadrado(1024, id)}`),
  'android/ic_launcher_foreground.svg': svg('0 0 1024 1024', D, `\n  <g transform="${encaixe(0.66, -32, -6)}">${marca(id)}</g>`),
  // Monocromático (ícones temáticos do Android 13+): uma cor só, o sistema pinta
  'android/ic_launcher_monochrome.svg': svg(
    '0 0 1024 1024',
    // Balão cheio com um vão em volta do papagaio; papagaio cheio com o rosto, o olho e a asa recortados
    `<mask id="mb"><rect width="1024" height="1024" fill="#fff"/>
      <g transform="${encaixe(0.66, -32, -6)} translate(118 96) scale(0.8)" fill="#000" stroke="#000" stroke-width="44" stroke-linejoin="round">
        <path d="${CORPO}"/><path d="${BICO}"/><path d="${MANDIBULA}"/><path d="${ASA}"/>
      </g></mask>
    <mask id="mp"><rect width="1024" height="1024" fill="#fff"/>
      <g transform="${encaixe(0.66, -32, -6)} translate(118 96) scale(0.8)">
        <ellipse cx="578" cy="350" rx="90" ry="108" transform="rotate(-14 578 350)" fill="#000"/>
        <circle cx="584" cy="318" r="44" fill="#fff"/>
        <path d="${MANDIBULA}" fill="#000"/>
        <path d="${BICO}" fill="#fff" stroke="#000" stroke-width="20"/>
        <path d="${ASA}" fill="none" stroke="#000" stroke-width="26"/>
      </g></mask>`,
    `\n  <g mask="url(#mb)"><g transform="${encaixe(0.66, -32, -6)}"><path d="${balao(560, 470, 330)}" fill="#000"/></g></g>
  <g mask="url(#mp)" fill="#000"><g transform="${encaixe(0.66, -32, -6)} translate(118 96) scale(0.8)">
    <path d="${CORPO}"/><path d="${BICO}"/><path d="${ASA}"/>
  </g></g>`,
  ),
}

for (const [nome, conteudo] of Object.entries(arquivos)) {
  const destino = join(raiz, nome)
  mkdirSync(dirname(destino), { recursive: true })
  writeFileSync(destino, conteudo)
}

// ---------- PNG ----------
function png(svgTexto, tamanho) {
  return new Resvg(svgTexto, { fitTo: { mode: 'width', value: tamanho }, background: 'rgba(0,0,0,0)', font: { loadSystemFonts: false } })
    .render()
    .asPng()
}
function salvar(caminho, dados) {
  const destino = join(raiz, caminho)
  mkdirSync(dirname(destino), { recursive: true })
  writeFileSync(destino, dados)
}

const completo = arquivos['conversa-icone.svg']
const fav = arquivos['web/favicon.svg']
const ios = arquivos['ios/conversa-ios.svg']

// Prévia grande
salvar('png/conversa-icone-1024.png', png(completo, 1024))
salvar('png/conversa-marca-1024.png', png(arquivos['conversa-marca.svg'], 1024))
salvar('png/conversa-papagaio-1024.png', png(arquivos['conversa-papagaio.svg'], 1024))

// Web
salvar('web/favicon-16.png', png(fav, 16))
salvar('web/favicon-32.png', png(fav, 32))
salvar('web/favicon-48.png', png(fav, 48))
salvar('web/apple-touch-icon.png', png(ios, 180))
salvar('web/icon-192.png', png(completo, 192))
salvar('web/icon-512.png', png(completo, 512))
salvar('web/icon-maskable-192.png', png(arquivos['web/maskable.svg'], 192))
salvar('web/icon-maskable-512.png', png(arquivos['web/maskable.svg'], 512))
salvar('web/favicon.ico', await pngToIco([16, 32, 48].map((t) => png(fav, t))))
salvar(
  'web/site.webmanifest',
  JSON.stringify(
    {
      name: 'Conversa',
      short_name: 'Conversa',
      icons: [
        { src: '/icon-192.png', sizes: '192x192', type: 'image/png' },
        { src: '/icon-512.png', sizes: '512x512', type: 'image/png' },
        { src: '/icon-maskable-192.png', sizes: '192x192', type: 'image/png', purpose: 'maskable' },
        { src: '/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
      ],
      theme_color: '#0A4FA8',
      background_color: '#0A4FA8',
      display: 'standalone',
    },
    null,
    2,
  ) + '\n',
)

// Windows: .ico com 16 a 256 (o pequeno usa a versão simplificada) + tiles
const icoTamanhos = [16, 20, 24, 32, 40, 48, 64, 96, 128, 256]
const icoPngs = icoTamanhos.map((t) => png(t <= 32 ? fav : completo, t))
salvar('windows/conversa.ico', await pngToIco(icoPngs))
for (const t of [44, 71, 150, 310]) salvar(`windows/Square${t}x${t}Logo.png`, png(completo, t))
salvar('windows/StoreLogo.png', png(completo, 50))

// Android: mipmaps legados (quadrado arredondado e redondo) + camadas do adaptativo
const densidades = { mdpi: 1, hdpi: 1.5, xhdpi: 2, xxhdpi: 3, xxxhdpi: 4 }
const redondo = svg(
  '0 0 1024 1024',
  D,
  `\n  <circle cx="512" cy="512" r="512" fill="url(#${id}-fundo)"/><circle cx="512" cy="512" r="512" fill="url(#${id}-brilho)"/>\n  <g transform="${encaixe(0.86, -42, -8)}">${marca(id)}</g>`,
)
for (const [d, f] of Object.entries(densidades)) {
  salvar(`android/mipmap-${d}/ic_launcher.png`, png(completo, 48 * f))
  salvar(`android/mipmap-${d}/ic_launcher_round.png`, png(redondo, 48 * f))
  salvar(`android/mipmap-${d}/ic_launcher_foreground.png`, png(arquivos['android/ic_launcher_foreground.svg'], 108 * f))
  salvar(`android/mipmap-${d}/ic_launcher_background.png`, png(arquivos['android/ic_launcher_background.svg'], 108 * f))
  salvar(`android/mipmap-${d}/ic_launcher_monochrome.png`, png(arquivos['android/ic_launcher_monochrome.svg'], 108 * f))
}
salvar('android/play-store-512.png', png(completo, 512))
salvar(
  'android/mipmap-anydpi-v26/ic_launcher.xml',
  `<?xml version="1.0" encoding="utf-8"?>
<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">
    <background android:drawable="@mipmap/ic_launcher_background" />
    <foreground android:drawable="@mipmap/ic_launcher_foreground" />
    <monochrome android:drawable="@mipmap/ic_launcher_monochrome" />
</adaptive-icon>
`,
)

// iOS: tamanho único 1024 (Xcode 14+), sem transparência
const iosPng = new Resvg(ios, { fitTo: { mode: 'width', value: 1024 }, background: '#0A4FA8', font: { loadSystemFonts: false } }).render().asPng()
salvar('ios/AppIcon-1024.png', iosPng)
for (const t of [180, 167, 152, 120, 87, 80, 60, 58, 40]) {
  salvar(`ios/AppIcon-${t}.png`, new Resvg(ios, { fitTo: { mode: 'width', value: t }, background: '#0A4FA8', font: { loadSystemFonts: false } }).render().asPng())
}

// macOS / Linux
for (const t of [16, 32, 64, 128, 256, 512, 1024]) salvar(`desktop/conversa-${t}.png`, png(completo, t))

// =====================================================================
// Alternativa: só a cabeça e o bico, em close (minimalista)
// =====================================================================
// É o mesmo papagaio do ícone completo (rosto, olho, BICO, MANDIBULA e o alto do
// CORPO, com a crista), ampliado. Sem pescoço: CAB_CABECA segue o CORPO da nuca
// até o bico e fecha embaixo, do queixo (sob a mandíbula) de volta à nuca.
const CAB_CABECA =
  'M372 232 C355 222 338 214 322 212 C345 204 372 202 392 206 ' +
  'C378 190 352 170 338 155 C380 168 410 175 440 170 C520 150 620 150 680 185 ' +
  'C715 205 735 240 742 275 L660 470 ' +
  'C684 510 682 548 650 566 C600 592 520 584 455 556 C390 528 340 490 322 432 ' +
  'C306 382 320 300 372 232 Z'
// leva o centro da cabeça com o bico (x 322–808, y 155–592) ao centro do quadro
const CAB_ZOOM = 'translate(512 512) scale(1.8) translate(-565 -374)'

const CAB = {
  fundoTopo: '#16406B',
  fundoBase: '#06172A',
  brilho: '#2BB8F7',
}

function defsCabeca(k) {
  return `
    <linearGradient id="${k}-fundo" x1="0" y1="0" x2="0.3" y2="1">
      <stop offset="0" stop-color="${CAB.fundoTopo}"/><stop offset="1" stop-color="${CAB.fundoBase}"/>
    </linearGradient>
    <radialGradient id="${k}-brilho" cx="0.42" cy="0.45" r="0.6">
      <stop offset="0" stop-color="${CAB.brilho}" stop-opacity=".28"/><stop offset="1" stop-color="${CAB.brilho}" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="${k}-corpo" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="${C.corpoTopo}"/><stop offset="1" stop-color="${C.corpoBase}"/>
    </linearGradient>
    <linearGradient id="${k}-bico" x1="0" y1="0" x2="0.4" y2="1">
      <stop offset="0" stop-color="${C.bicoTopo}"/><stop offset="1" stop-color="${C.bicoBase}"/>
    </linearGradient>`
}

function cabeca(k) {
  return `
    <g transform="${CAB_ZOOM}">
      <path d="${CAB_CABECA}" fill="url(#${k}-corpo)"/>
      <ellipse cx="578" cy="350" rx="90" ry="108" transform="rotate(-14 578 350)" fill="#FFFFFF"/>
      <circle cx="584" cy="318" r="42" fill="${C.olho}"/>
      <circle cx="598" cy="300" r="12" fill="#FFFFFF"/>
      <path d="${MANDIBULA}" fill="${C.mandibula}"/>
      <path d="${BICO}" fill="url(#${k}-bico)"/>
    </g>`
}

const k = 'h'
const DK = defsCabeca(k)
const cabEncaixe = (escala, dx = 0, dy = 30) => encaixe(escala, dx, dy)
const fundoSquircle = `<rect width="1024" height="1024" rx="230" fill="url(#${k}-fundo)"/>
  <rect width="1024" height="1024" rx="230" fill="url(#${k}-brilho)"/>`
const fundoQuadrado = `<rect width="1024" height="1024" fill="url(#${k}-fundo)"/>
  <rect width="1024" height="1024" fill="url(#${k}-brilho)"/>`
// a cabeça sai pela borda: recorta no formato do fundo
const comRecorte = (forma, conteudo) =>
  `<clipPath id="${k}-recorte">${forma}</clipPath>` + `<g clip-path="url(#${k}-recorte)">${conteudo}</g>`

const alt = 'alternativa-cabeca/'
const cab = {
  [`${alt}conversa-cabeca.svg`]: svg(
    '0 0 1024 1024',
    DK,
    `\n  ${fundoSquircle}\n  ${comRecorte('<rect width="1024" height="1024" rx="230"/>', `<g transform="${cabEncaixe(0.8, -6, 0)}">${cabeca(k)}</g>`)}`,
  ),
  [`${alt}conversa-cabeca-sem-fundo.svg`]: svg('0 0 1024 1024', DK, `\n  <g transform="${cabEncaixe(0.8, -6, 0)}">${cabeca(k)}</g>`),
  [`${alt}ios/conversa-cabeca-ios.svg`]: svg('0 0 1024 1024', DK, `\n  ${fundoQuadrado}\n  <g transform="${cabEncaixe(0.8, -6, 0)}">${cabeca(k)}</g>`),
  // favicon: um pouco maior no quadro
  [`${alt}web/favicon.svg`]: svg(
    '0 0 1024 1024',
    DK,
    `\n  ${fundoSquircle}\n  ${comRecorte('<rect width="1024" height="1024" rx="230"/>', `<g transform="${cabEncaixe(0.9, -6, 0)}">${cabeca(k)}</g>`)}`,
  ),
  [`${alt}web/maskable.svg`]: svg('0 0 1024 1024', DK, `\n  ${fundoQuadrado}\n  <g transform="${cabEncaixe(0.66, -4, 0)}">${cabeca(k)}</g>`),
  [`${alt}android/ic_launcher_background.svg`]: svg('0 0 1024 1024', DK, `\n  ${fundoQuadrado}`),
  [`${alt}android/ic_launcher_foreground.svg`]: svg('0 0 1024 1024', DK, `\n  <g transform="${cabEncaixe(0.6, -4, 0)}">${cabeca(k)}</g>`),
  [`${alt}android/ic_launcher_monochrome.svg`]: svg(
    '0 0 1024 1024',
    `<mask id="hm"><rect width="1024" height="1024" fill="#fff"/>
      <g transform="${cabEncaixe(0.6, -4, 0)} ${CAB_ZOOM}">
        <ellipse cx="578" cy="350" rx="90" ry="108" transform="rotate(-14 578 350)" fill="#000"/>
        <circle cx="584" cy="318" r="40" fill="#fff"/>
        <path d="${MANDIBULA}" fill="#000"/>
        <path d="${BICO}" fill="#fff" stroke="#000" stroke-width="14"/>
      </g></mask>`,
    `\n  <g mask="url(#hm)" fill="#000"><g transform="${cabEncaixe(0.6, -4, 0)} ${CAB_ZOOM}">
    <path d="${CAB_CABECA}"/><path d="${BICO}"/>
  </g></g>`,
  ),
}
for (const [nome, conteudo] of Object.entries(cab)) {
  const destino = join(raiz, nome)
  mkdirSync(dirname(destino), { recursive: true })
  writeFileSync(destino, conteudo)
}

const cabCompleto = cab[`${alt}conversa-cabeca.svg`]
const cabFav = cab[`${alt}web/favicon.svg`]
const cabIos = cab[`${alt}ios/conversa-cabeca-ios.svg`]
const cabMask = cab[`${alt}web/maskable.svg`]
const corIos = CAB.fundoBase
const pngIos = (t) =>
  new Resvg(cabIos, { fitTo: { mode: 'width', value: t }, background: corIos, font: { loadSystemFonts: false } }).render().asPng()

salvar(`${alt}png/conversa-cabeca-1024.png`, png(cabCompleto, 1024))
salvar(`${alt}png/conversa-cabeca-sem-fundo-1024.png`, png(cab[`${alt}conversa-cabeca-sem-fundo.svg`], 1024))

// Web
for (const t of [16, 32, 48]) salvar(`${alt}web/favicon-${t}.png`, png(cabFav, t))
salvar(`${alt}web/favicon.ico`, await pngToIco([16, 32, 48].map((t) => png(cabFav, t))))
salvar(`${alt}web/apple-touch-icon.png`, pngIos(180))
salvar(`${alt}web/icon-192.png`, png(cabCompleto, 192))
salvar(`${alt}web/icon-512.png`, png(cabCompleto, 512))
salvar(`${alt}web/icon-maskable-192.png`, png(cabMask, 192))
salvar(`${alt}web/icon-maskable-512.png`, png(cabMask, 512))

// Windows (barra de tarefas): .ico de 16 a 256 e os tiles
salvar(`${alt}windows/conversa-cabeca.ico`, await pngToIco(icoTamanhos.map((t) => png(t <= 32 ? cabFav : cabCompleto, t))))
for (const t of [44, 71, 150, 310]) salvar(`${alt}windows/Square${t}x${t}Logo.png`, png(cabCompleto, t))
salvar(`${alt}windows/StoreLogo.png`, png(cabCompleto, 50))

// Android
const cabRedondo = svg(
  '0 0 1024 1024',
  DK,
  `\n  <circle cx="512" cy="512" r="512" fill="url(#${k}-fundo)"/><circle cx="512" cy="512" r="512" fill="url(#${k}-brilho)"/>\n  ${comRecorte('<circle cx="512" cy="512" r="512"/>', `<g transform="${cabEncaixe(0.74, -4, 0)}">${cabeca(k)}</g>`)}`,
)
for (const [d, f] of Object.entries(densidades)) {
  salvar(`${alt}android/mipmap-${d}/ic_launcher.png`, png(cabCompleto, 48 * f))
  salvar(`${alt}android/mipmap-${d}/ic_launcher_round.png`, png(cabRedondo, 48 * f))
  for (const camada of ['foreground', 'background', 'monochrome']) {
    salvar(`${alt}android/mipmap-${d}/ic_launcher_${camada}.png`, png(cab[`${alt}android/ic_launcher_${camada}.svg`], 108 * f))
  }
}
salvar(`${alt}android/play-store-512.png`, png(cabCompleto, 512))
salvar(
  `${alt}android/mipmap-anydpi-v26/ic_launcher.xml`,
  `<?xml version="1.0" encoding="utf-8"?>
<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">
    <background android:drawable="@mipmap/ic_launcher_background" />
    <foreground android:drawable="@mipmap/ic_launcher_foreground" />
    <monochrome android:drawable="@mipmap/ic_launcher_monochrome" />
</adaptive-icon>
`,
)

// iOS
salvar(`${alt}ios/AppIcon-1024.png`, pngIos(1024))
for (const t of [180, 167, 152, 120, 87, 80, 60, 58, 40]) salvar(`${alt}ios/AppIcon-${t}.png`, pngIos(t))

// macOS / Linux
for (const t of [16, 32, 64, 128, 256, 512, 1024]) salvar(`${alt}desktop/conversa-cabeca-${t}.png`, png(t <= 32 ? cabFav : cabCompleto, t))

console.log('ok:', Object.keys(arquivos).length + Object.keys(cab).length, 'SVGs')
