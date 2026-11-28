import { beforeAll, describe, expect, test } from 'bun:test'
import { chamar, criarConversa, criarUsuario, enviarTexto, noBanco, usuariosComuns, type UsuarioTeste } from './api.ts'

let ana: UsuarioTeste, bruno: UsuarioTeste, carla: UsuarioTeste
beforeAll(async () => ({ ana, bruno, carla } = await usuariosComuns()))

describe('conversas', () => {
  test('quem cria entra como membro e vê a conversa na lista', async () => {
    const conversa = await criarConversa(ana, [bruno])
    const { status, dados } = await chamar('GET', '/conversas', { token: ana.token })
    expect(status).toBe(200)
    expect(dados.map((c: { id: number }) => c.id)).toContain(conversa)
  })

  test('membro adicionado também vê; quem está fora não', async () => {
    const conversa = await criarConversa(ana, [bruno])
    const ids = async (u: UsuarioTeste) => (await chamar('GET', '/conversas', { token: u.token })).dados.map((c: { id: number }) => c.id)
    expect(await ids(bruno)).toContain(conversa)
    expect(await ids(carla)).not.toContain(conversa)
  })

  test('lista de membros só para quem participa; quem está fora recebe lista vazia', async () => {
    const conversa = await criarConversa(ana, [bruno])
    const membros = await chamar('GET', '/conversa/usuarios', { token: bruno.token, consulta: { conversa } })
    expect(membros.status).toBe(200)
    expect(membros.dados.map((m: { usuario_id: number }) => m.usuario_id).sort()).toEqual([ana.id, bruno.id].sort())
    const deFora = await chamar('GET', '/conversa/usuarios', { token: carla.token, consulta: { conversa } })
    expect(deFora.dados).toEqual([])
  })

  test('quem está fora não altera nem exclui a conversa', async () => {
    const conversa = await criarConversa(ana, [bruno])
    expect((await chamar('PATCH', '/conversa', { token: carla.token, corpo: { id: conversa, descricao: 'Invadida' } })).status).toBe(403)
    expect((await chamar('DELETE', '/conversa', { token: carla.token, consulta: { id: conversa } })).status).toBe(403)
  })
})

describe('imagem e emoji do grupo', () => {
  const daLista = async (u: UsuarioTeste, conversa: number) =>
    (await chamar('GET', '/conversas', { token: u.token })).dados.find((c: { id: number }) => c.id === conversa)

  test('emoji vale para todos os membros; vazio volta à letra', async () => {
    const grupo = await criarConversa(ana, [bruno, carla])
    expect((await chamar('PATCH', '/conversa', { token: bruno.token, corpo: { id: grupo, emoji: ' 🚀 ' } })).status).toBe(200)
    expect((await daLista(ana, grupo)).emoji).toBe('🚀')
    expect((await daLista(carla, grupo)).emoji).toBe('🚀')
    await chamar('PATCH', '/conversa', { token: ana.token, corpo: { id: grupo, emoji: '' } })
    expect((await daLista(ana, grupo)).emoji).toBeNull()
  })

  test('emoji composto conta como um; mais de um é recusado', async () => {
    const grupo = await criarConversa(ana, [bruno, carla])
    expect((await chamar('PATCH', '/conversa', { token: ana.token, corpo: { id: grupo, emoji: '👨‍👩‍👧' } })).status).toBe(200)
    expect((await chamar('PATCH', '/conversa', { token: ana.token, corpo: { id: grupo, emoji: '🚀🚀' } })).status).toBe(400)
  })

  test('imagem do grupo vira o avatar_url; tirar volta a nulo', async () => {
    const grupo = await criarConversa(ana, [bruno, carla])
    const identificador = crypto.randomUUID().replaceAll('-', '').padEnd(64, '0')
    const [anexo] = await noBanco((sql) => sql<{ id: number }[]>`
      insert into anexo (identificador, tipo, tamanho, nome, extensao, objeto)
      values (${identificador}, 2, 100, 'avatar.jpg', 'jpg', ${`avatar/${identificador}`}) returning id`)
    expect((await chamar('PATCH', '/conversa', { token: ana.token, corpo: { id: grupo, avatar_anexo_id: anexo!.id } })).status).toBe(200)
    expect((await daLista(bruno, grupo)).avatar_url).toContain(identificador)
    await chamar('PATCH', '/conversa', { token: ana.token, corpo: { id: grupo, avatar_anexo_id: null } })
    expect((await daLista(bruno, grupo)).avatar_url).toBeNull()
  })

  test('conversa direta não tem imagem nem emoji; quem está fora não muda', async () => {
    const direta = await criarConversa(ana, [bruno])
    expect((await chamar('PATCH', '/conversa', { token: ana.token, corpo: { id: direta, emoji: '🚀' } })).status).toBe(400)
    const grupo = await criarConversa(ana, [bruno, carla])
    const deFora = await criarUsuario()
    expect((await chamar('PATCH', '/conversa', { token: deFora.token, corpo: { id: grupo, emoji: '🚀' } })).status).toBe(403)
  })
})

describe('fixar e arquivar valem só para o usuário', () => {
  test('arquivar para um não arquiva para o outro', async () => {
    const conversa = await criarConversa(ana, [bruno])
    const arquivar = await chamar('PATCH', '/conversa/arquivada', { token: ana.token, corpo: { conversa, arquivada: true } })
    expect(arquivar.status).toBe(200)
    const daLista = async (u: UsuarioTeste) =>
      (await chamar('GET', '/conversas', { token: u.token })).dados.find((c: { id: number }) => c.id === conversa)
    expect((await daLista(ana)).arquivada_em).not.toBeNull()
    expect((await daLista(bruno)).arquivada_em).toBeNull()
  })

  test('não arquiva conversa da qual não participa', async () => {
    const conversa = await criarConversa(ana, [bruno])
    const { status } = await chamar('PATCH', '/conversa/arquivada', { token: carla.token, corpo: { conversa, arquivada: true } })
    expect(status).toBe(403)
  })

  test('fixadas seguem a ordem enviada', async () => {
    const primeira = await criarConversa(ana, [bruno])
    const segunda = await criarConversa(ana, [carla])
    const { status } = await chamar('PATCH', '/conversa/fixadas', { token: ana.token, corpo: { conversas: [segunda, primeira] } })
    expect(status).toBe(200)
    const lista = (await chamar('GET', '/conversas', { token: ana.token })).dados as { id: number; fixada_ordem: number | null }[]
    const ordem = (id: number) => lista.find((c) => c.id === id)!.fixada_ordem!
    expect(ordem(segunda)).toBeLessThan(ordem(primeira))
  })
})

describe('digitando e gravando', () => {
  test('participante avisa que está digitando', async () => {
    const conversa = await criarConversa(ana, [bruno])
    expect((await chamar('POST', '/conversa/digitando', { token: bruno.token, corpo: { id: conversa } })).status).toBe(200)
  })

  test('quem está fora não avisa digitando nem gravando', async () => {
    const conversa = await criarConversa(ana, [bruno])
    expect((await chamar('POST', '/conversa/digitando', { token: carla.token, corpo: { id: conversa } })).status).toBe(403)
    expect((await chamar('POST', '/conversa/gravando', { token: carla.token, corpo: { id: conversa } })).status).toBe(403)
  })
})

describe('sair da conversa', () => {
  const vinculoDe = async (quem: UsuarioTeste, conversa: number, alvo: UsuarioTeste) =>
    ((await chamar('GET', '/conversa/usuarios', { token: quem.token, consulta: { conversa } })).dados as { id: number; usuario_id: number }[])
      .find((m) => m.usuario_id === alvo.id)!.id

  test('quem sai não envia mais mensagens', async () => {
    const conversa = await criarConversa(ana, [bruno])
    const vinculo = await vinculoDe(bruno, conversa, bruno)
    expect((await chamar('DELETE', '/conversa/usuario', { token: bruno.token, consulta: { id: vinculo } })).status).toBe(200)
    expect((await enviarTexto(bruno, conversa, 'ainda aqui?')).status).toBe(403)
  })

  test('um membro não remove outro', async () => {
    const conversa = await criarConversa(ana, [bruno])
    const vinculoDaAna = await vinculoDe(bruno, conversa, ana)
    expect((await chamar('DELETE', '/conversa/usuario', { token: bruno.token, consulta: { id: vinculoDaAna } })).status).toBe(403)
  })

  test('no grupo, quem criou remove outro participante, que deixa de enviar', async () => {
    const conversa = await criarConversa(ana, [bruno, carla])
    const resposta = await chamar('DELETE', '/conversa/usuario', { token: ana.token, consulta: { id: await vinculoDe(ana, conversa, bruno) } })
    expect(resposta.status).toBe(200)
    expect(resposta.dados).toMatchObject({ conversa_id: conversa, usuario_id: bruno.id })
    expect((await enviarTexto(bruno, conversa, 'ainda aqui?')).status).toBe(403)
    const restantes = (await chamar('GET', '/conversa/usuarios', { token: carla.token, consulta: { conversa } })).dados as { usuario_id: number }[]
    expect(restantes.map((m) => m.usuario_id).sort()).toEqual([ana.id, carla.id].sort())
  })

  test('no grupo, quem não criou não remove os outros, e a recusa diz por quê', async () => {
    const conversa = await criarConversa(ana, [bruno, carla])
    const resposta = await chamar('DELETE', '/conversa/usuario', { token: bruno.token, consulta: { id: await vinculoDe(bruno, conversa, carla) } })
    expect(resposta.status).toBe(403)
    expect(resposta.dados.error).toBe('Só quem criou o grupo remove outros participantes.')
  })

  test('na conversa direta, nem quem criou remove o outro', async () => {
    const conversa = await criarConversa(ana, [bruno])
    expect((await chamar('DELETE', '/conversa/usuario', { token: ana.token, consulta: { id: await vinculoDe(ana, conversa, bruno) } })).status).toBe(403)
  })

  test('quem criou e já saiu do grupo não remove mais ninguém', async () => {
    const conversa = await criarConversa(ana, [bruno, carla])
    const vinculoDaCarla = await vinculoDe(ana, conversa, carla)
    await chamar('DELETE', '/conversa/usuario', { token: ana.token, consulta: { id: await vinculoDe(ana, conversa, ana) } })
    expect((await chamar('DELETE', '/conversa/usuario', { token: ana.token, consulta: { id: vinculoDaCarla } })).status).toBe(403)
  })

  test('a lista de participantes marca quem criou; saindo, ninguém fica marcado', async () => {
    const conversa = await criarConversa(ana, [bruno, carla])
    const criadores = async () =>
      ((await chamar('GET', '/conversa/usuarios', { token: bruno.token, consulta: { conversa } })).dados as { usuario_id: number; criador: boolean }[])
        .filter((m) => m.criador)
        .map((m) => m.usuario_id)
    expect(await criadores()).toEqual([ana.id])
    await chamar('DELETE', '/conversa/usuario', { token: ana.token, consulta: { id: await vinculoDe(ana, conversa, ana) } })
    expect(await criadores()).toEqual([])
  })
})

describe('ids inválidos nas checagens de acesso', () => {
  test.each([
    ['GET', '/mensagens', { consulta: { conversa: 0, mensagemreferencia: 0, mensagensprevias: 1, mensagensseguintes: 0 } }],
    ['DELETE', '/conversa/usuario', { consulta: { id: 0 } }],
    ['DELETE', '/mensagem', { consulta: { id: 0 } }],
    ['DELETE', '/usuario/contato', { consulta: { id: 0 } }],
  ] as const)('%s %s com id zero é 403', async (metodo, caminho, opcoes) => {
    expect((await chamar(metodo, caminho, { token: ana.token, ...opcoes })).status).toBe(403)
  })

  test('adicionar quem já é membro devolve o vínculo existente, sem erro', async () => {
    const conversa = await criarConversa(ana, [bruno])
    const { status, dados } = await chamar('PUT', '/conversa/usuario', { token: ana.token, corpo: { conversa_id: conversa, usuario_id: bruno.id } })
    expect(status).toBe(200)
    expect(dados).toMatchObject({ conversa_id: conversa, usuario_id: bruno.id })
  })
})
