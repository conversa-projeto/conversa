import { randomBytes } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import type { Sql } from './banco.ts'

export interface ConfigS3 {
  accessKey: string
  secretKey: string
  bucket: string
}

export interface ConfigBanco {
  host: string
  port: number
  database: string
  user: string
  password: string
}

// Variaveis de ambiente, conferidas na inicializacao. O Bun tambem le um
// arquivo .env na pasta atual.
function textoAmbiente(nome: string, padrao: string): string {
  return process.env[nome] ?? padrao
}

function inteiroAmbiente(nome: string, padrao: number): number {
  const valor = process.env[nome]?.trim()
  if (!valor) {
    return padrao
  }
  const numero = Number(valor)
  if (!Number.isInteger(numero)) {
    throw new Error(`Variável de ambiente ${nome} deve ser um número inteiro (recebido "${valor}").`)
  }
  return numero
}

// Dias que as gravacoes das chamadas ficam guardadas (parametro gravacao_dias)
const GRAVACAO_DIAS_PADRAO = 90

export const configuracao = {
  banco: {} as ConfigBanco,
  portaHttp: 8080,
  bcryptPepper: '',
  s3Interno: '',
  // Qdrant da base de conhecimento; a colecao muda nos testes
  qdrant: { url: '', colecao: 'conversa_conhecimento' },

  jwtKey: '',
  fcm: { projectId: '', clientEmail: '', privateKey: '' },
  s3: { accessKey: '', secretKey: '', bucket: '' } as ConfigS3,
  turnPorta: '',
  turnForcarRelay: false,
  transcritorUrl: '',
  transcritorIdioma: 'pt',
  gravacaoDias: GRAVACAO_DIAS_PADRAO,
  // Servidor de IA no padrao da OpenAI (vLLM, Ollama ou OpenAI)
  ia: { url: '', token: '', modelo: '' },
  // Cadastro pela tela de login; fechado, so quem tem "usuarios" cadastra
  cadastroAberto: true,
  // Modelo de embeddings no mesmo servidor de IA; vazio desliga a base de conhecimento
  iaModeloEmbeddings: '',
  // Servidor de embeddings proprio; endereco vazio usa o da IA (com o token dela)
  iaEmbeddings: { url: '', token: '' },
}

export function definirAmbiente() {
  configuracao.banco = {
    host: textoAmbiente('CONVERSA_SERVER', 'localhost'),
    port: inteiroAmbiente('CONVERSA_PORT', 5432),
    // Criado na inicializacao se nao existir.
    database: textoAmbiente('CONVERSA_DATABASE', 'conversa'),
    user: textoAmbiente('CONVERSA_USERNAME', 'postgres'),
    password: textoAmbiente('CONVERSA_PASSWORD', ''),
  }
  configuracao.portaHttp = inteiroAmbiente('CONVERSA_PORTA_HTTP', 8080)
  // Endereco do Garage para chamadas do proprio servidor. O endereco que vai
  // para o navegador vem de cada requisicao.
  configuracao.s3Interno = textoAmbiente('CONVERSA_S3_INTERNO', 'http://127.0.0.1:3900')
  configuracao.qdrant.url = textoAmbiente('CONVERSA_QDRANT', 'http://127.0.0.1:6333')
  // Producao: porta publica da borda para o TURN, com TLS terminado la.
  // Vazio usa o coturn direto na 3478, como em desenvolvimento.
  configuracao.turnPorta = textoAmbiente('CONVERSA_TURN_PORTA', '').trim()
}

// Pasta dos segredos gerados na primeira execucao (pepper, chave do Garage,
// segredo do TURN). No Docker e o volume conversa-dados, em /dados. Os testes
// apontam CONVERSA_DADOS para uma pasta temporaria.
export function pastaDados() {
  return process.env.CONVERSA_DADOS?.trim() || '/dados'
}

// Gravacoes das chamadas, feitas pelo MediaMTX. No Docker e o volume
// conversa-gravacoes, em /gravacoes. Os testes apontam para uma pasta temporaria.
export function pastaGravacoes() {
  return process.env.CONVERSA_GRAVACOES?.trim() || '/gravacoes'
}

// Le o pepper do arquivo ou, em instalacao nova, gera e grava. Ele fica fora do
// banco de proposito: um dump vazado nao leva junto o que falta para quebrar
// as senhas.
export async function resolverPepper(sql: Sql) {
  const arquivo = `${pastaDados()}/pepper`
  if (existsSync(arquivo)) {
    configuracao.bcryptPepper = readFileSync(arquivo, 'utf8').trim()
    if (!configuracao.bcryptPepper) {
      throw new Error(`Arquivo de pepper vazio: ${arquivo}`)
    }
    return
  }

  // Um pepper novo invalidaria as senhas bcrypt que ja existem. Senhas legadas
  // em texto puro nao dependem dele e sao convertidas no proximo login.
  const [linha] = await sql<{ existe: boolean }[]>`select exists (select 1 from usuario where length(senha) = 60) as existe`
  if (linha?.existe) {
    throw new Error(
      `Pepper não encontrado! O banco já tem senhas criadas com um pepper. Grave o pepper original em ${arquivo}.`,
    )
  }

  configuracao.bcryptPepper = randomBytes(32).toString('base64url')
  mkdirSync(dirname(arquivo), { recursive: true })
  writeFileSync(arquivo, `${configuracao.bcryptPepper}\n`, { mode: 0o600, flag: 'wx' })
  console.log(`ℹ  Pepper das senhas gerado em ${arquivo}. Inclua esse arquivo no backup: sem ele nenhum login confere.`)
}

// Chave de acesso do Garage, gerada pelo container garage no mesmo volume do pepper.
function lerCredencialGarage(nome: string) {
  const arquivo = `${pastaDados()}/${nome}`
  const valor = existsSync(arquivo) ? readFileSync(arquivo, 'utf8').trim() : ''
  if (!valor) {
    throw new Error(`Credencial do Garage não encontrada em ${arquivo}. Ela é gerada pelo container garage ao iniciar.`)
  }
  return valor
}

// Valor inserido pela migracao 015.
const JWT_PADRAO = 'S3RV1D0R_4P1_C0NV3R54'

const PARAMETROS = [
  'jwt_token',
  'fcm_project_id',
  'fcm_client_email',
  'fcm_private_key',
  's3_bucket',
  'turn_forcar_relay',
  'transcritor_url',
  'transcritor_idioma',
  'gravacao_dias',
  'ia_url',
  'ia_token',
  'ia_modelo',
  'cadastro_aberto',
  'ia_modelo_embeddings',
  'ia_embeddings_url',
  'ia_embeddings_token',
]

export async function carregarParametros(sql: Sql) {
  const linhas = await sql<{ nome: string; valor: string }[]>`select nome, valor from parametros where nome in ${sql(PARAMETROS)}`
  const valores = new Map(linhas.map((linha) => [linha.nome, linha.valor]))
  for (const nome of PARAMETROS) {
    if (!valores.has(nome)) {
      throw new Error(`Erro ao carregar as configurações do banco! ☠️ - "${nome}" não configurado nos parâmetros!`)
    }
  }
  const valor = (nome: string) => valores.get(nome)!

  // A chave que assina os logins nasce com um valor publico, que esta no
  // codigo. Vazia ou com esse valor, e trocada por uma aleatoria.
  configuracao.jwtKey = valor('jwt_token')
  if (!configuracao.jwtKey.trim() || configuracao.jwtKey === JWT_PADRAO) {
    configuracao.jwtKey = randomBytes(48).toString('base64url')
    await sql`update parametros set valor = ${configuracao.jwtKey} where nome = 'jwt_token'`
    console.log('ℹ  Parâmetro "jwt_token" gerado. Quem estava logado antes precisa entrar de novo.')
  }
  configuracao.fcm = {
    projectId: valor('fcm_project_id'),
    clientEmail: valor('fcm_client_email'),
    privateKey: valor('fcm_private_key'),
  }
  configuracao.s3 = {
    accessKey: lerCredencialGarage('garage-chave'),
    secretKey: lerCredencialGarage('garage-segredo'),
    bucket: valor('s3_bucket'),
  }
  configuracao.turnForcarRelay = valor('turn_forcar_relay').trim() === '1'
  configuracao.transcritorUrl = valor('transcritor_url')
  configuracao.transcritorIdioma = valor('transcritor_idioma')
  configuracao.gravacaoDias = lerGravacaoDias(valor('gravacao_dias'))
  configuracao.ia = { url: valor('ia_url'), token: valor('ia_token'), modelo: valor('ia_modelo') }
  configuracao.cadastroAberto = valor('cadastro_aberto').trim() !== '0'
  configuracao.iaModeloEmbeddings = valor('ia_modelo_embeddings').trim()
  configuracao.iaEmbeddings = { url: valor('ia_embeddings_url').trim(), token: valor('ia_embeddings_token').trim() }

  exibirAvisos()
}

// Inteiro de dias; 0 guarda para sempre. Valor invalido fica no padrao, com aviso.
function lerGravacaoDias(texto: string) {
  const dias = Number(texto.trim())
  if (texto.trim() && Number.isInteger(dias) && dias >= 0) return dias
  console.log(`⚠  Parâmetro "gravacao_dias" inválido ("${texto}"): usando ${GRAVACAO_DIAS_PADRAO} dias.`)
  return GRAVACAO_DIAS_PADRAO
}

function exibirAvisos() {
  const c = configuracao

  if (!c.fcm.projectId.trim() || !c.fcm.clientEmail.trim() || !c.fcm.privateKey.trim()) {
    console.log('⚠  Parâmetros "fcm_project_id", "fcm_client_email" e "fcm_private_key" vazios! FCM não vão funcionar!')
  }
  if (!c.s3.bucket.trim()) {
    console.log('⚠  Parâmetro "s3_bucket" vazio! Anexos não vão funcionar!')
  }
  if (!c.transcritorUrl.trim()) {
    console.log('ℹ  Parâmetro "transcritor_url" vazio: transcrição de áudio desligada.')
  }
  if (!c.ia.url.trim() || !c.ia.modelo.trim()) {
    console.log('ℹ  Parâmetros "ia_url" e "ia_modelo" vazios: recursos de IA desligados.')
  }
  if (c.turnForcarRelay) {
    console.log('ℹ  TURN ativo em modo relay-only. Toda mídia passa pelo coturn.')
  }
  console.log()
}
