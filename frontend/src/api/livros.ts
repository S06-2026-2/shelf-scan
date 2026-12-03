import type {
  DetalhesDoLivro,
  EdicaoDoLivro,
  LeituraDoLivro,
  Livro,
  NovoLivro,
  ResumoDoEnriquecimento,
} from '../tipos/livro'
import { chamar, comJson, rotaDoUsuario } from './banco'
import {
  converterDetalhes,
  converterEnriquecimento,
  converterResumo,
  montarAtualizacao,
  montarCorpo,
  type EnriquecimentoDoContrato,
  type EstanteDoContrato,
  type LivroDetalheDoContrato,
  type LivroResumoDoContrato,
} from './livrosContrato'

// Quem já importava daqui continua funcionando
export { modoDemonstracao } from './banco'

// O enriquecimento consulta catálogos e o modelo (até 6 rodadas): leva bem mais que uma consulta comum.
const LIMITE_ENRIQUECIMENTO_MS = 90_000

// Livros da estante padrão do usuário (a que nasce com ele, "Minha estante").
export async function listarLivros(usuarioId: string): Promise<Livro[]> {
  const base = `/usuario/${encodeURIComponent(usuarioId)}`

  const respostaEstantes = await chamar(`${base}/estante`)
  const estantes: EstanteDoContrato[] = await respostaEstantes.json()
  const padrao = estantes.find((estante) => estante.padrao && estante.id !== null)
  if (!padrao) return []

  const respostaLivros = await chamar(`${base}/estante/${padrao.id}/livro`)
  const resumos: LivroResumoDoContrato[] = await respostaLivros.json()
  return resumos.map(converterResumo)
}

// Sem estanteId, o banco guarda o livro na estante padrão. Devolve o id do livro criado.
export async function salvarLivro(usuarioId: string, novo: NovoLivro): Promise<string> {
  const resposta = await chamar(`/usuario/${encodeURIComponent(usuarioId)}/livro`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(montarCorpo(novo)),
  })
  const criado: { id: number } = await resposta.json()
  return String(criado.id)
}

export async function obterDetalhes(livroId: string): Promise<DetalhesDoLivro> {
  const resposta = await chamar(`/livro/${encodeURIComponent(livroId)}`)
  const livro: LivroDetalheDoContrato = await resposta.json()
  return converterDetalhes(livro)
}

// O texto do OCR ajuda o agente a achar a edição; o banco recusa mais de 5000 caracteres.
export async function enriquecerLivro(
  usuarioId: string,
  livroId: string,
  textoBruto?: string,
): Promise<ResumoDoEnriquecimento> {
  const corpo = textoBruto ? { textoBruto: textoBruto.slice(0, 5000) } : {}
  const resposta = await chamar(
    `/usuario/${encodeURIComponent(usuarioId)}/livro/${encodeURIComponent(livroId)}/enriquecimento`,
    { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corpo) },
    LIMITE_ENRIQUECIMENTO_MS,
  )
  const dados: EnriquecimentoDoContrato = await resposta.json()
  return converterEnriquecimento(dados)
}

function rotaDoLivro(usuarioId: string, livroId: string): string {
  return `${rotaDoUsuario(usuarioId)}/livro/${encodeURIComponent(livroId)}`
}

// PATCH: campo vazio apaga o dado no banco
export async function editarLivro(usuarioId: string, livroId: string, edicao: EdicaoDoLivro): Promise<void> {
  await chamar(rotaDoLivro(usuarioId, livroId), comJson('PATCH', montarAtualizacao(edicao)))
}

// PUT da leitura do dono. "Lido" vai para a última página e "quero ler" volta à página 0; o banco ajusta sozinho.
export async function mudarLeitura(usuarioId: string, livroId: string, leitura: LeituraDoLivro): Promise<void> {
  await chamar(
    `${rotaDoLivro(usuarioId, livroId)}/leitura`,
    comJson('PUT', {
      status: leitura.status,
      paginaAtual: leitura.status === 'lendo' ? leitura.paginaAtual : undefined,
    }),
  )
}

// O banco recusa (409) excluir um livro emprestado; a mensagem dele vai para a tela
export async function excluirLivro(usuarioId: string, livroId: string): Promise<void> {
  await chamar(rotaDoLivro(usuarioId, livroId), { method: 'DELETE' })
}
