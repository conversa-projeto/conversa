# Ícone do Conversa

Ícone oficial do Conversa em SVG, com as variantes de cada plataforma geradas a partir de um único desenho.
Abra `apresentacao.html` no navegador para ver tudo lado a lado.

> Situação (2026-11-28): proposta para aprovação. **Nada foi commitado** e nenhum app usa estes arquivos ainda.

## Referências usadas

O desenho segue as imagens que já existiam nos repositórios:

| Imagem | Onde | O que veio dela |
|---|---|---|
| Papagaio azul liso (fundo claro) | `conversa-android-kotlin/app-legado/src/main/res/drawable/logo_conversa.png` (e `_sem_fundo`) | a silhueta: crista, cabeça redonda, mancha branca no rosto, olho grande, bico curvo, asa escura com penas em fileiras |
| Ícone do app (papagaio dentro do balão) | `conversa-web/public/logo.png`, `conversa-desktop/app/assets/images/icone.png` | o conceito: quadrado arredondado azul, balão de conversa escuro com o rabicho embaixo à direita, papagaio dentro do balão com a asa saindo dele, bico claro |

Outros ícones atuais (não usados como base): `conversa/bin/web/favicon.ico`, `conversa-web/public/favicon.ico`,
`conversa-desktop/delphi/app/recursos/Conversa.ico`, `conversa-desktop/legado/Conversa_Icon.ico`, os `ic_launcher*.webp` do Android.

## Planejamento

1. **Um desenho só, em vetor.** Todas as formas ficam em `fonte/gerar.mjs` (espaço 1024×1024): corpo, rosto, olho, bico,
   mandíbula, asa e duas fileiras de penas (recortadas pela asa). O balão é um círculo com o rabicho calculado.
   Mudou o desenho → roda o gerador e todas as plataformas saem iguais.
2. **Conceito mantido, acabamento novo:** formas planas com gradientes leves (sem o brilho "3D" do ícone antigo), sombra
   suave do papagaio sobre o balão, bico branco/cinza para contrastar com o balão escuro, mandíbula azul-escura.
3. **Legibilidade em tamanho pequeno:** de 32 px para baixo (favicon e os tamanhos pequenos do `.ico`) usa a versão
   simplificada (`web/favicon.svg`): sem a segunda fileira de penas, sem sombra, olho maior e a marca maior no quadro.
4. **Regras de cada plataforma:**
   - **iOS:** quadrado cheio, sem transparência e sem cantos (o sistema arredonda). Um 1024 (Xcode 14+ aceita só ele) e os tamanhos antigos.
   - **Android:** ícone adaptativo com três camadas de 108 dp: fundo (gradiente), frente (a marca dentro da área segura de 66 dp, ~61%)
     e **monocromático** (Android 13+, ícones temáticos: balão com um vão em volta do papagaio, rosto/olho/asa recortados).
     Mais os `ic_launcher` e `ic_launcher_round` legados por densidade e o 512 da Play Store.
   - **Windows:** `.ico` com 16, 20, 24, 32, 40, 48, 64, 96, 128 e 256 (até 32 a versão simplificada) e os tiles/MSIX
     (`Square44x44Logo`, `71`, `150`, `310`, `StoreLogo`).
   - **Web:** `favicon.svg` (navegadores modernos), `favicon.ico` (16/32/48), `apple-touch-icon.png` (180, sem transparência),
     ícones 192/512 do PWA, versões `maskable` (marca dentro do círculo seguro de 80%) e o `site.webmanifest`.
   - **macOS/Linux (desktop):** PNG de 16 a 1024 com o quadrado arredondado.
5. **Próximos passos (só com autorização):** trocar os ícones nos três apps (web `public/`, Android `mipmap-*` + `mipmap-anydpi-v26`,
   desktop `set_app_icon` do Aylis com o `.ico`/PNG), registrar no histórico de cada repositório e commitar.

## Alternativa: só a cabeça (close)

Pedido de 2026-11-28: uma versão minimalista, só a cabeça e o bico, em close. Fica em `alternativa-cabeca/`.

- **Desenho:** é **o mesmo papagaio do ícone completo**, com as mesmas formas (corpo com a crista, rosto, olho, bico e
  mandíbula), só ampliado na cabeça (`CAB_ZOOM`) e sem a asa, a barriga e a sombra. Sem pescoço: o contorno
  (`CAB_CABECA`) segue o do corpo da nuca até o bico e fecha embaixo, do queixo, sob a mandíbula, de volta à nuca.
  A primeira tentativa redesenhou a cabeça à parte e ficou diferente (crista, bico e rosto): foi descartada para as duas
  versões serem sempre o mesmo desenho. Mudou uma forma no completo, muda na cabeça também.
- **Fundo:** o azul-escuro do balão (`#16406B` → `#06172A`) com um brilho azul atrás da cabeça. Assim o balão do
  ícone completo continua presente na cor, e a cabeça azul-clara tem contraste em qualquer tamanho.
- **Plataformas:** as mesmas regras do ícone completo. Barra de tarefas/Windows (`windows/conversa-cabeca.ico` de 16 a 256 e os tiles),
  favicon (`web/favicon.svg`, `.ico`, 16/32/48, apple-touch, 192/512, maskable, nesta versão com a cabeça um pouco maior no quadro),
  Android (adaptativo com fundo, frente e monocromático, legados, Play Store) e iOS (1024 e os tamanhos antigos, fundo sólido).
- **Observação:** na barra de tarefas escura do Windows, o fundo azul-escuro fica perto da cor da barra. A cabeça clara
  continua destacada, mas o contorno do quadrado aparece pouco.
- O desenho fica na segunda parte de `fonte/gerar.mjs` (`CAB_CABECA`, `CAB_BICO`, …), e o mesmo comando gera tudo.

## Animações (Lottie)

`animacao/artboard.html` é o roteiro das duas animações (aprovado em 2026-11-28): **A**, o ícone completo, para o splash
dos apps (2,0 s de entrada que terminam no ícone parado + loop opcional de 2,4 s), e **B**, só a cabeça, em loop de 2,6 s
(inclina, pisca, fala e os pontinhos de digitando). Tem a prévia do movimento, a linha do tempo por camada, os
quadros-chave e a especificação (formato, camadas, curvas, splash em cada plataforma, acessibilidade).

Os Lottie saem **do próprio artboard**: `animacao/fonte/gerar-lottie.mjs` lê as formas, os tempos e as curvas do script
dele e amostra cada propriedade quadro a quadro (guardando só os quadros-chave necessários). Mudou o artboard, roda o
gerador de novo (`node animacao/fonte/gerar-lottie.mjs`, sem dependências).

| Arquivo | O que é |
|---|---|
| `animacao/conversa-splash.json` / `.lottie` | A · 512×512, 60 fps, 264 quadros, fundo transparente (a tela usa `#0A4FA8`). Marcadores `entrada` (0–120) e `loop` (120–264): tocar a entrada uma vez e depois repetir o loop enquanto o app abre |
| `animacao/conversa-cabeca.json` / `.lottie` | B · 512×512, 60 fps, 156 quadros, em loop (o primeiro quadro é igual ao último) |
| `animacao/previa-lottie.html` | os dois tocando no lottie-web (abrir por um servidor local, não pelo arquivo: o navegador não carrega o `.json` por `file://`) |
| `animacao/vendor/lottie.min.js` | lottie-web 5.13.0 (MIT, licença ao lado), só para a prévia funcionar sem internet |

- **Como foi conferido:** cada Lottie, parado em vários momentos, lado a lado com o mesmo momento desenhado pelo artboard (forma, posição, crista, piscada, boca com a língua, pontinhos).
- **Camadas:** só formas, máscaras e uma pré-composição (o papagaio do A). A sombra do papagaio no A é o efeito Drop Shadow do Lottie: o lottie-web desenha; no lottie-android e no lottie-ios conferir na hora de integrar (se algum não desenhar, a sombra some e o resto fica igual).
- **Tamanho:** ~52 KB e ~49 KB em `.json` (a boca é uma forma animada quadro a quadro), ~6 KB e ~5 KB em `.lottie`.
- **Ainda não está em nenhum app.**

## Paleta

| Uso | Cor |
|---|---|
| Fundo (topo → base) | `#2BB8F7` → `#0A4FA8` |
| Balão (topo → base) | `#143A61` → `#071A2F` |
| Corpo (topo → base) | `#45BEF8` → `#1C8FE0` (barriga `#1580D2`) |
| Asa (topo → base) | `#1478D6` → `#0757AD`; penas `#0A64C0`, `#054A98` |
| Olho | `#0A1E35` |
| Bico | `#FFFFFF` → `#C7D5E3`; mandíbula `#2A4D72` |

## Arquivos

```
icone/
├── apresentacao.html            prévia de tudo
├── conversa-icone.svg           ícone completo (quadrado arredondado) — o principal
├── conversa-marca.svg           balão + papagaio, sem fundo (logo)
├── conversa-papagaio.svg        só o papagaio (login, splash, ilustrações)
├── png/                         os três acima em 1024
├── web/                         favicon.svg/.ico/16/32/48, apple-touch-icon, icon-192/512, maskable, site.webmanifest
├── android/                     camadas SVG, mipmap-*/ (legado, redondo, foreground, background, monochrome),
│                                mipmap-anydpi-v26/ic_launcher.xml, play-store-512.png
├── ios/                         conversa-ios.svg, AppIcon-1024 e os tamanhos antigos
├── windows/                     conversa.ico, Square*Logo.png, StoreLogo.png
├── desktop/                     PNG 16–1024 (macOS/Linux)
└── fonte/gerar.mjs              o desenho e o gerador
```

## Como gerar de novo

Precisa do Node e de uma pasta com `@resvg/resvg-js` e `png-to-ico` instalados (fora do repositório):

```powershell
mkdir $env:TEMP\icone-ferramentas; cd $env:TEMP\icone-ferramentas; npm init -y; npm i @resvg/resvg-js png-to-ico
node C:\Users\daniel-araujo\GIT\conversa\conversa\icone\fonte\gerar.mjs $env:TEMP\icone-ferramentas
```
