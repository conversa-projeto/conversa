import type { Sql } from './banco.ts'
import { conferirSenha } from './senha.ts'
import { httpErrors } from './erros.ts'

const acessoNegado = () => httpErrors.forbidden('Acesso negado!')

export async function validarAcessoConversa(sql: Sql, usuario: number, conversa: number) {
  if (usuario <= 0 || conversa <= 0) {
    throw acessoNegado()
  }
  const [linha] = await sql`select 1 from conversa_usuario where conversa_id = ${conversa} and usuario_id = ${usuario}`
  if (!linha) {
    throw acessoNegado()
  }
}

// Cada um sai quando quiser; no grupo, quem o criou (conversa.criado_por)
// remove os outros enquanto for membro. Devolve o vinculo a remover.
export async function validarRemocaoConversaUsuario(sql: Sql, usuario: number, conversaUsuario: number) {
  if (usuario <= 0 || conversaUsuario <= 0) {
    throw acessoNegado()
  }
  const [vinculo] = await sql<{ conversa_id: number; usuario_id: number; tipo: number; criado_por: number | null; membro: boolean }[]>`
    select cu.conversa_id
         , cu.usuario_id
         , c.tipo
         , c.criado_por
         , exists (select 1 from conversa_usuario eu where eu.conversa_id = cu.conversa_id and eu.usuario_id = ${usuario}) as membro
      from conversa_usuario cu
      join conversa c on c.id = cu.conversa_id
     where cu.id = ${conversaUsuario}`
  if (!vinculo || !vinculo.membro) {
    throw acessoNegado()
  }
  if (vinculo.usuario_id !== usuario && (vinculo.tipo !== 2 || vinculo.criado_por !== usuario)) {
    throw httpErrors.forbidden('Só quem criou o grupo remove outros participantes.')
  }
  return { conversa_id: vinculo.conversa_id, usuario_id: vinculo.usuario_id }
}

// Bloqueia exclusao quando algum destinatario ja recebeu a mensagem. Agendadas
// ainda nao entregues continuam podendo ser canceladas.
export async function validarExclusaoMensagem(sql: Sql, usuario: number, mensagem: number) {
  if (usuario <= 0 || mensagem <= 0) {
    throw acessoNegado()
  }
  // So o autor exclui, a qualquer momento
  const [autor] = await sql`select 1 from mensagem where id = ${mensagem} and usuario_id = ${usuario}`
  if (!autor) {
    throw acessoNegado()
  }
}

export async function validarContatoUsuario(sql: Sql, usuario: number, usuarioContato: number) {
  if (usuario <= 0 || usuarioContato <= 0) {
    throw acessoNegado()
  }
  const [linha] = await sql`select 1 from usuario_contato where id = ${usuarioContato} and usuario_id = ${usuario}`
  if (!linha) {
    throw acessoNegado()
  }
}

export async function validarSenhaAtual(sql: Sql, usuario: number, senhaAtual: string) {
  const [linha] = usuario > 0 ? await sql<{ senha: string }[]>`select senha from usuario where id = ${usuario}` : []
  // Hash bcrypt tem 60 caracteres. Fora disso e senha legada em texto puro.
  const valida = linha && (linha.senha.length === 60 ? await conferirSenha(senhaAtual, linha.senha) : senhaAtual === linha.senha)
  if (!valida) {
    // 400, nao 401: a pagina trata 401 como sessao expirada e deslogaria
    throw httpErrors.badRequest('Senha atual incorreta!')
  }
}
