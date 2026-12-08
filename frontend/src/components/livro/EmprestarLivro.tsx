import { useEffect, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { emprestarLivro } from '../../api/emprestimos'
import { listarAmigos } from '../../api/social'
import { usuarioAtual } from '../../mocks/usuario'
import type { Pessoa } from '../../tipos/social'
import { daquiA } from '../../utilitarios/data'

type Amigos = { tipo: 'carregando' } | { tipo: 'pronto'; lista: Pessoa[] } | { tipo: 'erro'; mensagem: string }

interface Propriedades {
  livroId: string
  aoEmprestar: () => Promise<void>
  aoCancelar: () => void
}

// O banco só empresta para amigos e com devolução prevista depois de hoje (o padrão é daqui a 2 semanas).
export function EmprestarLivro({ livroId, aoEmprestar, aoCancelar }: Propriedades) {
  const [amigos, setAmigos] = useState<Amigos>({ tipo: 'carregando' })
  const [amigoId, setAmigoId] = useState('')
  const [devolverAte, setDevolverAte] = useState(daquiA(14))
  const [salvando, setSalvando] = useState(false)
  const [erro, setErro] = useState<string | null>(null)

  useEffect(() => {
    let cancelado = false
    listarAmigos(usuarioAtual.id)
      .then((lista) => {
        if (cancelado) return
        setAmigos({ tipo: 'pronto', lista })
        setAmigoId(lista[0]?.id ?? '')
      })
      .catch((falha) => {
        if (!cancelado) {
          setAmigos({ tipo: 'erro', mensagem: falha instanceof Error ? falha.message : 'Algo deu errado.' })
        }
      })
    return () => {
      cancelado = true
    }
  }, [])

  async function emprestar(evento: FormEvent) {
    evento.preventDefault()
    setErro(null)
    setSalvando(true)
    try {
      await emprestarLivro(usuarioAtual.id, livroId, amigoId, devolverAte)
      await aoEmprestar()
    } catch (falha) {
      setErro(falha instanceof Error ? falha.message : 'Não foi possível emprestar o livro.')
    } finally {
      setSalvando(false)
    }
  }

  if (amigos.tipo !== 'pronto' || amigos.lista.length === 0) {
    return (
      <div className="detalhes-livro-formulario">
        <p className="campo-largo" role={amigos.tipo === 'carregando' ? 'status' : 'alert'}>
          {amigos.tipo === 'carregando' && 'Carregando seus amigos…'}
          {amigos.tipo === 'erro' && amigos.mensagem}
          {amigos.tipo === 'pronto' && (
            <>
              Você só pode emprestar para amigos do Shelf Scan, e ainda não tem nenhum.{' '}
              <Link to="/perfil">Adicione amigos no Perfil</Link>.
            </>
          )}
        </p>
        <div className="detalhes-livro-acoes campo-largo">
          <button type="button" className="botao" onClick={aoCancelar}>
            Voltar
          </button>
        </div>
      </div>
    )
  }

  return (
    <form className="detalhes-livro-formulario" onSubmit={emprestar}>
      <div className="campo campo-largo">
        <label htmlFor="emprestar-amigo">Emprestar para</label>
        <select id="emprestar-amigo" value={amigoId} onChange={(e) => setAmigoId(e.target.value)}>
          {amigos.lista.map((amigo) => (
            <option key={amigo.id} value={amigo.id}>
              {amigo.nome}
            </option>
          ))}
        </select>
      </div>
      <div className="campo campo-largo">
        <label htmlFor="emprestar-data">Devolver até</label>
        <input
          id="emprestar-data"
          type="date"
          required
          min={daquiA(1)}
          value={devolverAte}
          onChange={(e) => setDevolverAte(e.target.value)}
        />
      </div>

      {erro && (
        <p className="detalhes-livro-erro campo-largo" role="alert">
          {erro}
        </p>
      )}

      <div className="detalhes-livro-acoes campo-largo">
        <button type="button" className="botao" onClick={aoCancelar} disabled={salvando}>
          Cancelar
        </button>
        <button type="submit" className="botao botao-primario" disabled={salvando}>
          {salvando ? 'Emprestando…' : 'Emprestar'}
        </button>
      </div>
    </form>
  )
}
