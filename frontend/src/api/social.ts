import type { Pessoa } from '../tipos/social'
import { corDaPessoa, iniciaisDe } from '../utilitarios/pessoa'
import { chamar, comJson, rotaDoUsuario } from './banco'

// Amigo, solicitação e usuário vêm com id e nome (amigos e pedidos trazem também amigosEmComum)
interface PessoaDoContrato {
  id: number
  nome: string
  amigosEmComum?: number
}

function converterPessoa(pessoa: PessoaDoContrato): Pessoa {
  const id = String(pessoa.id)
  return {
    id,
    nome: pessoa.nome,
    iniciais: iniciaisDe(pessoa.nome),
    cor: corDaPessoa(id),
    amigosEmComum: pessoa.amigosEmComum,
  }
}

async function listar(caminho: string): Promise<Pessoa[]> {
  const resposta = await chamar(caminho)
  const pessoas: PessoaDoContrato[] = await resposta.json()
  return pessoas.map(converterPessoa)
}

export function listarAmigos(usuarioId: string): Promise<Pessoa[]> {
  return listar(`${rotaDoUsuario(usuarioId)}/amigo`)
}

export function listarPedidosRecebidos(usuarioId: string): Promise<Pessoa[]> {
  return listar(`${rotaDoUsuario(usuarioId)}/solicitacao-amizade/recebidas`)
}

export function listarPedidosEnviados(usuarioId: string): Promise<Pessoa[]> {
  return listar(`${rotaDoUsuario(usuarioId)}/solicitacao-amizade/enviadas`)
}

// O banco ainda não busca por nome nem e-mail: devolve todos os usuários, e a tela tira quem já é amigo
export function listarUsuarios(): Promise<Pessoa[]> {
  return listar('/usuario')
}

// Se a outra pessoa já tinha pedido, o banco faz a amizade na hora
export async function pedirAmizade(usuarioId: string, outroId: string): Promise<void> {
  await chamar(
    `${rotaDoUsuario(usuarioId)}/solicitacao-amizade`,
    comJson('POST', { destinatarioId: Number(outroId) }),
  )
}

export async function aceitarPedido(usuarioId: string, solicitanteId: string): Promise<void> {
  await chamar(
    `${rotaDoUsuario(usuarioId)}/solicitacao-amizade/${encodeURIComponent(solicitanteId)}/aceite`,
    comJson('POST', {}),
  )
}

// Serve para recusar um pedido recebido e também para cancelar um enviado
export async function recusarPedido(usuarioId: string, outroId: string): Promise<void> {
  await chamar(`${rotaDoUsuario(usuarioId)}/solicitacao-amizade/${encodeURIComponent(outroId)}`, {
    method: 'DELETE',
  })
}
