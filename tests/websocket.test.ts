import { afterEach, beforeAll, describe, expect, test } from 'bun:test'
import { chamar, conectarSocket, criarConversa, criarUsuario, enviarTexto, type SocketTeste, type UsuarioTeste } from './api.ts'

// Usuarios proprios: o status online de um afeta o que os outros arquivos veem.
let ana: UsuarioTeste, bruno: UsuarioTeste, carla: UsuarioTeste
beforeAll(async () => {
  ;[ana, bruno, carla] = await Promise.all([criarUsuario('Ana Socket'), criarUsuario('Bruno Socket'), criarUsuario('Carla Socket')])
})

const abertos: SocketTeste[] = []
async function conectar(usuario?: UsuarioTeste) {
  const socket = await conectarSocket(usuario)
  abertos.push(socket)
  return socket
}
afterEach(async () => {
  await Promise.all(abertos.splice(0).map((socket) => socket.fechar()))
  await Bun.sleep(100)
})

const online = async (quem: UsuarioTeste) => (await chamar('GET', '/contatos/online', { token: quem.token })).dados as number[]

describe('login pelo socket', () => {
  test('JSON inválido recebe erro', async () => {
    const socket = await conectar()
    socket.enviar('isto não é json')
    const erro = await socket.esperar((e) => e.tipo === 9)
    expect(String(erro.message)).toContain('JSON inválido')
  })

  test('mensagem sem "tipo" recebe erro', async () => {
    const socket = await conectar()
    socket.enviar({ token: 'x' })
    const erro = await socket.esperar((e) => e.tipo === 9)
    expect(String(erro.message)).toContain('"tipo" não encontrado')
  })

  test('token inválido recebe erro e não conecta', async () => {
    await criarConversa(ana, [bruno])
    const socket = await conectar()
    socket.enviar({ tipo: 1, token: 'token-falso' })
    await socket.esperar((e) => e.tipo === 0)
    expect(await online(bruno)).not.toContain(ana.id)
  })
})

describe('online e offline', () => {
  test('contato de conversa direta aparece online e recebe o aviso', async () => {
    await criarConversa(ana, [bruno])
    const doBruno = await conectar(bruno)
    await conectar(ana)
    const aviso = await doBruno.esperar((e) => e.tipo === 60 && e.usuario_id === ana.id)
    expect(aviso.online).toBe(true)
    expect(await online(bruno)).toContain(ana.id)
  })

  test('quem não tem conversa direta não recebe o aviso nem vê online', async () => {
    const daCarla = await conectar(carla)
    await conectar(ana)
    await daCarla.nadaChega((e) => e.tipo === 60 && e.usuario_id === ana.id)
    const conversaSoEmGrupo = await criarConversa(ana, [carla, bruno])
    expect(conversaSoEmGrupo).toBeGreaterThan(0)
    expect(await online(carla)).not.toContain(ana.id)
  })

  test('com duas abas, só fica offline ao fechar a última', async () => {
    await criarConversa(ana, [bruno])
    const doBruno = await conectar(bruno)
    const aba1 = await conectar(ana)
    const aba2 = await conectar(ana)
    await aba1.fechar()
    await doBruno.nadaChega((e) => e.tipo === 60 && e.usuario_id === ana.id && e.online === false)
    expect(await online(bruno)).toContain(ana.id)
    await aba2.fechar()
    await doBruno.esperar((e) => e.tipo === 60 && e.usuario_id === ana.id && e.online === false)
    expect(await online(bruno)).not.toContain(ana.id)
  })
})

describe('presença', () => {
  const presenca = async (quem: UsuarioTeste, de: UsuarioTeste) =>
    ((await chamar('GET', '/contatos/presenca', { token: quem.token })).dados as { usuario_id: number; estado: string; visto_em: string | null }[])
      .find((p) => p.usuario_id === de.id)!
  const privacidade = (quem: UsuarioTeste, corpo: Record<string, boolean>) => chamar('PATCH', '/usuario', { token: quem.token, corpo: { id: quem.id, ...corpo } })

  test('aba escondida deixa ausente; ao sair do ativo grava o visto por último', async () => {
    await criarConversa(ana, [bruno])
    const doBruno = await conectar(bruno)
    const daAna = await conectar(ana)
    await doBruno.esperar((e) => e.tipo === 60 && e.usuario_id === ana.id && e.estado === 'ativo')
    daAna.enviar({ tipo: 63, ativo: false, conversa_id: null })
    const ausente = await doBruno.esperar((e) => e.tipo === 60 && e.usuario_id === ana.id && e.estado === 'ausente')
    expect(ausente.online).toBe(true)
    expect(ausente.visto_em).not.toBeNull()
    expect((await presenca(bruno, ana)).estado).toBe('ausente')
    daAna.enviar({ tipo: 63, ativo: true, conversa_id: null })
    await doBruno.esperar((e) => e.tipo === 60 && e.usuario_id === ana.id && e.estado === 'ativo')
  })

  test('conversa aberta avisa os membros e aparece nos presentes, mesmo parada; escondida sai', async () => {
    const conversa = await criarConversa(ana, [bruno])
    const doBruno = await conectar(bruno)
    const daAna = await conectar(ana)
    daAna.enviar({ tipo: 63, ativo: true, conversa_id: conversa })
    await doBruno.esperar((e) => e.tipo === 63 && e.usuario_id === ana.id && e.conversa_id === conversa && e.aberta === true)
    expect((await chamar('GET', '/conversa/presentes', { token: bruno.token, consulta: { conversa } })).dados).toEqual([ana.id])
    daAna.enviar({ tipo: 63, ativo: false, conversa_id: conversa })
    await doBruno.esperar((e) => e.tipo === 60 && e.usuario_id === ana.id && e.estado === 'ausente')
    expect((await chamar('GET', '/conversa/presentes', { token: bruno.token, consulta: { conversa } })).dados).toEqual([ana.id])
    daAna.enviar({ tipo: 63, ativo: false, conversa_id: null })
    await doBruno.esperar((e) => e.tipo === 63 && e.usuario_id === ana.id && e.aberta === false)
    expect((await chamar('GET', '/conversa/presentes', { token: bruno.token, consulta: { conversa } })).dados).toEqual([])
  })

  test('sem mostrar a conversa nem o visto por último, os outros não veem', async () => {
    const conversa = await criarConversa(ana, [bruno])
    await privacidade(ana, { mostrar_na_conversa: false, mostrar_visto_em: false })
    try {
      const doBruno = await conectar(bruno)
      const daAna = await conectar(ana)
      daAna.enviar({ tipo: 63, ativo: true, conversa_id: conversa })
      await doBruno.nadaChega((e) => e.tipo === 63 && e.usuario_id === ana.id)
      daAna.enviar({ tipo: 63, ativo: false, conversa_id: null })
      const ausente = await doBruno.esperar((e) => e.tipo === 60 && e.usuario_id === ana.id && e.estado === 'ausente')
      expect(ausente.visto_em).toBeNull()
      expect((await presenca(bruno, ana)).visto_em).toBeNull()
    } finally {
      await privacidade(ana, { mostrar_na_conversa: true, mostrar_visto_em: true })
    }
  })

  test('aparecer offline vale na hora, esconde a conexão e o próprio usuário vê como aparece', async () => {
    await criarConversa(ana, [bruno])
    const doBruno = await conectar(bruno)
    const daAna = await conectar(ana)
    await daAna.esperar((e) => e.tipo === 60 && e.usuario_id === ana.id && e.estado === 'ativo')
    await doBruno.esperar((e) => e.tipo === 60 && e.usuario_id === ana.id && e.estado === 'ativo')
    try {
      expect((await privacidade(ana, { aparecer_offline: true })).status).toBe(200)
      await doBruno.esperar((e) => e.tipo === 60 && e.usuario_id === ana.id && e.estado === 'offline')
      await daAna.esperar((e) => e.tipo === 60 && e.usuario_id === ana.id && e.estado === 'offline')
      expect(await online(bruno)).not.toContain(ana.id)
      expect((await presenca(bruno, ana)).estado).toBe('offline')
      expect((await chamar('GET', '/usuario/privacidade', { token: ana.token })).dados).toEqual({ mostrar_visto_em: true, mostrar_na_conversa: true, aparecer_offline: true })
    } finally {
      await privacidade(ana, { aparecer_offline: false })
    }
    await doBruno.esperar((e) => e.tipo === 60 && e.usuario_id === ana.id && e.estado === 'ativo')
  })
})

describe('eventos chegam só a quem participa', () => {
  test('digitando', async () => {
    const conversa = await criarConversa(ana, [bruno])
    const doBruno = await conectar(bruno)
    const daCarla = await conectar(carla)
    const daAna = await conectar(ana)
    await chamar('POST', '/conversa/digitando', { token: ana.token, corpo: { id: conversa } })
    await doBruno.esperar((e) => e.tipo === 4 && e.conversa_id === conversa && e.usuario_id === ana.id)
    await daCarla.nadaChega((e) => e.tipo === 4)
    await daAna.nadaChega((e) => e.tipo === 4)
  })

  test('nova mensagem, com o nome de quem enviou e o texto resumido', async () => {
    const conversa = await criarConversa(ana, [bruno])
    const doBruno = await conectar(bruno)
    const daCarla = await conectar(carla)
    await enviarTexto(ana, conversa, 'oi @[Bruno](1)\n```ts\nconst a = 1\n```')
    const aviso = await doBruno.esperar((e) => e.tipo === 2)
    expect(aviso).toMatchObject({ titulo: 'Ana Socket', mensagem: 'oi @Bruno Código (ts)' })
    await daCarla.nadaChega((e) => e.tipo === 2)
  })

  test('reação', async () => {
    const conversa = await criarConversa(ana, [bruno])
    const enviada = await enviarTexto(ana, conversa, 'reaja')
    const daAna = await conectar(ana)
    await chamar('PUT', '/mensagem/reacao', { token: bruno.token, corpo: { mensagem_id: enviada.dados.id, emoji: '❤️' } })
    const aviso = await daAna.esperar((e) => e.tipo === 7)
    expect(aviso).toMatchObject({ conversa_id: conversa, mensagem_id: enviada.dados.id, usuario_id: bruno.id, emoji: '❤️', acao: 'add' })
  })

  test('status: quem enviou fica sabendo quando o outro visualiza', async () => {
    const conversa = await criarConversa(ana, [bruno])
    const enviada = await enviarTexto(ana, conversa, 'viu?')
    const daAna = await conectar(ana)
    await chamar('POST', '/mensagem/visualizar', { token: bruno.token, corpo: { conversa, mensagem: enviada.dados.id } })
    const aviso = await daAna.esperar((e) => e.tipo === 3)
    expect(aviso).toMatchObject({ grupo: conversa, mensagens: String(enviada.dados.id) })
  })

  test('status: os outros ficam sabendo quando o autor exclui a mensagem', async () => {
    const conversa = await criarConversa(ana, [bruno, carla])
    const enviada = await enviarTexto(ana, conversa, 'vou excluir')
    const [doBruno, daCarla] = [await conectar(bruno), await conectar(carla)]
    await chamar('DELETE', '/mensagem', { token: ana.token, consulta: { id: enviada.dados.id } })
    for (const socket of [doBruno, daCarla]) {
      expect(await socket.esperar((e) => e.tipo === 3)).toMatchObject({ grupo: conversa, mensagens: String(enviada.dados.id) })
    }
  })

  test('chamada: convidado é avisado, e as outras abas de quem atende param de tocar', async () => {
    const conversa = await criarConversa(ana, [bruno])
    const doBruno1 = await conectar(bruno)
    const doBruno2 = await conectar(bruno)
    const daCarla = await conectar(carla)
    const ligacao = await chamar('PUT', '/chamada/iniciar', { token: ana.token, corpo: { tipo: 1, usuarios: [{ id: ana.id }, { id: bruno.id }], conversa_id: conversa } })
    const id = ligacao.dados.id
    await doBruno1.esperar((e) => e.tipo === 51 && e.chamada_id === id && e.usuario_id === ana.id)
    await doBruno2.esperar((e) => e.tipo === 51 && e.chamada_id === id)
    await chamar('POST', '/chamada/entrar', { token: bruno.token, corpo: { id } })
    // O aviso de "entrou" vai também ao próprio Bruno, para a outra aba parar de tocar
    await doBruno2.esperar((e) => e.tipo === 54 && e.chamada_id === id && e.usuario_id === bruno.id)
    await daCarla.nadaChega((e) => e.chamada_id === id)
  })

  test('sinal da chamada: vai só a quem está nela, e quem não entrou não envia', async () => {
    const conversa = await criarConversa(ana, [bruno, carla])
    const daAna = await conectar(ana)
    const doBruno = await conectar(bruno)
    const daCarla = await conectar(carla)
    const ligacao = await chamar('PUT', '/chamada/iniciar', { token: ana.token, corpo: { tipo: 2, usuarios: [{ id: ana.id }, { id: bruno.id }, { id: carla.id }], conversa_id: conversa } })
    const id = ligacao.dados.id
    await chamar('POST', '/chamada/entrar', { token: bruno.token, corpo: { id } })

    daAna.enviar({ tipo: 57, chamada_id: id, dados: { acao: 'ponteiro', x: 0.5, y: 0.25 } })
    const sinal = await doBruno.esperar((e) => e.tipo === 57 && e.chamada_id === id)
    expect(sinal.usuario_id).toBe(ana.id)
    expect(sinal.dados).toEqual({ acao: 'ponteiro', x: 0.5, y: 0.25 })
    await daCarla.nadaChega((e) => e.tipo === 57)

    daCarla.enviar({ tipo: 57, chamada_id: id, dados: { acao: 'ponteiro', x: 0, y: 0 } })
    await doBruno.nadaChega((e) => e.tipo === 57 && e.usuario_id === carla.id)
  })

  test('conversa nova: quem é adicionado recebe o aviso', async () => {
    const doBruno = await conectar(bruno)
    const conversa = await criarConversa(ana, [bruno])
    await doBruno.esperar((e) => e.tipo === 40 && e.conversa_id === conversa)
  })

  test('participante removido: ele e quem fica recebem o aviso (tipo 40)', async () => {
    const conversa = await criarConversa(ana, [bruno, carla])
    const doBruno = await conectar(bruno)
    const daCarla = await conectar(carla)
    const membros = (await chamar('GET', '/conversa/usuarios', { token: ana.token, consulta: { conversa } })).dados as { id: number; usuario_id: number }[]
    const vinculo = membros.find((m) => m.usuario_id === bruno.id)!.id
    expect((await chamar('DELETE', '/conversa/usuario', { token: ana.token, consulta: { id: vinculo } })).status).toBe(200)
    await doBruno.esperar((e) => e.tipo === 40 && e.conversa_id === conversa && e.usuario_id === ana.id)
    await daCarla.esperar((e) => e.tipo === 40 && e.conversa_id === conversa && e.usuario_id === ana.id)
  })
})

describe('contatos', () => {
  test('conta nova, nome trocado e conta excluída avisam todas as conexões (tipo 66)', async () => {
    const daAna = await conectar(ana)
    const doBruno = await conectar(bruno)
    const nova = await criarUsuario('Conta Nova Socket')
    await daAna.esperar((e) => e.tipo === 66)
    await doBruno.esperar((e) => e.tipo === 66)

    daAna.eventos.length = 0
    await chamar('PATCH', '/usuario', { token: nova.token, corpo: { id: nova.id, nome: 'Conta Renomeada Socket' } })
    await daAna.esperar((e) => e.tipo === 66)

    // Mudar só a privacidade não mexe nos contatos
    daAna.eventos.length = 0
    await chamar('PATCH', '/usuario', { token: nova.token, corpo: { id: nova.id, mostrar_visto_em: false } })
    await daAna.nadaChega((e) => e.tipo === 66)

    await chamar('DELETE', '/usuario', { token: nova.token, consulta: { id: nova.id } })
    await daAna.esperar((e) => e.tipo === 66)
  })
})
