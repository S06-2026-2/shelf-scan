import { useEffect, useRef, useState } from 'react'
import { devolverLivro } from '../api/emprestimos'
import { excluirLivro, modoDemonstracao, obterDetalhes } from '../api/livros'
import { useLivros } from '../estado/LivrosContext'
import { usuarioAtual } from '../mocks/usuario'
import type { DetalhesDoLivro, Livro } from '../tipos/livro'
import { dataCurta } from '../utilitarios/data'
import { detalhesLocais } from '../utilitarios/livro'
import { EditarLivro } from './livro/EditarLivro'
import { EmprestarLivro } from './livro/EmprestarLivro'
import { PainelLeitura } from './livro/PainelLeitura'
import './DetalhesLivro.css'

type Carga =
  | { tipo: 'carregando' }
  | { tipo: 'pronto'; detalhes: DetalhesDoLivro }
  | { tipo: 'erro'; mensagem: string }

// O que o painel mostra: os dados, um dos formulários ou a confirmação de exclusão
type Modo = 'ver' | 'editar' | 'emprestar' | 'excluir'

// Painel com os dados completos do livro. Usa o <dialog> do navegador: o Esc fecha e o foco fica preso nele.
export function DetalhesLivro({ livro, onFechar }: { livro: Livro; onFechar: () => void }) {
  const caixa = useRef<HTMLDialogElement>(null)
  const [carga, setCarga] = useState<Carga>(
    modoDemonstracao ? { tipo: 'pronto', detalhes: detalhesLocais(livro) } : { tipo: 'carregando' },
  )
  const { enriquecendo, enriquecer, sincronizar } = useLivros()
  // Enquanto a IA trabalha no livro (a rodada automática depois de salvar ou a pedida aqui), as ações somem
  const iaTrabalhando = enriquecendo.has(livro.id)
  const [resultadoDaIa, setResultadoDaIa] = useState<string | null>(null)
  const [modo, setModo] = useState<Modo>('ver')
  // Muda a cada alteração salva, para buscar os detalhes de novo
  const [versao, setVersao] = useState(0)
  const [ocupado, setOcupado] = useState(false)
  const [erro, setErro] = useState<string | null>(null)

  useEffect(() => {
    // No modo de desenvolvimento o React roda o efeito duas vezes; abrir de novo um <dialog> aberto dá erro
    if (!caixa.current?.open) caixa.current?.showModal()
  }, [])

  // Busca de novo quando a IA termina ou quando algo foi salvo, para o painel mostrar o estado do banco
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
  }, [livro.id, iaTrabalhando, versao])

  function irPara(proximo: Modo) {
    setErro(null)
    setModo(proximo)
  }

  function fechar() {
    caixa.current?.close()
  }

  // Depois de uma mudança: volta aos dados, busca os detalhes e a estante de novo
  async function depoisDeMudar() {
    irPara('ver')
    setVersao((atual) => atual + 1)
    await sincronizar()
  }

  // Roda uma ação do painel; se o banco recusar, a mensagem dele aparece e o painel continua aberto
  async function executar(acao: () => Promise<void>): Promise<boolean> {
    setErro(null)
    setOcupado(true)
    try {
      await acao()
      return true
    } catch (falha) {
      setErro(falha instanceof Error ? falha.message : 'Algo deu errado.')
      return false
    } finally {
      setOcupado(false)
    }
  }

  async function excluir() {
    if (await executar(() => excluirLivro(usuarioAtual.id, livro.id))) {
      await sincronizar()
      fechar()
    }
  }

  async function devolver() {
    if (await executar(() => devolverLivro(usuarioAtual.id, livro.id))) await depoisDeMudar()
  }

  async function completarComIa() {
    setResultadoDaIa(null)
    setResultadoDaIa(await enriquecer(livro.id))
  }

  const detalhes = carga.tipo === 'pronto' ? carga.detalhes : null
  // Editar, emprestar e excluir só existem com o banco, com os dados carregados e sem nada em andamento
  const acoesLiberadas = !modoDemonstracao && !ocupado && !iaTrabalhando

  return (
    <dialog ref={caixa} className="detalhes-livro" onClose={onFechar} aria-labelledby="titulo-detalhes">
      <h2 id="titulo-detalhes">{detalhes?.titulo ?? livro.titulo}</h2>

      {carga.tipo === 'carregando' && <p role="status">Carregando os detalhes…</p>}
      {carga.tipo === 'erro' && <p role="alert">{carga.mensagem}</p>}

      {detalhes && modo === 'ver' && (
        <>
          <Dados detalhes={detalhes} />
          {detalhes.emprestimo && (
            <p className="detalhes-livro-emprestimo">
              Emprestado para {detalhes.emprestimo.para}, com devolução até {dataCurta(detalhes.emprestimo.devolverAte)}.
              Registre a devolução para poder excluir o livro.
            </p>
          )}
          {!modoDemonstracao && (
            <PainelLeitura
              key={`${detalhes.leitura.status}-${detalhes.leitura.paginaAtual ?? ''}`}
              livroId={livro.id}
              leitura={detalhes.leitura}
              paginas={detalhes.paginas}
              aoMudar={depoisDeMudar}
            />
          )}
        </>
      )}

      {detalhes && modo === 'editar' && (
        <EditarLivro livroId={livro.id} detalhes={detalhes} aoSalvar={depoisDeMudar} aoCancelar={() => irPara('ver')} />
      )}

      {modo === 'emprestar' && (
        <EmprestarLivro livroId={livro.id} aoEmprestar={depoisDeMudar} aoCancelar={() => irPara('ver')} />
      )}

      {detalhes && modo === 'excluir' && (
        <div className="detalhes-livro-confirmacao">
          <p>Excluir "{detalhes.titulo}" da sua estante? Não dá para desfazer.</p>
          <div className="detalhes-livro-acoes">
            <button type="button" className="botao" onClick={() => irPara('ver')} disabled={ocupado}>
              Cancelar
            </button>
            <button type="button" className="botao botao-perigo" onClick={() => void excluir()} disabled={ocupado}>
              {ocupado ? 'Excluindo…' : 'Excluir'}
            </button>
          </div>
        </div>
      )}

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

      {erro && (
        <p className="detalhes-livro-erro" role="alert">
          {erro}
        </p>
      )}

      {modo === 'ver' && (
        <div className="detalhes-livro-acoes">
          <button type="button" className="botao" onClick={fechar}>
            Fechar
          </button>
          {detalhes && acoesLiberadas && (
            <>
              <button type="button" className="botao" onClick={() => irPara('editar')}>
                Editar
              </button>
              {detalhes.emprestimo ? (
                <button type="button" className="botao" onClick={() => void devolver()}>
                  Registrar devolução
                </button>
              ) : (
                <>
                  <button type="button" className="botao" onClick={() => irPara('emprestar')}>
                    Emprestar
                  </button>
                  <button type="button" className="botao botao-perigo" onClick={() => irPara('excluir')}>
                    Excluir
                  </button>
                </>
              )}
              <button type="button" className="botao botao-primario" onClick={() => void completarComIa()}>
                Completar com IA
              </button>
            </>
          )}
        </div>
      )}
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
