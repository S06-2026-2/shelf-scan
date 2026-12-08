import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { modoDemonstracao } from '../api/banco'
import { devolverLivro, listarEmprestimos } from '../api/emprestimos'
import { useLivros } from '../estado/LivrosContext'
import { usuarioAtual } from '../mocks/usuario'
import type { Emprestimo } from '../tipos/emprestimo'
import { dataCurta, textoDoPrazo } from '../utilitarios/data'
import './Emprestimos.css'

type Carga = { tipo: 'carregando' } | { tipo: 'pronto'; lista: Emprestimo[] } | { tipo: 'erro'; mensagem: string }

// Nunca lança: a falha vira o estado de erro da tela.
async function buscar(): Promise<Carga> {
  try {
    return { tipo: 'pronto', lista: await listarEmprestimos(usuarioAtual.id) }
  } catch (falha) {
    return { tipo: 'erro', mensagem: falha instanceof Error ? falha.message : 'Algo deu errado.' }
  }
}

export function Emprestimos() {
  const { sincronizar } = useLivros()
  const [carga, setCarga] = useState<Carga>({ tipo: 'carregando' })
  // id do livro cuja devolução está sendo registrada
  const [devolvendo, setDevolvendo] = useState<string | null>(null)
  const [erro, setErro] = useState<string | null>(null)

  const carregar = useCallback(async () => {
    setCarga(await buscar())
  }, [])

  useEffect(() => {
    if (!modoDemonstracao) void buscar().then(setCarga)
  }, [])

  async function devolver(emprestimo: Emprestimo) {
    setErro(null)
    setDevolvendo(emprestimo.livroId)
    try {
      await devolverLivro(usuarioAtual.id, emprestimo.livroId)
      await Promise.all([carregar(), sincronizar()])
    } catch (falha) {
      setErro(falha instanceof Error ? falha.message : 'Não foi possível registrar a devolução.')
    } finally {
      setDevolvendo(null)
    }
  }

  return (
    <div className="emprestimos">
      <header>
        <h1>Empréstimos</h1>
        <p className="emprestimos-descricao">
          Para emprestar um livro, abra ele na <Link to="/estante">estante</Link> e use "Emprestar". Só dá para
          emprestar para amigos.
        </p>
      </header>

      {modoDemonstracao ? (
        <p className="emprestimos-vazio">Os empréstimos precisam do banco de dados conectado.</p>
      ) : (
        <>
          {erro && (
            <p className="emprestimos-erro" role="alert">
              {erro}
            </p>
          )}
          {carga.tipo === 'carregando' && (
            <p className="emprestimos-vazio" role="status">
              Carregando os empréstimos…
            </p>
          )}
          {carga.tipo === 'erro' && (
            <div role="alert">
              <p className="emprestimos-vazio">{carga.mensagem}</p>
              <button type="button" className="botao" onClick={() => void carregar()}>
                Tentar de novo
              </button>
            </div>
          )}
          {carga.tipo === 'pronto' && (
            <>
              <Lista
                id="emprestei"
                titulo="Emprestei"
                vazio="Nenhum livro seu está emprestado."
                itens={carga.lista.filter((item) => item.papel === 'dono')}
                devolvendo={devolvendo}
                aoDevolver={devolver}
              />
              <Lista
                id="peguei"
                titulo="Peguei emprestado"
                vazio="Você não está com nenhum livro emprestado."
                itens={carga.lista.filter((item) => item.papel === 'mutuario')}
              />
            </>
          )}
        </>
      )}
    </div>
  )
}

interface ListaProps {
  id: string
  titulo: string
  vazio: string
  itens: Emprestimo[]
  devolvendo?: string | null
  // só quem emprestou registra a devolução
  aoDevolver?: (emprestimo: Emprestimo) => void
}

function Lista({ id, titulo, vazio, itens, devolvendo = null, aoDevolver }: ListaProps) {
  return (
    <section aria-labelledby={`titulo-${id}`} className="emprestimos-secao">
      <h2 id={`titulo-${id}`}>{titulo}</h2>
      {itens.length === 0 ? (
        <p className="emprestimos-vazio">{vazio}</p>
      ) : (
        <ul className="emprestimos-lista">
          {itens.map((item) => (
            <li key={item.livroId} className="emprestimo">
              <div className="emprestimo-texto">
                <strong>{item.titulo}</strong>
                <span>
                  {item.papel === 'dono' ? `com ${item.outraPessoa}` : `de ${item.outraPessoa}`} · desde{' '}
                  {dataCurta(item.desde)}
                  {item.devolverAte && ` · devolver até ${dataCurta(item.devolverAte)}`}
                </span>
              </div>
              {item.diasParaVencimento !== undefined && (
                <span
                  className={`emprestimo-prazo${item.vencido ? ' vencido' : item.vencendo ? ' vencendo' : ''}`}
                >
                  {textoDoPrazo(item.diasParaVencimento)}
                </span>
              )}
              {aoDevolver && (
                <button
                  type="button"
                  className="botao botao-pequeno"
                  disabled={devolvendo !== null}
                  onClick={() => aoDevolver(item)}
                >
                  {devolvendo === item.livroId ? 'Registrando…' : 'Registrar devolução'}
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
