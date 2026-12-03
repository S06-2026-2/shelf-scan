import { useEffect, useRef, useState } from 'react'
import { modoDemonstracao, obterDetalhes } from '../api/livros'
import { useLivros } from '../estado/LivrosContext'
import type { DetalhesDoLivro, Livro } from '../tipos/livro'
import { detalhesLocais } from '../utilitarios/livro'
import './DetalhesLivro.css'

type Carga =
  | { tipo: 'carregando' }
  | { tipo: 'pronto'; detalhes: DetalhesDoLivro }
  | { tipo: 'erro'; mensagem: string }

// Painel com os dados completos do livro. Usa o <dialog> do navegador: o Esc fecha e o foco fica preso nele.
export function DetalhesLivro({ livro, onFechar }: { livro: Livro; onFechar: () => void }) {
  const caixa = useRef<HTMLDialogElement>(null)
  const [carga, setCarga] = useState<Carga>(
    modoDemonstracao ? { tipo: 'pronto', detalhes: detalhesLocais(livro) } : { tipo: 'carregando' },
  )
  const { enriquecendo, enriquecer } = useLivros()
  // Enquanto a IA trabalha no livro (a rodada automática depois de salvar ou a pedida aqui), o botão some
  const iaTrabalhando = enriquecendo.has(livro.id)
  const [resultadoDaIa, setResultadoDaIa] = useState<string | null>(null)

  useEffect(() => {
    // No modo de desenvolvimento o React roda o efeito duas vezes; abrir de novo um <dialog> aberto dá erro
    if (!caixa.current?.open) caixa.current?.showModal()
  }, [])

  // Busca de novo quando a IA termina, para o painel mostrar na hora o que ela completou
  useEffect(() => {
    if (modoDemonstracao || iaTrabalhando) return
    let cancelado = false
    obterDetalhes(livro.id)
      .then((detalhes) => {
        if (!cancelado) setCarga({ tipo: 'pronto', detalhes })
      })
      .catch((falha) => {
        if (!cancelado) {
          setCarga({ tipo: 'erro', mensagem: falha instanceof Error ? falha.message : 'Algo deu errado.' })
        }
      })
    return () => {
      cancelado = true
    }
  }, [livro.id, iaTrabalhando])

  async function completarComIa() {
    setResultadoDaIa(null)
    setResultadoDaIa(await enriquecer(livro.id))
  }

  return (
    <dialog ref={caixa} className="detalhes-livro" onClose={onFechar} aria-labelledby="titulo-detalhes">
      <h2 id="titulo-detalhes">{livro.titulo}</h2>

      {carga.tipo === 'carregando' && <p role="status">Carregando os detalhes…</p>}
      {carga.tipo === 'erro' && <p role="alert">{carga.mensagem}</p>}
      {carga.tipo === 'pronto' && <Dados detalhes={carga.detalhes} />}

      {iaTrabalhando && (
        <p className="detalhes-livro-ia" role="status">
          A IA está completando este livro…
        </p>
      )}
      {!iaTrabalhando && resultadoDaIa && (
        <p className="detalhes-livro-ia" role="status">
          {resultadoDaIa}
        </p>
      )}

      <div className="detalhes-livro-acoes">
        <button type="button" className="botao" onClick={() => caixa.current?.close()}>
          Fechar
        </button>
        {!modoDemonstracao && !iaTrabalhando && carga.tipo === 'pronto' && (
          <button type="button" className="botao botao-primario" onClick={() => void completarComIa()}>
            Completar com IA
          </button>
        )}
      </div>
    </dialog>
  )
}

function Dados({ detalhes }: { detalhes: DetalhesDoLivro }) {
  const linhas: [string, string | undefined][] = [
    ['Autores', detalhes.autores.join(', ') || undefined],
    ['Editora', detalhes.editora],
    ['ISBN', detalhes.isbn],
    ['Volume', detalhes.volume],
    ['Páginas', detalhes.paginas === undefined ? undefined : String(detalhes.paginas)],
    ['Gêneros', detalhes.tags.join(', ') || undefined],
  ]

  return (
    <>
      <dl>
        {linhas.map(([rotulo, valor]) => (
          <div key={rotulo} className="detalhes-livro-linha">
            <dt>{rotulo}</dt>
            <dd>{valor ?? '—'}</dd>
          </div>
        ))}
      </dl>
      <p className="detalhes-livro-sinopse">{detalhes.sinopse ?? 'Sem sinopse cadastrada.'}</p>
    </>
  )
}
