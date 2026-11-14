import { Elysia } from 'elysia'
import { tokenDoCabecalho, usuarioDoToken, type Token } from './autenticacao.ts'
import { comUsuario, type Sql } from './banco.ts'
import { comOrigemPublica } from './contexto.ts'
import { esquemas } from './esquemas.ts'
import { TipoMensagemSocket } from './websocket.ts'
import * as anexos from './anexos.ts'
import * as atividades from './atividades.ts'
import * as bots from './bots.ts'
import * as ferramentas from './ferramentas.ts'
import * as conhecimento from './conhecimento.ts'
import * as enquetes from './enquetes.ts'
import * as parametros from './parametros.ts'
import * as pastas from './pastas.ts'
import * as sugestoesPastas from './sugestoesPastas.ts'
import * as permissoes from './permissoes.ts'
import * as resumos from './resumos.ts'
import * as sugestoes from './sugestoes.ts'
import * as chamadas from './chamadas.ts'
import * as conversas from './conversas.ts'
import * as mensagens from './mensagens.ts'
import * as sip from './sip.ts'
import * as transcricoes from './transcricoes.ts'
import * as usuarios from './usuarios.ts'

// Executa em nome do usuario do token, numa conexao com app.usuario_id definido
// e com o endereco publico da requisicao guardado para as URLs do Garage.
function comoUsuario<T>(contexto: { request: Request; usuario: number }, operacao: (sql: Sql, usuario: number) => Promise<T>) {
  const { request, usuario } = contexto
  return comOrigemPublica(request, () => comUsuario(usuario, (sql) => operacao(sql, usuario)))
}

// Todas as rotas da API, em /api. Ficam numa cadeia so para o Elysia (e o
// cliente Eden da pagina) conhecer o tipo de cada uma.
export function criarRotas(token: Token) {
  return new Elysia({ prefix: '/api' })
    .use(token)

    // --- Publicas: login e cadastro ---

    .post('/login', async ({ body, jwt }) => {
      const resposta = await comUsuario(0, (sql) => usuarios.login(sql, body))
      return { ...resposta, token: await jwt.sign({ sub: String(resposta.id), iss: 'conversa.login', iat: true }) }
    }, esquemas.login)

    .put('/usuario', ({ body }) => comUsuario(0, (sql) => usuarios.incluirUsuario(sql, body)), esquemas.incluirUsuario)

    .get('/cadastro', () => parametros.cadastroSistema())

    // --- Daqui em diante exigem o token ---

    .resolve(async ({ jwt, headers }) => ({ usuario: await usuarioDoToken(jwt.verify, tokenDoCabecalho(headers.authorization)) }))

    // --- Usuario ---

    .post('/alterar-senha', async (c) => {
      await comoUsuario(c, (sql, usuario) => usuarios.trocarSenha(sql, usuario, c.body))
      return {}
    }, esquemas.alterarSenha)

    .patch('/dispositivo', (c) => comoUsuario(c, (sql, usuario) => usuarios.alterarDispositivo(sql, usuario, c.body)), esquemas.alterarDispositivo)

    .put('/dispositivo/usuario', (c) =>
      comoUsuario(c, (sql, usuario) => usuarios.incluirDispositivoUsuario(sql, usuario, c.query.dispositivo_id)), esquemas.incluirDispositivoUsuario)

    .put('/usuario/novo', (c) => comoUsuario(c, (sql, usuario) => usuarios.cadastrarUsuario(sql, usuario, c.body)), esquemas.cadastrarUsuario)

    .patch('/usuario', (c) => comoUsuario(c, (sql, usuario) => usuarios.alterarUsuario(sql, usuario, c.body)), esquemas.alterarUsuario)

    .delete('/usuario', (c) => comoUsuario(c, (sql, usuario) => usuarios.excluirUsuario(sql, usuario, c.query.id)), esquemas.idNaConsulta)

    .put('/usuario/contato', (c) =>
      comoUsuario(c, (sql, usuario) => usuarios.incluirContato(sql, usuario, c.query.relacionamento_id)), esquemas.incluirContato)

    .delete('/usuario/contato', (c) => comoUsuario(c, (sql, usuario) => usuarios.excluirContato(sql, usuario, c.query.id)), esquemas.idNaConsulta)

    .get('/usuario/contatos', (c) => comoUsuario(c, (sql) => usuarios.contatos(sql)))

    .get('/contatos/online', (c) => comoUsuario(c, (sql, usuario) => usuarios.contatosOnline(sql, usuario)))

    .get('/contatos/presenca', (c) => comoUsuario(c, (sql, usuario) => usuarios.contatosPresenca(sql, usuario)))

    .get('/usuario/espaco', (c) => comoUsuario(c, (sql, usuario) => anexos.espacoUsuario(sql, usuario)))

    .get('/usuario/privacidade', (c) => comoUsuario(c, (sql, usuario) => usuarios.privacidade(sql, usuario)))

    .get('/conversa/presentes', (c) =>
      comoUsuario(c, (sql, usuario) => conversas.presentesConversa(sql, usuario, c.query.conversa)), esquemas.presentesConversa)

    // --- Conversas ---

    .put('/conversa', (c) => comoUsuario(c, (sql, usuario) => conversas.incluirConversa(sql, usuario, c.body)), esquemas.incluirConversa)

    .patch('/conversa', (c) => comoUsuario(c, (sql, usuario) => conversas.alterarConversa(sql, usuario, c.body)), esquemas.alterarConversa)

    .delete('/conversa', (c) => comoUsuario(c, (sql, usuario) => conversas.excluirConversa(sql, usuario, c.query.id)), esquemas.idNaConsulta)

    .get('/conversas', (c) => comoUsuario(c, (sql, usuario) => conversas.conversas(sql, usuario)))

    .patch('/conversa/fixadas', (c) =>
      comoUsuario(c, (sql, usuario) => conversas.ordenarFixadas(sql, usuario, c.body.conversas)), esquemas.ordenarFixadas)

    .patch('/conversa/arquivada', (c) =>
      comoUsuario(c, (sql, usuario) => conversas.arquivarConversa(sql, usuario, c.body.conversa, c.body.arquivada)), esquemas.arquivarConversa)

    .get('/conversa/usuarios', (c) =>
      comoUsuario(c, (sql, usuario) => conversas.membrosConversa(sql, usuario, c.query.conversa)), esquemas.membrosConversa)

    .put('/conversa/usuario', (c) => comoUsuario(c, (sql, usuario) => conversas.incluirMembro(sql, usuario, c.body)), esquemas.incluirMembro)

    .delete('/conversa/usuario', (c) => comoUsuario(c, (sql, usuario) => conversas.excluirMembro(sql, usuario, c.query.id)), esquemas.idNaConsulta)

    .post('/conversa/digitando', async (c) => {
      await comoUsuario(c, (sql, usuario) => conversas.avisarAtividade(sql, usuario, c.body.id, TipoMensagemSocket.Digitando))
      return {}
    }, esquemas.idNoCorpo)

    .post('/conversa/gravando', async (c) => {
      await comoUsuario(c, (sql, usuario) => conversas.avisarAtividade(sql, usuario, c.body.id, TipoMensagemSocket.GravandoAudio))
      return {}
    }, esquemas.idNoCorpo)

    // --- Mensagens ---

    .put('/mensagem', (c) => comoUsuario(c, (sql, usuario) => mensagens.incluirMensagem(sql, usuario, c.body)), esquemas.incluirMensagem)

    .delete('/mensagem', (c) => comoUsuario(c, (sql, usuario) => mensagens.excluirMensagem(sql, usuario, c.query.id)), esquemas.idNaConsulta)

    .get('/mensagens', (c) => comoUsuario(c, (sql, usuario) => mensagens.mensagens(
      sql, c.query.conversa, usuario, c.query.mensagemreferencia, c.query.mensagensprevias, c.query.mensagensseguintes)), esquemas.mensagens)

    .post('/mensagem/visualizar', (c) =>
      comoUsuario(c, (sql, usuario) => mensagens.marcarStatus(sql, usuario, c.body, 'visualizada')), esquemas.marcarStatus)

    .post('/mensagem/reproduzir', (c) =>
      comoUsuario(c, (sql, usuario) => mensagens.marcarStatus(sql, usuario, c.body, 'reproduzida')), esquemas.marcarStatus)

    .get('/mensagem/status', (c) =>
      comoUsuario(c, (sql, usuario) => mensagens.statusMensagens(sql, c.query.conversa, usuario, c.query.mensagem)), esquemas.statusMensagens)

    .get('/mensagem/status/detalhe', (c) =>
      comoUsuario(c, (sql, usuario) => mensagens.detalheStatusMensagem(sql, usuario, c.query.id)), esquemas.idNaConsulta)

    .get('/mensagens/novas', (c) =>
      comoUsuario(c, (sql, usuario) => mensagens.novasMensagens(sql, usuario, c.query.desde)), esquemas.novasMensagens)

    // A pesquisa sempre usa o usuario do token, nunca o parametro "usuario".
    .get('/pesquisar', (c) =>
      comoUsuario(c, (sql, usuario) => mensagens.pesquisar(sql, c.query.conversa, usuario, c.query.texto)), esquemas.pesquisar)

    .get('/postagem/respostas', (c) => comoUsuario(c, (sql, usuario) => mensagens.respostasPostagem(sql, usuario, c.query.id)), esquemas.respostasPostagem)

    .post('/postagem/visualizar', (c) => comoUsuario(c, (sql, usuario) => mensagens.visualizarPostagem(sql, usuario, c.body)), esquemas.visualizarPostagem)

    .post('/mensagem/confirmar', (c) => comoUsuario(c, (sql, usuario) => mensagens.confirmarLeitura(sql, usuario, c.body)), esquemas.confirmarLeitura)
    .post('/mensagem/pedir-confirmacao', (c) => comoUsuario(c, (sql, usuario) => mensagens.pedirConfirmacao(sql, usuario, c.body)), esquemas.pedirConfirmacao)

    .put('/mensagem/reacao', (c) => comoUsuario(c, (sql, usuario) => mensagens.alternarReacao(sql, usuario, c.body)), esquemas.reacao)

    // --- Anexos ---

    .get('/anexo/existe', (c) => comoUsuario(c, (sql) => anexos.anexoExiste(sql, c.query.identificador)), esquemas.identificador)

    .get('/anexo', (c) => comoUsuario(c, (sql) => anexos.urlAnexo(sql, c.query.identificador)), esquemas.identificador)

    .put('/anexo', (c) => comoUsuario(c, (sql) => anexos.incluirAnexo(sql, c.body)), esquemas.incluirAnexo)

    .post('/anexo/confirmar', (c) => comoUsuario(c, (sql) => anexos.confirmarUpload(sql, c.query.identificador)), esquemas.identificador)

    .get('/anexos', (c) => comoUsuario(c, (sql, usuario) => anexos.anexos(sql, usuario, c.query)), esquemas.anexos)

    // --- Transcricao de audio ---

    .get('/anexo/transcricao', (c) =>
      comoUsuario(c, (sql, usuario) => transcricoes.obterTranscricao(sql, usuario, c.query.identificador)), esquemas.identificador)

    .put('/anexo/transcricao', (c) =>
      comoUsuario(c, (sql, usuario) => transcricoes.transcrever(sql, usuario, c.body.identificador)), esquemas.transcricao)

    // --- Chamadas ---

    .put('/chamada/iniciar', (c) => comoUsuario(c, (sql, usuario) => chamadas.iniciarChamada(sql, usuario, c.body)), esquemas.iniciarChamada)

    .post('/chamada/cancelar', (c) => comoUsuario(c, (sql, usuario) => chamadas.cancelarChamada(sql, usuario, c.body.id)), esquemas.idNoCorpo)

    .post('/chamada/entrar', (c) => comoUsuario(c, (sql, usuario) => chamadas.entrarChamada(sql, usuario, c.body.id)), esquemas.idNoCorpo)

    .post('/chamada/recusar', (c) =>
      comoUsuario(c, (sql, usuario) => chamadas.recusarChamada(sql, usuario, c.body.id, c.body.nao_atendeu ?? false)), esquemas.recusarChamada)

    .post('/chamada/sair', (c) => comoUsuario(c, (sql, usuario) => chamadas.sairChamada(sql, usuario, c.body.id)), esquemas.idNoCorpo)

    .put('/chamada/usuario', (c) =>
      comoUsuario(c, (sql, usuario) => chamadas.adicionarUsuarioChamada(sql, usuario, c.body)), esquemas.adicionarUsuarioChamada)

    .post('/chamada/chamar-novamente', (c) =>
      comoUsuario(c, (sql, usuario) => chamadas.chamarNovamente(sql, usuario, c.body)), esquemas.adicionarUsuarioChamada)

    .post('/chamada/finalizar', (c) => comoUsuario(c, (sql, usuario) => chamadas.finalizarChamada(sql, usuario, c.body.id)), esquemas.idNoCorpo)

    .put('/enquete', (c) => comoUsuario(c, (sql, usuario) => enquetes.criarEnquete(sql, usuario, c.body)), esquemas.criarEnquete)

    .get('/enquete', (c) => comoUsuario(c, (sql, usuario) => enquetes.dadosEnquete(sql, usuario, c.query.id)), esquemas.idNaConsulta)

    .post('/enquete/votar', (c) => comoUsuario(c, (sql, usuario) => enquetes.votarEnquete(sql, usuario, c.body)), esquemas.votarEnquete)
    .post('/enquete/encerrar', (c) => comoUsuario(c, (sql, usuario) => enquetes.encerrarEnquete(sql, usuario, c.body)), esquemas.encerrarEnquete)
    .patch('/enquete', (c) => comoUsuario(c, (sql, usuario) => enquetes.alterarPrazoEnquete(sql, usuario, c.body)), esquemas.prazoEnquete)

    // --- Pastas de mensagens (conversa direta) ---

    .get('/pastas', (c) => comoUsuario(c, (sql, usuario) => pastas.listarPastas(sql, usuario, c.query.conversa)), esquemas.pastas)

    .put('/pasta', (c) => comoUsuario(c, (sql, usuario) => pastas.incluirPasta(sql, usuario, c.body)), esquemas.incluirPasta)

    .patch('/pasta', (c) => comoUsuario(c, (sql, usuario) => pastas.alterarPasta(sql, usuario, c.body)), esquemas.alterarPasta)

    .delete('/pasta', (c) => comoUsuario(c, (sql, usuario) => pastas.excluirPasta(sql, usuario, c.query.id)), esquemas.idNaConsulta)

    .get('/pasta/mensagens', (c) =>
      comoUsuario(c, (sql, usuario) => pastas.mensagensDaPasta(sql, usuario, c.query.id, c.query.antes)), esquemas.mensagensDaPasta)

    .put('/pasta/mensagens', (c) => comoUsuario(c, (sql, usuario) => pastas.incluirMensagensPasta(sql, usuario, c.body)), esquemas.mensagensPasta)

    .delete('/pasta/mensagens', (c) => comoUsuario(c, (sql, usuario) => pastas.tirarMensagensPasta(sql, usuario, c.body)), esquemas.mensagensPasta)

    .post('/pastas/sugerir', (c) => comoUsuario(c, (sql, usuario) => sugestoesPastas.pedirSugestoes(sql, usuario, c.body)), esquemas.sugerirPastas)

    .get('/pastas/sugestao', (c) => comoUsuario(c, async (_sql, usuario) => sugestoesPastas.consultarSugestoes(usuario, c.query.id)), esquemas.consultarResumo)


    .get('/usuario/permissoes', (c) => comoUsuario(c, (sql, usuario) => permissoes.minhasPermissoes(sql, usuario)))

    .get('/recursos', (c) => comoUsuario(c, () => parametros.recursosSistema()))

    .get('/permissoes', (c) => comoUsuario(c, (sql, usuario) => permissoes.listarPermissoes(sql, usuario)))

    .put('/permissao/usuario', (c) =>
      comoUsuario(c, (sql, usuario) => permissoes.concederPermissao(sql, usuario, c.body)), { body: esquemas.permissaoUsuario.body })

    .delete('/permissao/usuario', (c) =>
      comoUsuario(c, (sql, usuario) => permissoes.retirarPermissao(sql, usuario, c.query)), { query: esquemas.permissaoUsuario.query })

    .get('/bots', (c) => comoUsuario(c, (sql, usuario) => bots.listarBots(sql, usuario)))

    .put('/bot', (c) => comoUsuario(c, (sql, usuario) => bots.criarBot(sql, usuario, c.body)), esquemas.criarBot)

    .patch('/bot', (c) => comoUsuario(c, (sql, usuario) => bots.alterarBot(sql, usuario, c.body)), esquemas.alterarBot)

    .delete('/bot', (c) => comoUsuario(c, (sql, usuario) => bots.excluirBot(sql, usuario, c.query.id)), esquemas.idNaConsulta)

    .put('/bot/ferramentas', (c) => comoUsuario(c, (sql, usuario) => bots.definirFerramentasBot(sql, usuario, c.body)), esquemas.ferramentasBot)

    .put('/bot/conhecimento', (c) => comoUsuario(c, (sql, usuario) => bots.definirConhecimentoBot(sql, usuario, c.body)), esquemas.conhecimentoBot)

    .get('/conhecimento/bases', (c) => comoUsuario(c, (sql, usuario) => conhecimento.listarBases(sql, usuario)))

    .get('/conhecimento/disponiveis', (c) => comoUsuario(c, (sql, usuario) => conhecimento.basesDisponiveis(sql, usuario)))

    .put('/conhecimento/base', (c) => comoUsuario(c, (sql, usuario) => conhecimento.incluirBase(sql, usuario, c.body)), esquemas.incluirBase)

    .patch('/conhecimento/base', (c) => comoUsuario(c, (sql, usuario) => conhecimento.alterarBase(sql, usuario, c.body)), esquemas.alterarBase)

    .delete('/conhecimento/base', (c) => comoUsuario(c, (sql, usuario) => conhecimento.excluirBase(sql, usuario, c.query.id)), esquemas.idNaConsulta)

    .get('/conhecimento/documentos', (c) => comoUsuario(c, (sql, usuario) => conhecimento.listarDocumentos(sql, usuario, c.query.base)), esquemas.documentosBase)

    .put('/conhecimento/documento', (c) => comoUsuario(c, (sql, usuario) => conhecimento.incluirDocumento(sql, usuario, c.body)), esquemas.incluirDocumento)

    .delete('/conhecimento/documento', (c) => comoUsuario(c, (sql, usuario) => conhecimento.excluirDocumento(sql, usuario, c.query.id)), esquemas.idNaConsulta)

    .post('/conhecimento/buscar', (c) => comoUsuario(c, (sql, usuario) => conhecimento.testarBusca(sql, usuario, c.body)), esquemas.buscarConhecimento)

    .post('/conhecimento/reindexar', (c) => comoUsuario(c, (sql, usuario) => conhecimento.reindexarTudo(sql, usuario)))

    .get('/ferramentas', (c) => comoUsuario(c, (sql, usuario) => ferramentas.listarFerramentas(sql, usuario)))

    .get('/ferramentas/embutidas', (c) => comoUsuario(c, (sql, usuario) => bots.ferramentasEmbutidas(sql, usuario)))

    .get('/ferramentas/disponiveis', (c) => comoUsuario(c, (sql, usuario) => ferramentas.ferramentasDisponiveis(sql, usuario)))

    .put('/ferramenta', (c) => comoUsuario(c, (sql, usuario) => ferramentas.incluirFerramenta(sql, usuario, c.body)), esquemas.incluirFerramenta)

    .patch('/ferramenta', (c) => comoUsuario(c, (sql, usuario) => ferramentas.alterarFerramenta(sql, usuario, c.body)), esquemas.alterarFerramenta)

    .delete('/ferramenta', (c) => comoUsuario(c, (sql, usuario) => ferramentas.excluirFerramenta(sql, usuario, c.query.id)), esquemas.idNaConsulta)

    .post('/ferramenta/testar', (c) => comoUsuario(c, (sql, usuario) => ferramentas.testarFerramenta(sql, usuario, c.body)), esquemas.testarFerramenta)

    .put('/bot/permissoes', (c) => comoUsuario(c, (sql, usuario) => bots.definirPermissoesBot(sql, usuario, c.body)), esquemas.permissoesBot)

    .post('/parametros/ia/testar-embeddings', (c) => comoUsuario(c, (sql, usuario) => parametros.testarEmbeddings(sql, usuario, c.body)), esquemas.testarEmbeddings)

    .post('/parametros/ia/testar', (c) => comoUsuario(c, (sql, usuario) => parametros.testarIa(sql, usuario, c.body)), esquemas.testarIa)

    .post('/ia/sugestao', (c) =>
      comoUsuario(c, (sql, usuario) => sugestoes.sugerirTexto(sql, usuario, c.body, c.request.signal)), esquemas.sugerirTexto)

    .post('/conversa/resumo', (c) => comoUsuario(c, (sql, usuario) => resumos.pedirResumo(sql, usuario, c.body)), esquemas.pedirResumo)

    .get('/conversa/resumo', (c) => comoUsuario(c, async (_sql, usuario) => resumos.consultarResumo(usuario, c.query.id)), esquemas.consultarResumo)

    .get('/parametros', (c) => comoUsuario(c, (sql, usuario) => parametros.parametrosSistema(sql, usuario)))

    .patch('/parametros', (c) => comoUsuario(c, (sql, usuario) => parametros.alterarParametros(sql, usuario, c.body)), esquemas.alterarParametros)

    .get('/atividades', (c) => comoUsuario(c, (sql, usuario) => atividades.atividades(sql, usuario, c.query)), esquemas.atividades)

    .get('/atividades/novas', (c) => comoUsuario(c, (sql, usuario) => atividades.atividadesNovas(sql, usuario)))

    .post('/atividades/vistas', (c) => comoUsuario(c, (sql, usuario) => atividades.marcarAtividadesVistas(sql, usuario)))

    .post('/atividade/concluir', (c) => comoUsuario(c, (sql, usuario) => atividades.concluirAtividade(sql, usuario, c.body.id)), esquemas.idNoCorpo)

    .post('/atividades/reacoes-vistas', (c) => comoUsuario(c, (sql, usuario) => atividades.concluirReacoesVistas(sql, usuario, c.body.mensagens)), esquemas.reacoesVistas)

    .put('/chamada/chat', (c) => comoUsuario(c, (sql, usuario) => chamadas.chatChamada(sql, usuario, c.body.id)), esquemas.idNoCorpo)

    .get('/chamada/dados', (c) => comoUsuario(c, (sql, usuario) => chamadas.dadosChamadaUsuario(sql, usuario, c.query.id)), esquemas.idNaConsulta)

    .get('/chamadas/pendentes', (c) => comoUsuario(c, (sql, usuario) => chamadas.chamadasPendentes(sql, usuario)))

    .get('/chamadas', (c) => comoUsuario(c, (sql, usuario) => chamadas.historicoChamadas(sql, usuario, c.query)), esquemas.historicoChamadas)

    .post('/chamada/video', async (c) => {
      await comoUsuario(c, (sql, usuario) => chamadas.ativarVideo(sql, usuario, c.body.id))
      return {}
    }, esquemas.idNoCorpo)

    .get('/ice', (c) => comOrigemPublica(c.request, () => chamadas.servidoresIce(c.usuario)))

    // --- SIP ---

    .get('/sip', (c) => comoUsuario(c, (sql, usuario) => sip.sip(sql, usuario)))

    .get('/sip/usuario', (c) => comoUsuario(c, (sql, usuario) => sip.sipDoUsuario(sql, usuario, c.query.usuario_id)), esquemas.sipUsuario)

    .put('/sip/usuario', (c) => comoUsuario(c, (sql, usuario) => sip.salvarSipDoUsuario(sql, usuario, c.body)), esquemas.salvarSipUsuario)

    .delete('/sip/usuario', (c) => comoUsuario(c, (sql, usuario) => sip.excluirSipDoUsuario(sql, usuario, c.query.usuario_id)), esquemas.sipUsuario)
}
