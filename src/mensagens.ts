import { transacao, type Fragmento, type Sql } from './banco.ts'
import { validarAcessoConversa, validarExclusaoMensagem } from './autorizacao.ts'
import { dataIso, excluir, inserir } from './comum.ts'
import type { Corpo } from './esquemas.ts'
import type { StatusTranscricao, TipoConteudo } from './tabelas.ts'
import { urlPublica } from './armazenamento.ts'
import { notificarNovaMensagemConversa, notificarStatusMensagens } from './notificacoes.ts'
import { httpErrors } from './erros.ts'
import { aoNovaMensagem } from './bots.ts'
import { CodigoPermissao, validarPermissao, validarPermissoes } from './permissoes.ts'
import { notificarConfirmacao, notificarConfirmacaoPedida, notificarPostagem, notificarReacao } from './websocket.ts'
import {
  apagarAtividadeReacao,
  apagarAtividadesMensagem,
  avisarAtividadesLidas,
  avisarAtividadesMensagem,
  avisarConfirmacaoFeita,
  idsMencionados,
  registrarAtividades,
  TipoAtividade,
  type NovaAtividade,
} from './atividades.ts'


// --- Formato das mensagens devolvidas ao cliente ---

interface ConteudoResposta {
  id: number
  ordem: number
  tipo: TipoConteudo
  conteudo: string
  nome: string
  extensao: string
  transcricao_status: StatusTranscricao
  transcricao: string
  // Audio: duracao em segundos e picos de 0 a 100 para a onda (gravados no envio)
  duracao: number | null
  intensidade: number[] | null
  // Mensagem de chamada: o chat da chamada, para quem e membro dele
  chat_chamada_id?: number
}

// Mensagem respondida ou encaminhada, com a propria referencia (ate 5 niveis)
interface MensagemResumida {
  id: number
  conversa_id: number
  remetente: string
  inserida: Date
  excluida_em: Date | null
  conteudos: ConteudoResposta[]
  mensagem_referencia?: ReferenciaResposta
}

interface ReferenciaResposta {
  tipo: number
  mensagem?: MensagemResumida
}

interface ReacaoUsuarioResposta {
  usuario_id: number
  nome: string
  reagido_em: Date
  avatar_url: string | null
}

interface ConfirmacaoUsuarioResposta {
  usuario_id: number
  nome: string
  confirmada_em: Date
  avatar_url: string | null
}

// Mensagem que pede confirmacao de leitura: quem precisa confirmar e quem ja confirmou
export interface ConfirmacaoResposta {
  total: number
  confirmou: boolean
  pode_confirmar: boolean
  destinatarios: { usuario_id: number; nome: string }[]
  usuarios: ConfirmacaoUsuarioResposta[]
}

// Prazo, depois de enviada, para passar a pedir confirmacao de leitura
const PRAZO_PEDIR_CONFIRMACAO_HORAS = 24

// Quem precisa confirmar: os outros membros, ou so os escolhidos (que precisam ser membros)
async function destinatariosConfirmacao(sql: Sql, usuario: number, conversa: number, escolhidos: number[] | undefined) {
  const membros = (await sql<{ usuario_id: number }[]>`
    select usuario_id from conversa_usuario where conversa_id = ${conversa} and usuario_id <> ${usuario}`).map((m) => m.usuario_id)
  if (!escolhidos) {
    return membros
  }
  const lista = [...new Set(escolhidos)]
  if (!lista.length || lista.some((id) => !membros.includes(id))) {
    throw httpErrors.badRequest('Escolha quem precisa confirmar entre os membros da conversa.')
  }
  return lista
}

async function gravarDestinatariosConfirmacao(sql: Sql, mensagem: number, usuarios: number[]) {
  for (const id of usuarios) {
    await sql`
      insert into mensagem_confirmacao_destinatario (mensagem_id, usuario_id)
      values (${mensagem}, ${id})
      on conflict do nothing`
  }
}

// Quem precisa confirmar a leitura ganha a atividade, pendente ate confirmar
function atividadesConfirmacao(autor: number, conversa: number, mensagem: number, usuarios: number[], criadoEm: string | null): NovaAtividade[] {
  return usuarios.map((usuario_id) => ({ usuario_id, tipo: TipoAtividade.Confirmacao, autor_id: autor, conversa_id: conversa, mensagem_id: mensagem, criado_em: criadoEm }))
}

async function confirmacaoDaMensagem(sql: Sql, mensagem: number, usuario: number): Promise<ConfirmacaoResposta> {
  const destinatarios = await sql<{ usuario_id: number; nome: string }[]>`
    select d.usuario_id, u.nome
      from mensagem_confirmacao_destinatario d
     inner join usuario u on u.id = d.usuario_id
     where d.mensagem_id = ${mensagem}
     order by u.nome`
  const confirmaram = await sql<{ usuario_id: number; nome: string; avatar_objeto: string | null; confirmada_em: Date }[]>`
    select mc.usuario_id
         , u.nome
         , a.objeto as avatar_objeto
         , mc.confirmada_em
      from mensagem_confirmacao mc
      join usuario u
        on u.id = mc.usuario_id
      left join anexo as a
        on a.id = u.avatar_anexo_id
     where mc.mensagem_id = ${mensagem}
     order by mc.id`
  const confirmou = confirmaram.some((pessoa) => pessoa.usuario_id === usuario)
  return {
    total: destinatarios.length,
    confirmou,
    pode_confirmar: !confirmou && destinatarios.some((d) => d.usuario_id === usuario),
    destinatarios: [...destinatarios],
    usuarios: await Promise.all(confirmaram.map(async ({ avatar_objeto, ...pessoa }) => ({
      ...pessoa,
      avatar_url: avatar_objeto ? await urlPublica('GET', avatar_objeto, 600) : null,
    }))),
  }
}

interface ReacaoResposta {
  emoji: string
  quantidade: number
  reagiu: boolean
  usuarios: ReacaoUsuarioResposta[]
}

export interface MensagemResposta {
  id: number
  remetente_id: number
  remetente: string
  conversa_id: number
  inserida: Date
  alterada: Date | null
  visivel_em: Date | null
  excluida_em: Date | null
  mensagem_referencia?: ReferenciaResposta
  recebida: boolean
  visualizada: boolean
  reproduzida: boolean
  conteudos: ConteudoResposta[]
  reacoes?: ReacaoResposta[]
  confirmacao?: ConfirmacaoResposta
  postagem?: PostagemResposta
  // Pastas (da conversa direta) em que a mensagem está e que o usuário enxerga
  pastas?: number[]
}

// Postagem: título, quantas respostas (e quantas o usuário não viu) e as últimas
interface PostagemResposta {
  titulo: string | null
  respostas: number
  nao_lidas: number
  ultimas: MensagemResposta[]
}

// --- Linhas das consultas ---

interface ConteudoLinha {
  id: number
  ordem: number
  tipo: TipoConteudo
  conteudo: string | null
  nome: string | null
  extensao: string | null
  transcricao_status: StatusTranscricao | null
  transcricao: string | null
  duracao: string | null
  intensidade: number[] | null
}

interface MensagemLinha {
  id: number
  remetente_id: number
  remetente: string | null
  conversa_id: number
  inserida: Date
  alterada: Date | null
  visivel_em: Date | null
  excluida_em: Date | null
  referencia_tipo: number | null
  referencia_origem_mensagem_id: number | null
  pede_confirmacao: boolean
  postagem: boolean
  postagem_titulo: string | null
}

// Somas por mensagem: quantos destinatarios receberam, viram e ouviram
interface StatusLinha {
  recebida: number
  visualizada: number
  reproduzida: number
  total: number
}

interface ReacaoLinha {
  emoji: string
  quantidade: number
  reagiu: boolean
  // json_agg: datas chegam como texto (com fuso), convertidas na resposta
  usuarios: { usuario_id: number; nome: string; avatar_objeto: string | null; reagido_em: string }[]
}

// Texto da notificacao: conteudos separados por " | ".
// Texto de uma linha para a notificacao, como nas previas do app: mencao
// vira @Nome e cada bloco de codigo vira "Código (linguagem)".
function resumirTexto(texto: string) {
  return texto
    .replace(/@\[([^\]]+)\]\(\d+\)/g, '@$1')
    .replace(/(`{3,})(\w*)\n([\s\S]*?)(?:\n\1`*|\1`*(?=\s*$))/g, (_, _cerca: string, linguagem: string) => ` Código${linguagem ? ` (${linguagem})` : ''} `)
    .replace(/\s+/g, ' ')
    .trim()
}

const FIGURINHA = /^[a-z0-9-]{1,40}\/[a-z0-9-]{1,40}$/

// Localizacao (tipo 9): JSON com um ponto (o local) ou dois (origem e destino
// do trajeto), cada um com lat, lng e um nome opcional; o trajeto pode levar a
// rota pelas ruas (polyline do OSRM), a distancia em metros e a duracao em segundos
function localizacaoValida(conteudo: string) {
  if (conteudo.length > 200_000) return false
  let dados: unknown
  try { dados = JSON.parse(conteudo) } catch { return false }
  if (!dados || typeof dados !== 'object' || Array.isArray(dados)) return false
  const { pontos, rota, distancia, duracao } = dados as Record<string, unknown>
  if (!Array.isArray(pontos) || pontos.length < 1 || pontos.length > 2) return false
  const pontoValido = (ponto: unknown) => {
    if (!ponto || typeof ponto !== 'object') return false
    const { lat, lng, nome } = ponto as Record<string, unknown>
    return typeof lat === 'number' && typeof lng === 'number' && Math.abs(lat) <= 90 && Math.abs(lng) <= 180
      && (nome === undefined || (typeof nome === 'string' && nome.length <= 300))
  }
  const numeroOpcional = (valor: unknown) => valor === undefined || (typeof valor === 'number' && Number.isFinite(valor) && valor >= 0)
  return pontos.every(pontoValido)
    && (rota === undefined || (typeof rota === 'string' && pontos.length === 2))
    && numeroOpcional(distancia) && numeroOpcional(duracao)
}

function textoConteudo(tipo: number, conteudo: string) {
  switch (tipo) {
    case 1: return resumirTexto(conteudo)
    case 2: return 'imagem'
    case 3: return 'arquivo'
    case 7: return 'figurinha'
    case 8: return 'enquete'
    case 9: return 'localização'
    default: return ''
  }
}

const EMOJI = /\p{Extended_Pictographic}/u
const EXTENSOES_VIDEO = ['mp4', 'webm', 'ogg', 'mov', 'm4v', 'mkv']

// O que a mensagem pede de permissao. Encaminhar so pede "encaminhar": os
// conteudos sao de outra mensagem. Video e arquivo (tipo 3) pela extensao do anexo.
async function permissoesMensagem(sql: Sql, corpo: Corpo<'incluirMensagem'>, conteudos: Corpo<'incluirMensagem'>['conteudos']) {
  const codigos: CodigoPermissao[] = []
  const referencia = corpo.mensagem_referencia
  if (referencia && referencia.origem_mensagem_id > 0) {
    codigos.push(referencia.tipo === 2 ? CodigoPermissao.Encaminhar : CodigoPermissao.Responder)
    if (referencia.tipo === 2) return codigos
  }
  if (corpo.postagem) codigos.push(CodigoPermissao.Postagem)
  if (corpo.pede_confirmacao) codigos.push(CodigoPermissao.Confirmacao)
  if (typeof corpo.visivel_em === 'string' && corpo.visivel_em.trim()) codigos.push(CodigoPermissao.Agendar)
  const arquivos: string[] = []
  for (const item of conteudos) {
    if (item.tipo === 1 && EMOJI.test(item.conteudo ?? '')) codigos.push(CodigoPermissao.Emoji)
    else if (item.tipo === 2) codigos.push(CodigoPermissao.Imagem)
    else if (item.tipo === 4 || item.tipo === 5) codigos.push(CodigoPermissao.Audio)
    else if (item.tipo === 7) codigos.push(CodigoPermissao.Figurinha)
    else if (item.tipo === 9) codigos.push(CodigoPermissao.Localizacao)
    else if (item.tipo === 3 && item.conteudo) arquivos.push(item.conteudo)
  }
  if (arquivos.length) {
    const anexos = await sql<{ extensao: string | null; nome: string | null }[]>`
      select extensao, nome from anexo where identificador in ${sql(arquivos)}`
    for (const anexo of anexos) {
      const extensao = (anexo.extensao || anexo.nome?.split('.').pop() || '').toLowerCase().replace(/^\./, '')
      codigos.push(EXTENSOES_VIDEO.includes(extensao) ? CodigoPermissao.Video : CodigoPermissao.Arquivo)
    }
    if (anexos.length < arquivos.length) codigos.push(CodigoPermissao.Arquivo)
  }
  return codigos
}

// enquete: chamada pela criacao de enquete, a unica que grava o conteudo tipo 8
export async function incluirMensagem(sql: Sql, usuario: number, corpo: Corpo<'incluirMensagem'>, enquete = false) {
  await validarAcessoConversa(sql, usuario, corpo.conversa_id)
  if (!enquete && corpo.conteudos.some((item) => item.tipo === 8)) {
    throw httpErrors.badRequest('Votação não pode ser enviada nem encaminhada como mensagem: crie uma nova.')
  }

  // visivel_em: agendamento entre agora + 5 min e agora + 1 ano, cortado no minuto.
  let visivelEm: string | undefined
  if (typeof corpo.visivel_em === 'string' && corpo.visivel_em.trim()) {
    const data = dataIso(corpo.visivel_em)
    if (!data) {
      throw httpErrors.badRequest('visivel_em inválido (use ISO-8601 com offset).')
    }
    data.setUTCSeconds(0, 0)
    const limiteMaximo = new Date()
    limiteMaximo.setUTCFullYear(limiteMaximo.getUTCFullYear() + 1)
    if (data.getTime() < Date.now() + 5 * 60 * 1000) {
      throw httpErrors.badRequest('visivel_em deve estar a pelo menos 5 minutos no futuro.')
    }
    if (data > limiteMaximo) {
      throw httpErrors.badRequest('visivel_em não pode estar mais de 1 ano no futuro.')
    }
    visivelEm = data.toISOString()
  }
  const agendada = visivelEm !== undefined

  const conteudos = corpo.conteudos
  if (agendada && conteudos.some((item) => item.tipo === 6)) {
    throw httpErrors.badRequest('Mensagens agendadas não podem ser de chamada (tipo 6).')
  }

  // Figurinha: o conteudo e o identificador pacote/nome; a animacao fica no
  // cliente, entao so aceita o formato do identificador
  if (conteudos.some((item) => item.tipo === 7 && !FIGURINHA.test(item.conteudo ?? ''))) {
    throw httpErrors.badRequest('Figurinha inválida!')
  }

  if (conteudos.some((item) => item.tipo === 9 && !localizacaoValida(item.conteudo ?? ''))) {
    throw httpErrors.badRequest('Localização inválida!')
  }

  const referencia = corpo.mensagem_referencia
  if (referencia && referencia.tipo !== 1 && referencia.tipo !== 2) {
    throw httpErrors.badRequest('Tipo de referência inválido!')
  }

  // Postagem e resposta de postagem: só em grupo; a resposta vai a uma postagem
  // da mesma conversa, visível e não excluída, e não é agendada nem outra postagem
  const postagemId = corpo.postagem_id ?? null
  if (corpo.postagem || postagemId) {
    const [conversa] = await sql<{ tipo: number }[]>`select tipo from conversa where id = ${corpo.conversa_id}`
    if (conversa?.tipo !== 2) {
      throw httpErrors.badRequest('Postagem só existe em grupo.')
    }
  }
  if (postagemId) {
    if (corpo.postagem || agendada) {
      throw httpErrors.badRequest('Resposta de postagem não pode ser outra postagem nem agendada.')
    }
    const [postagem] = await sql<{ id: number }[]>`
      select id from mensagem
       where id = ${postagemId} and conversa_id = ${corpo.conversa_id} and postagem
         and excluida_em is null and (visivel_em is null or visivel_em <= now())`
    if (!postagem) {
      throw httpErrors.badRequest('Postagem não encontrada.')
    }
  }
  await validarPermissoes(sql, usuario, await permissoesMensagem(sql, corpo, conteudos))
  const postagemTitulo = corpo.postagem?.titulo?.trim().slice(0, 150) || null
  const confirmacaoUsuarios = corpo.pede_confirmacao
    ? await destinatariosConfirmacao(sql, usuario, corpo.conversa_id, corpo.confirmacao_usuarios)
    : []

  const mensagem = await inserir(
    sql,
    'mensagem',
    {
      conversa_id: corpo.conversa_id,
      usuario_id: usuario,
      visivel_em: visivelEm,
      pede_confirmacao: corpo.pede_confirmacao ?? false,
      postagem: !!corpo.postagem,
      postagem_titulo: postagemTitulo,
      postagem_id: postagemId,
    },
    ['conversa_id', 'usuario_id', 'visivel_em', 'pede_confirmacao', 'postagem', 'postagem_titulo', 'postagem_id'],
  )

  await gravarDestinatariosConfirmacao(sql, mensagem.id, confirmacaoUsuarios)
  await registrarAtividades(sql, atividadesConfirmacao(usuario, corpo.conversa_id, mensagem.id, confirmacaoUsuarios, visivelEm ?? null))

  let referenciaGravada: { tipo: number; origem_mensagem_id: number } | undefined
  if (referencia && referencia.origem_mensagem_id > 0) {
    await inserir(
      sql,
      'mensagem_referencia',
      { tipo: referencia.tipo, origem_mensagem_id: mensagem.id, destino_mensagem_id: referencia.origem_mensagem_id },
      ['tipo', 'origem_mensagem_id', 'destino_mensagem_id'],
    )
    referenciaGravada = { tipo: referencia.tipo, origem_mensagem_id: referencia.origem_mensagem_id }
  }

  await sql`
    insert into mensagem_status (conversa_id, usuario_id, mensagem_id)
    select cu.conversa_id, cu.usuario_id, m.id
      from mensagem m
     inner join conversa_usuario cu
        on cu.conversa_id = m.conversa_id
       and cu.usuario_id <> ${usuario}
     where m.id = ${mensagem.id}`

  const partes: string[] = []
  for (const item of conteudos) {
    await sql`
      insert into mensagem_conteudo (mensagem_id, ordem, tipo, conteudo)
      values (${mensagem.id}, ${item.ordem}, ${item.tipo}, convert_to(${item.conteudo ?? null}, 'UTF8'))`
    partes.push(textoConteudo(item.tipo, item.conteudo ?? ''))
  }

  await registrarAtividadesMensagem(sql, usuario, corpo.conversa_id, mensagem.id, conteudos, referencia, visivelEm)
  if (postagemId) {
    await registrarRespostaPostagem(sql, usuario, corpo.conversa_id, postagemId)
  }

  // Agendadas so notificam (e chamam os bots) quando amadurecem, pelo agendador.
  if (!agendada) {
    await notificarNovaMensagemConversa(sql, usuario, corpo.conversa_id, partes.filter(Boolean).join(' | '))
    aoNovaMensagem(corpo.conversa_id, mensagem.id, usuario)
  }
  return referenciaGravada ? { ...mensagem, mensagem_referencia: referenciaGravada } : mensagem
}

// Resposta de postagem: quem postou e quem já respondeu ganham a atividade
// "respondeu", e quem está na conversa atualiza a postagem
async function registrarRespostaPostagem(sql: Sql, usuario: number, conversa: number, postagem: number) {
  const interessados = await sql<{ usuario_id: number }[]>`
    select usuario_id from mensagem where id = ${postagem}
     union
    select usuario_id from mensagem where postagem_id = ${postagem} and excluida_em is null`
  await registrarAtividades(sql, interessados
    .filter(({ usuario_id }) => usuario_id !== usuario)
    // Aponta para a postagem: é para onde a atividade leva (a resposta fica embaixo dela)
    .map(({ usuario_id }) => ({ usuario_id, tipo: TipoAtividade.Resposta, autor_id: usuario, conversa_id: conversa, mensagem_id: postagem })))
  const membros = await sql<{ usuario_id: number }[]>`
    select usuario_id from conversa_usuario where conversa_id = ${conversa} and usuario_id <> ${usuario}`
  for (const { usuario_id } of membros) {
    notificarPostagem(conversa, postagem, usuario, usuario_id)
  }
}

// Resposta a mensagem de outra pessoa e mencoes (so de membros da conversa)
// viram atividade de quem foi respondido ou mencionado. Respondido e mencionado
// na mesma mensagem recebe uma so: a resposta.
async function registrarAtividadesMensagem(
  sql: Sql,
  usuario: number,
  conversa: number,
  mensagem: number,
  conteudos: Corpo<'incluirMensagem'>['conteudos'],
  referencia: Corpo<'incluirMensagem'>['mensagem_referencia'],
  visivelEm: string | undefined,
) {
  const base = { autor_id: usuario, conversa_id: conversa, mensagem_id: mensagem, criado_em: visivelEm ?? null }
  const novas: NovaAtividade[] = []
  let respondido: number | undefined
  if (referencia?.tipo === 1 && referencia.origem_mensagem_id > 0) {
    const [original] = await sql<{ usuario_id: number }[]>`
      select usuario_id from mensagem where id = ${referencia.origem_mensagem_id} and conversa_id = ${conversa}`
    respondido = original?.usuario_id
    if (respondido) {
      novas.push({ ...base, usuario_id: respondido, tipo: TipoAtividade.Resposta })
    }
  }
  const textos = conteudos.filter((c) => c.tipo === 1).map((c) => c.conteudo ?? '').join('\n')
  const mencionados = idsMencionados(textos).filter((id) => id !== respondido)
  if (mencionados.length) {
    const membros = await sql<{ usuario_id: number }[]>`
      select usuario_id from conversa_usuario where conversa_id = ${conversa} and usuario_id in ${sql(mencionados)}`
    for (const { usuario_id } of membros) {
      novas.push({ ...base, usuario_id, tipo: TipoAtividade.Mencao })
    }
  }
  await registrarAtividades(sql, novas)
}

export async function notificarMensagemAgendada(sql: Sql, mensagemId: number) {
  const [mensagem] = await sql<{ id: number; usuario_id: number; conversa_id: number; tipo: number | null; conteudo: string | null }[]>`
    select m.id
         , m.usuario_id
         , m.conversa_id
         , mc.tipo
         , convert_from(mc.conteudo, 'utf-8') as conteudo
      from mensagem m
      left join mensagem_conteudo mc
        on mc.mensagem_id = m.id
       and mc.ordem = 1
     where m.id = ${mensagemId}`
  if (!mensagem) {
    return
  }
  const texto = mensagem.tipo === 4 || mensagem.tipo === 5 ? 'áudio' : textoConteudo(mensagem.tipo ?? 0, mensagem.conteudo ?? '')
  await notificarNovaMensagemConversa(sql, mensagem.usuario_id, mensagem.conversa_id, texto)
  await notificarStatusMensagens(sql, mensagem.usuario_id, mensagem.conversa_id, String(mensagemId))
  await avisarAtividadesMensagem(sql, mensagemId)
  aoNovaMensagem(mensagem.conversa_id, mensagemId, mensagem.usuario_id)
}

// Excluir marca a mensagem: ela continua na conversa como excluida, com o
// conteudo guardado, e a marca chega aos outros como mudanca de status. So a
// agendada que ainda nao saiu (ninguem viu) e apagada de vez.
export async function excluirMensagem(sql: Sql, usuario: number, mensagem: number) {
  await validarExclusaoMensagem(sql, usuario, mensagem)
  await validarPermissao(sql, usuario, CodigoPermissao.Ocultar)

  const [alvo] = await sql<{ conversa_id: number; agendada: boolean; excluida_em: Date | null }[]>`
    select conversa_id
         , coalesce(visivel_em > now(), false) as agendada
         , excluida_em
      from mensagem
     where id = ${mensagem}`
  if (!alvo!.agendada) {
    if (alvo!.excluida_em) {
      return { id: mensagem, conversa_id: alvo!.conversa_id, excluida_em: alvo!.excluida_em }
    }
    const [marcada] = await sql<{ excluida_em: Date }[]>`
      update mensagem
         set excluida_em = now()
           , excluida_por = ${usuario}
       where id = ${mensagem}
   returning excluida_em`
    await apagarAtividadesMensagem(sql, mensagem)
    await notificarStatusMensagens(sql, usuario, alvo!.conversa_id, String(mensagem))
    return { id: mensagem, conversa_id: alvo!.conversa_id, excluida_em: marcada!.excluida_em }
  }

  // Dependentes primeiro: todos apontam para mensagem.id sem cascade.
  await sql`delete from mensagem_referencia where origem_mensagem_id = ${mensagem} or destino_mensagem_id = ${mensagem}`
  await sql`delete from mensagem_status where mensagem_id = ${mensagem}`
  await sql`delete from reacao where mensagem_id = ${mensagem}`
  await sql`delete from mensagem_confirmacao where mensagem_id = ${mensagem}`
  await sql`delete from mensagem_confirmacao_destinatario where mensagem_id = ${mensagem}`
  await apagarAtividadesMensagem(sql, mensagem)

  const conteudo = await excluir(sql, 'mensagem_conteudo', mensagem, 'mensagem_id')
  const excluida = await excluir(sql, 'mensagem', mensagem)
  return { ...excluida, conteudo }
}

export async function mensagens(sql: Sql, conversa: number, usuario: number, referencia: number, previas: number, seguintes: number) {
  await validarAcessoConversa(sql, usuario, conversa)

  // Paginacao pelo timestamp efetivo coalesce(visivel_em, inserida), com id como
  // desempate. O cliente manda so o id de referencia e o servidor resolve o par.
  // Respostas de postagem ficam embaixo dela, fora do fluxo da conversa
  const visivel = () => sql`(m.usuario_id = ${usuario} or m.visivel_em is null or m.visivel_em <= now()) and m.postagem_id is null`
  const posicao = () => sql`((select coalesce(visivel_em, inserida) from mensagem where id = ${referencia}), ${referencia})`
  const nenhum = sql``

  let script: Fragmento
  if (previas === 0 && seguintes === 0) {
    script = sql`
      select id
        from ( select id
                 from mensagem m
                where m.conversa_id = ${conversa}
                  and ${visivel()}
                  ${referencia > 0 ? sql`and m.id = ${referencia}` : nenhum}
                order by coalesce(m.visivel_em, m.inserida) desc, m.id desc
                limit 1
             ) as tbl`
  } else {
    const anteriores = sql`
      select id
        from ( select id
                 from mensagem m
                where m.conversa_id = ${conversa}
                  and ${visivel()}
                  ${referencia > 0 ? sql`and (coalesce(m.visivel_em, m.inserida), m.id) <= ${posicao()}` : nenhum}
                order by coalesce(m.visivel_em, m.inserida) desc, m.id desc
                limit ${previas}
             ) as tbl`
    const posteriores = sql`
      select id
        from ( select id
                 from mensagem m
                where m.conversa_id = ${conversa}
                  and ${visivel()}
                  ${referencia > 0 ? sql`and (coalesce(m.visivel_em, m.inserida), m.id) >= ${posicao()}` : nenhum}
                order by coalesce(m.visivel_em, m.inserida), m.id
                limit ${seguintes}
             ) as tbl`
    script = previas > 0 && seguintes > 0
      ? sql`${anteriores} union ${posteriores}`
      : previas > 0 ? anteriores : posteriores
  }

  return carregarMensagens(sql, conversa, usuario, script, true)
}

export async function pesquisar(sql: Sql, conversa: number, usuario: number, texto: string) {
  if (!texto.trim()) {
    throw httpErrors.badRequest('Texto inválido!')
  }
  const padrao = `%${texto.replaceAll(' ', ' ').replaceAll(' ', '%')}%`
  const script = sql`
    select id
      from ( select m.id
               from mensagem m
              inner join ( select conversa_id
                             from conversa_usuario
                            where usuario_id = ${usuario}
                            /* Na conversa, tambem os chats das ligacoes feitas nela (de que a pessoa participou) */
                            ${conversa > 0 ? sql`and (conversa_id = ${conversa}
                                                   or conversa_id in (select ch.conversa_chat_id
                                                                        from chamada ch
                                                                       where ch.conversa_id = ${conversa}
                                                                         and ch.conversa_chat_id is distinct from ch.conversa_id
                                                                         and exists (select 1 from conversa_usuario cx where cx.conversa_id = ${conversa} and cx.usuario_id = ${usuario})))` : sql``}
                         ) as c
                 on c.conversa_id = m.conversa_id
              inner join mensagem_conteudo mc
                 on mc.mensagem_id = m.id
                and mc.tipo = 1 /* 1-Texto */
                and unaccent(convert_from(mc.conteudo, 'UTF8')) ilike unaccent(${padrao})
              where (m.usuario_id = ${usuario} or m.visivel_em is null or m.visivel_em <= now())
                /* Texto de mensagem excluida nao aparece na pesquisa */
                and m.excluida_em is null
                /* Resposta de postagem nao tem lugar no fluxo para onde levar */
                and m.postagem_id is null
              order by m.id
           ) as tbl`

  return carregarMensagens(sql, 0, usuario, script, false)
}

// Respostas visíveis de uma postagem, da mais antiga à mais nova (as últimas `limite`)
function respostasDaPostagem(sql: Sql, conversa: number, usuario: number, postagem: number, limite: number) {
  return carregarMensagens(sql, conversa, usuario, sql`
    select id
      from mensagem m
     where m.postagem_id = ${postagem}
       and (m.usuario_id = ${usuario} or m.visivel_em is null or m.visivel_em <= now())
     order by coalesce(m.visivel_em, m.inserida) desc, m.id desc
     limit ${limite}`, false)
}

const RESPOSTAS_A_MOSTRA = 2

async function resumoPostagem(sql: Sql, conversa: number, usuario: number, postagem: number, titulo: string | null): Promise<PostagemResposta> {
  const [contagem] = await sql<{ respostas: number; nao_lidas: number }[]>`
    select count(1)::int as respostas
         , count(1) filter (where ms.usuario_id is not null and ms.visualizada is null)::int as nao_lidas
      from mensagem m
      left join mensagem_status ms on ms.mensagem_id = m.id and ms.usuario_id = ${usuario}
     where m.postagem_id = ${postagem}
       and m.excluida_em is null`
  return {
    titulo,
    respostas: contagem?.respostas ?? 0,
    nao_lidas: contagem?.nao_lidas ?? 0,
    ultimas: await respostasDaPostagem(sql, conversa, usuario, postagem, RESPOSTAS_A_MOSTRA),
  }
}

async function postagemDoUsuario(sql: Sql, usuario: number, postagem: number) {
  const [linha] = await sql<{ conversa_id: number }[]>`select conversa_id from mensagem where id = ${postagem} and postagem`
  if (!linha) {
    throw httpErrors.notFound('Postagem não encontrada.')
  }
  await validarAcessoConversa(sql, usuario, linha.conversa_id)
  return linha.conversa_id
}

// Todas as respostas de uma postagem (até 100, as mais recentes)
export async function respostasPostagem(sql: Sql, usuario: number, postagem: number) {
  const conversa = await postagemDoUsuario(sql, usuario, postagem)
  return respostasDaPostagem(sql, conversa, usuario, postagem, 100)
}

// A postagem apareceu na tela: as respostas dela contam como vistas (elas não
// estão no fluxo, onde a página marca uma a uma)
export async function visualizarPostagem(sql: Sql, usuario: number, corpo: Corpo<'visualizarPostagem'>) {
  const conversa = await postagemDoUsuario(sql, usuario, corpo.postagem_id)
  const vistas = await sql<{ mensagem_id: number }[]>`
    update mensagem_status ms
       set visualizada = now()
         , recebida = coalesce(ms.recebida, now())
      from mensagem m
     where m.id = ms.mensagem_id
       and m.postagem_id = ${corpo.postagem_id}
       and ms.usuario_id = ${usuario}
       and ms.visualizada is null
 returning ms.mensagem_id`
  if (vistas.length) {
    await notificarStatusMensagens(sql, usuario, conversa, vistas.map((v) => v.mensagem_id).join(','))
    await avisarAtividadesLidas(sql, usuario, vistas.map((v) => v.mensagem_id))
  }
  return { vistas: vistas.length }
}

// Chat criado durante a chamada (o conteudo guarda o chamada_id), se o usuario e membro dele
async function chatDaChamada(sql: Sql, usuario: number, conteudo: string) {
  let chamada: number
  try {
    chamada = Number((JSON.parse(conteudo) as { chamada_id?: unknown }).chamada_id)
  } catch {
    return null
  }
  if (!Number.isInteger(chamada) || chamada <= 0) return null
  const [linha] = await sql<{ conversa_chat_id: number }[]>`
    select c.conversa_chat_id
      from chamada c
     inner join conversa_usuario cu on cu.conversa_id = c.conversa_chat_id and cu.usuario_id = ${usuario}
     where c.id = ${chamada}
       and c.conversa_chat_id is distinct from c.conversa_id
     limit 1`
  return linha?.conversa_chat_id ?? null
}

async function carregarConteudos(sql: Sql, mensagemId: number): Promise<ConteudoResposta[]> {
  const linhas = await sql<ConteudoLinha[]>`
    select id, ordem, tipo, conteudo, nome, extensao, transcricao_status, transcricao, duracao, intensidade
      from ( /* Texto, chamada, figurinha, enquete e localizacao */
             select id
                  , ordem
                  , tipo
                  , convert_from(conteudo, 'utf-8') as conteudo
                  , null as nome
                  , null as extensao
                  , null::int4 as transcricao_status
                  , null::text as transcricao
                  , null::numeric as duracao
                  , null::int2[] as intensidade
               from mensagem_conteudo
              where mensagem_id = ${mensagemId}
                and tipo in (1, 6, 7, 8, 9)

              union

             /* Arquivos */
             select tbl.id
                  , tbl.ordem
                  , tbl.tipo
                  , tbl.conteudo
                  , a.nome
                  , a.extensao
                  , t.transcricao_status
                  , t.transcricao
                  , t.duracao
                  , t.intensidade
               from ( select id
                           , ordem
                           , tipo
                           , convert_from(conteudo, 'utf-8') as conteudo
                        from mensagem_conteudo
                       where mensagem_id = ${mensagemId}
                         and tipo in (2, 3, 4, 5)
                    ) as tbl
              inner join anexo a
                 on a.identificador = tbl.conteudo
               left join anexo_audio t
                 on t.identificador = tbl.conteudo
           ) as tbl
     order by ordem`
  return linhas.map((linha) => ({
    id: linha.id,
    ordem: linha.ordem,
    tipo: linha.tipo,
    conteudo: linha.conteudo ?? '',
    nome: linha.nome ?? '',
    extensao: linha.extensao ?? '',
    transcricao_status: linha.transcricao_status ?? 0,
    transcricao: linha.transcricao ?? '',
    duracao: linha.duracao === null ? null : Number(linha.duracao),
    intensidade: linha.intensidade,
  }))
}

async function mensagemResumida(sql: Sql, id: number): Promise<MensagemResumida | undefined> {
  const [linha] = await sql<{ id: number; conversa_id: number; inserida: Date; excluida_em: Date | null; remetente: string | null }[]>`
    select m.id
         , m.conversa_id
         , m.inserida
         , m.excluida_em
         , substring(trim(u.nome) from '^([^ ]+)') as remetente
      from mensagem m
     inner join usuario u
        on u.id = m.usuario_id
     where m.id = ${id}`
  if (!linha) {
    return undefined
  }
  return {
    id: linha.id,
    conversa_id: linha.conversa_id,
    remetente: linha.remetente ?? '',
    inserida: linha.inserida,
    excluida_em: linha.excluida_em,
    conteudos: await carregarConteudos(sql, linha.id),
  }
}

// Cadeia de respostas e encaminhamentos, ate 5 niveis.
async function carregarReferencia(sql: Sql, mensagemId: number, destino: MensagemResumida, profundidade: number) {
  if (profundidade >= 5) {
    return
  }
  const [referencia] = await sql<{ tipo: number; destino_mensagem_id: number }[]>`
    select mr.tipo, mr.destino_mensagem_id
      from mensagem_referencia mr
     where mr.origem_mensagem_id = ${mensagemId}
     order by mr.id desc
     limit 1`
  if (!referencia) {
    return
  }
  const objeto: ReferenciaResposta = { tipo: referencia.tipo }
  destino.mensagem_referencia = objeto
  const alvo = await mensagemResumida(sql, referencia.destino_mensagem_id)
  if (alvo) {
    await carregarReferencia(sql, alvo.id, alvo, profundidade + 1)
    objeto.mensagem = alvo
  }
}

export async function carregarMensagens(sql: Sql, conversa: number, usuario: number, script: Fragmento, marcarComoRecebida: boolean): Promise<MensagemResposta[]> {
  const linhas = await sql<MensagemLinha[]>`
    select *
      from ( select m.id
                  , m.usuario_id as remetente_id
                  , substring(trim(u.nome) from '^([^ ]+)') as remetente
                  , m.conversa_id
                  , m.inserida
                  , m.alterada
                  , m.visivel_em
                  , m.excluida_em
                  , mr.tipo as referencia_tipo
                  , mr.destino_mensagem_id as referencia_origem_mensagem_id
                  , m.pede_confirmacao
                  , m.postagem
                  , m.postagem_titulo
               from ( select m.*
                        from (${script}) as tm
                       inner join mensagem m
                          on m.id = tm.id
                    ) as m
               left join lateral
                    ( select tipo
                           , destino_mensagem_id
                        from mensagem_referencia mr
                       where mr.origem_mensagem_id = m.id
                       order by mr.id desc
                       limit 1
                    ) as mr
                 on true
              inner join usuario as u
                 on u.id = m.usuario_id
              order by coalesce(m.visivel_em, m.inserida) desc, m.id desc
              limit 100
           ) as tbl
     order by coalesce(visivel_em, inserida), id`

  if (marcarComoRecebida) {
    const recebidas = await sql<{ mensagem_id: number }[]>`
      update mensagem_status
         set recebida = now()
       where conversa_id = ${conversa}
         and usuario_id = ${usuario}
         and recebida is null
   returning mensagem_id`
    if (recebidas.length) {
      await notificarStatusMensagens(sql, usuario, conversa, recebidas.map((linha) => linha.mensagem_id).join(','))
    }
  }

  const resultado: MensagemResposta[] = []
  for (const linha of linhas) {
    let mensagemReferencia: ReferenciaResposta | undefined
    if (linha.referencia_tipo !== null && linha.referencia_origem_mensagem_id !== null) {
      mensagemReferencia = { tipo: linha.referencia_tipo }
      const alvo = await mensagemResumida(sql, linha.referencia_origem_mensagem_id)
      if (alvo) {
        await carregarReferencia(sql, alvo.id, alvo, 1)
        mensagemReferencia.mensagem = alvo
      }
    }

    // O remetente ve o status somado de todos. Os demais veem so o proprio.
    const [status] = await sql<StatusLinha[]>`
      select sum(case when recebida is null then 0 else 1 end) as recebida
           , sum(case when visualizada is null then 0 else 1 end) as visualizada
           , sum(case when reproduzida is null then 0 else 1 end) as reproduzida
           , count(1) as total
        from mensagem_status ms
       where ms.mensagem_id = ${linha.id}
         ${linha.remetente_id !== usuario ? sql`and ms.usuario_id = ${usuario}` : sql``}
       group by mensagem_id`
    const total = status?.total ?? 0
    const conteudos = await carregarConteudos(sql, linha.id)
    for (const conteudo of conteudos) {
      if (conteudo.tipo === 6) {
        const chat = await chatDaChamada(sql, usuario, conteudo.conteudo)
        if (chat) conteudo.chat_chamada_id = chat
      }
    }

    const reacoes = await sql<ReacaoLinha[]>`
      select r.emoji
           , count(1) as quantidade
           , bool_or(r.usuario_id = ${usuario}) as reagiu
           , json_agg(json_build_object('usuario_id', r.usuario_id, 'nome', u.nome, 'avatar_objeto', a.objeto, 'reagido_em', r.criado_em at time zone 'UTC') order by r.id) as usuarios
        from reacao r
        join usuario u
          on u.id = r.usuario_id
        left join anexo as a
          on a.id = u.avatar_anexo_id
       where r.mensagem_id = ${linha.id}
       group by r.emoji
       order by min(r.id)`
    const reacoesResposta: ReacaoResposta[] = await Promise.all(reacoes.map(async (reacao) => ({
      emoji: reacao.emoji,
      quantidade: reacao.quantidade,
      reagiu: reacao.reagiu,
      usuarios: await Promise.all(reacao.usuarios.map(async ({ avatar_objeto, reagido_em, ...pessoa }) => ({
        ...pessoa,
        reagido_em: new Date(reagido_em),
        avatar_url: avatar_objeto ? await urlPublica('GET', avatar_objeto, 600) : null,
      }))),
    })))

    const confirmacao = linha.pede_confirmacao ? await confirmacaoDaMensagem(sql, linha.id, usuario) : undefined

    const postagem = linha.postagem ? await resumoPostagem(sql, linha.conversa_id, usuario, linha.id, linha.postagem_titulo) : undefined

    const pastas = (await sql<{ pasta_id: number }[]>`
      select pm.pasta_id
        from pasta_mensagem pm
       inner join pasta p
          on p.id = pm.pasta_id
       where pm.mensagem_id = ${linha.id}
         and (p.usuario_id = ${usuario} or p.compartilhada)
       order by pm.pasta_id`).map((pasta) => pasta.pasta_id)

    // Mesmas chaves e na mesma ordem de sempre; referencia, reacoes, confirmacao, postagem e pastas so quando existem
    resultado.push({
      id: linha.id,
      remetente_id: linha.remetente_id,
      remetente: linha.remetente ?? '',
      conversa_id: linha.conversa_id,
      inserida: linha.inserida,
      alterada: linha.alterada,
      visivel_em: linha.visivel_em,
      excluida_em: linha.excluida_em,
      ...(mensagemReferencia ? { mensagem_referencia: mensagemReferencia } : {}),
      recebida: (status?.recebida ?? 0) === total,
      visualizada: (status?.visualizada ?? 0) === total,
      reproduzida: (status?.reproduzida ?? 0) === total,
      conteudos,
      ...(reacoesResposta.length ? { reacoes: reacoesResposta } : {}),
      ...(confirmacao ? { confirmacao } : {}),
      ...(postagem ? { postagem } : {}),
      ...(pastas.length ? { pastas } : {}),
    })
  }
  return resultado
}

export async function marcarStatus(sql: Sql, usuario: number, corpo: Corpo<'marcarStatus'>, coluna: 'visualizada' | 'reproduzida') {
  await validarAcessoConversa(sql, usuario, corpo.conversa)
  const marcadas = await sql`
    update mensagem_status
       set ${sql(coluna)} = now()
     where conversa_id = ${corpo.conversa}
       and mensagem_id = ${corpo.mensagem}
       and usuario_id = ${usuario}
       and ${sql(coluna)} is null
 returning 1`
  await notificarStatusMensagens(sql, usuario, corpo.conversa, String(corpo.mensagem))
  if (coluna === 'visualizada' && marcadas.length) {
    await avisarAtividadesLidas(sql, usuario, [corpo.mensagem])
  }
  return { sucesso: true }
}

export async function statusMensagens(sql: Sql, conversa: number, usuario: number, lista: string) {
  await validarAcessoConversa(sql, usuario, conversa)
  const ids = lista.split(',').map((parte) => parte.trim()).filter(Boolean).map(Number)
  if (ids.some((id) => !Number.isInteger(id))) {
    throw httpErrors.badRequest('O parâmetro "mensagem" deve ser uma lista de ids separados por vírgula!')
  }
  if (!ids.length) {
    return []
  }
  const linhas = await sql<({ conversa_id: number; mensagem_id: number; excluida_em: Date | null } & StatusLinha)[]>`
    select ms.conversa_id
         , ms.mensagem_id
         , sum(case when ms.recebida is null then 0 else 1 end) as recebida
         , sum(case when ms.visualizada is null then 0 else 1 end) as visualizada
         , sum(case when ms.reproduzida is null then 0 else 1 end) as reproduzida
         , count(*) as total
         , max(m.excluida_em) as excluida_em
      from mensagem_status ms
     inner join mensagem m
        on m.id = ms.mensagem_id
     where ms.conversa_id = ${conversa}
       and ms.mensagem_id in ${sql(ids)}
     group by ms.conversa_id, ms.mensagem_id
     order by ms.mensagem_id`
  return linhas.map((linha) => ({
    conversa_id: linha.conversa_id,
    mensagem_id: linha.mensagem_id,
    recebida: linha.recebida === linha.total,
    visualizada: linha.visualizada === linha.total,
    reproduzida: linha.reproduzida === linha.total,
    excluida_em: linha.excluida_em,
  }))
}

// Quem recebeu, viu e ouviu uma mensagem, com o horário de cada um. Só quem
// enviou a mensagem pode ver.
export async function detalheStatusMensagem(sql: Sql, usuario: number, mensagem: number) {
  const [dados] = await sql<{ conversa_id: number; usuario_id: number }[]>`select conversa_id, usuario_id from mensagem where id = ${mensagem}`
  if (!dados) {
    throw httpErrors.notFound('Mensagem não encontrada!')
  }
  if (dados.usuario_id !== usuario) {
    throw httpErrors.forbidden('Só quem enviou a mensagem vê quem recebeu e visualizou.')
  }
  return sql<{ usuario_id: number; nome: string; recebida: Date | null; visualizada: Date | null; reproduzida: Date | null }[]>`
    select ms.usuario_id
         , u.nome
         , ms.recebida
         , ms.visualizada
         , ms.reproduzida
      from mensagem_status ms
     inner join usuario u
        on u.id = ms.usuario_id
     where ms.mensagem_id = ${mensagem}
     order by ms.visualizada nulls last, ms.recebida nulls last, u.nome`
}

// Cursor pelo timestamp efetivo. Sem "desde", considera desde sempre.
export async function novasMensagens(sql: Sql, usuario: number, desde: string) {
  let inicio = new Date(0)
  if (desde.trim()) {
    const data = dataIso(desde)
    if (!data) {
      throw httpErrors.badRequest('Parâmetro "desde" inválido (use ISO-8601 com offset).')
    }
    inicio = data
  }
  // O cursor vem do navegador, onde o JavaScript so tem milissegundos, mas o
  // PostgreSQL grava microssegundos. Sem truncar os dois lados, a ultima
  // mensagem de cada conversa volta em toda consulta e vira notificacao
  // repetida. A comparacao direta na coluna fica junto so para o indice valer.
  return sql<{ conversa_id: number; mensagem_id: number; ate: Date }[]>`
    select m.conversa_id
         , max(m.id) as mensagem_id
         , date_trunc('milliseconds', max(coalesce(m.visivel_em, m.inserida))) as ate
      from mensagem as m
     inner join conversa_usuario as cu
        on cu.conversa_id = m.conversa_id
       and cu.usuario_id <> m.usuario_id
     where cu.usuario_id = ${usuario}
       and coalesce(m.visivel_em, m.inserida) >= ${inicio.toISOString()}::timestamptz
       and date_trunc('milliseconds', coalesce(m.visivel_em, m.inserida)) > ${inicio.toISOString()}::timestamptz
       and (m.visivel_em is null or m.visivel_em <= now())
       and not exists ( select 1
                          from mensagem_status ms
                         where ms.mensagem_id = m.id
                           and ms.usuario_id = cu.usuario_id
                           and ms.visualizada is not null )
     group by m.conversa_id`
}

// Destinatario marca que leu a mensagem que pede confirmacao; nao desmarca
export async function confirmarLeitura(sql: Sql, usuario: number, corpo: Corpo<'confirmarLeitura'>) {
  const [alvo] = await sql<{ conversa_id: number; usuario_id: number; pede_confirmacao: boolean; excluida_em: Date | null }[]>`
    select conversa_id, usuario_id, pede_confirmacao, excluida_em from mensagem where id = ${corpo.mensagem_id}`
  if (!alvo) {
    throw httpErrors.notFound('Mensagem não encontrada!')
  }
  await validarAcessoConversa(sql, usuario, alvo.conversa_id)
  if (!alvo.pede_confirmacao || alvo.excluida_em) {
    throw httpErrors.badRequest('Esta mensagem não pede confirmação de leitura.')
  }
  if (alvo.usuario_id === usuario) {
    throw httpErrors.badRequest('Quem enviou não confirma a própria mensagem.')
  }
  const [naLista] = await sql`
    select 1 from mensagem_confirmacao_destinatario where mensagem_id = ${corpo.mensagem_id} and usuario_id = ${usuario}`
  if (!naLista) {
    throw httpErrors.forbidden('Você não está entre quem precisa confirmar esta mensagem.')
  }

  const [nova] = await sql<{ confirmada_em: Date }[]>`
    insert into mensagem_confirmacao (mensagem_id, usuario_id)
    values (${corpo.mensagem_id}, ${usuario})
    on conflict (mensagem_id, usuario_id) do nothing
    returning confirmada_em`
  if (nova) {
    const [quem] = await sql<{ nome: string }[]>`select nome from usuario where id = ${usuario}`
    const membros = await sql<{ usuario_id: number }[]>`
      select usuario_id from conversa_usuario where conversa_id = ${alvo.conversa_id} and usuario_id <> ${usuario}`
    for (const { usuario_id } of membros) {
      notificarConfirmacao(alvo.conversa_id, corpo.mensagem_id, usuario, usuario_id, quem?.nome ?? '', nova.confirmada_em)
    }
    await avisarConfirmacaoFeita(sql, usuario, corpo.mensagem_id)
  }
  return { mensagem_id: corpo.mensagem_id }
}

// Quem enviou passa a pedir confirmacao de leitura numa mensagem ja enviada,
// ate 24 horas depois dela
export async function pedirConfirmacao(sql: Sql, usuario: number, corpo: Corpo<'pedirConfirmacao'>) {
  const [alvo] = await sql<{ conversa_id: number; usuario_id: number; pede_confirmacao: boolean; excluida_em: Date | null; no_prazo: boolean }[]>`
    select conversa_id
         , usuario_id
         , pede_confirmacao
         , excluida_em
         , coalesce(visivel_em, inserida) > now() - make_interval(hours => ${PRAZO_PEDIR_CONFIRMACAO_HORAS}) as no_prazo
      from mensagem
     where id = ${corpo.mensagem_id}`
  if (!alvo) {
    throw httpErrors.notFound('Mensagem não encontrada!')
  }
  await validarAcessoConversa(sql, usuario, alvo.conversa_id)
  if (alvo.usuario_id !== usuario) {
    throw httpErrors.forbidden('Só quem enviou pede confirmação de leitura.')
  }
  await validarPermissao(sql, usuario, CodigoPermissao.Confirmacao)
  if (alvo.excluida_em) {
    throw httpErrors.badRequest('Mensagem apagada.')
  }
  if (alvo.pede_confirmacao) {
    throw httpErrors.badRequest('Esta mensagem já pede confirmação de leitura.')
  }
  if (!alvo.no_prazo) {
    throw httpErrors.badRequest(`A confirmação de leitura só pode ser pedida até ${PRAZO_PEDIR_CONFIRMACAO_HORAS} horas depois do envio.`)
  }
  const usuarios = await destinatariosConfirmacao(sql, usuario, alvo.conversa_id, corpo.usuarios)
  await transacao(sql, async () => {
    await sql`update mensagem set pede_confirmacao = true where id = ${corpo.mensagem_id}`
    await gravarDestinatariosConfirmacao(sql, corpo.mensagem_id, usuarios)
  })
  await registrarAtividades(sql, atividadesConfirmacao(usuario, alvo.conversa_id, corpo.mensagem_id, usuarios, null))
  const membros = await sql<{ usuario_id: number }[]>`select usuario_id from conversa_usuario where conversa_id = ${alvo.conversa_id}`
  for (const { usuario_id } of membros) {
    notificarConfirmacaoPedida(alvo.conversa_id, corpo.mensagem_id, usuario, usuario_id, await confirmacaoDaMensagem(sql, corpo.mensagem_id, usuario_id))
  }
  return await confirmacaoDaMensagem(sql, corpo.mensagem_id, usuario)
}

// Emojis diferentes que cada pessoa pode deixar na mesma mensagem
export const LIMITE_REACOES_POR_PESSOA = 5

export async function alternarReacao(sql: Sql, usuario: number, corpo: Corpo<'reacao'>) {
  const [alvo] = await sql<{ conversa_id: number; usuario_id: number }[]>`select conversa_id, usuario_id from mensagem where id = ${corpo.mensagem_id}`
  if (!alvo) {
    throw httpErrors.notFound('Mensagem não encontrada!')
  }
  await validarAcessoConversa(sql, usuario, alvo.conversa_id)
  await validarPermissao(sql, usuario, CodigoPermissao.Reagir)

  const [existe] = await sql<{ id: number }[]>`select id from reacao where mensagem_id = ${corpo.mensagem_id} and usuario_id = ${usuario} and emoji = ${corpo.emoji}`
  let acao: 'add' | 'remove'
  if (existe) {
    await sql`delete from reacao where mensagem_id = ${corpo.mensagem_id} and usuario_id = ${usuario} and emoji = ${corpo.emoji}`
    await apagarAtividadeReacao(sql, corpo.mensagem_id, usuario, corpo.emoji)
    acao = 'remove'
  } else {
    const [minhas] = await sql<{ quantidade: number }[]>`
      select count(1)::int as quantidade from reacao where mensagem_id = ${corpo.mensagem_id} and usuario_id = ${usuario}`
    if (minhas!.quantidade >= LIMITE_REACOES_POR_PESSOA) {
      throw httpErrors.badRequest(`Você já reagiu com ${LIMITE_REACOES_POR_PESSOA} emojis nesta mensagem.`)
    }
    await sql`insert into reacao (mensagem_id, usuario_id, emoji) values (${corpo.mensagem_id}, ${usuario}, ${corpo.emoji})`
    await registrarAtividades(sql, [{
      usuario_id: alvo.usuario_id,
      tipo: TipoAtividade.Reacao,
      autor_id: usuario,
      conversa_id: alvo.conversa_id,
      mensagem_id: corpo.mensagem_id,
      emoji: corpo.emoji,
    }])
    acao = 'add'
  }

  const membros = await sql<{ usuario_id: number }[]>`
    select usuario_id from conversa_usuario where conversa_id = ${alvo.conversa_id} and usuario_id <> ${usuario}`
  for (const { usuario_id } of membros) {
    notificarReacao(alvo.conversa_id, corpo.mensagem_id, usuario, usuario_id, corpo.emoji, acao)
  }

  return { mensagem_id: corpo.mensagem_id, emoji: corpo.emoji, acao }
}
