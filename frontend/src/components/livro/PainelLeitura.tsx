import { useState, type FormEvent } from 'react'
import { mudarLeitura } from '../../api/livros'
import { usuarioAtual } from '../../mocks/usuario'
import type { LeituraDoLivro, StatusDaLeitura } from '../../tipos/livro'
import { numeroOpcional } from '../../utilitarios/formulario'

const OPCOES: { valor: StatusDaLeitura; rotulo: string }[] = [
  { valor: 'quero-ler', rotulo: 'Quero ler' },
  { valor: 'lendo', rotulo: 'Lendo' },
  { valor: 'lido', rotulo: 'Lido' },
]

interface Propriedades {
  livroId: string
  leitura: LeituraDoLivro
  paginas?: number
  aoMudar: () => Promise<void>
}

// Status e página atual da leitura. O botão de salvar só aparece quando algo mudou.
export function PainelLeitura({ livroId, leitura, paginas, aoMudar }: Propriedades) {
  const [status, setStatus] = useState(leitura.status)
  const [pagina, setPagina] = useState(leitura.paginaAtual ? String(leitura.paginaAtual) : '')
  const [salvando, setSalvando] = useState(false)
  const [erro, setErro] = useState<string | null>(null)

  const mudou =
    status !== leitura.status || (status === 'lendo' && pagina !== String(leitura.paginaAtual ?? ''))

  async function salvar(evento: FormEvent) {
    evento.preventDefault()
    setErro(null)
    setSalvando(true)
    try {
      await mudarLeitura(usuarioAtual.id, livroId, { status, paginaAtual: numeroOpcional(pagina) })
      await aoMudar()
    } catch (falha) {
      setErro(falha instanceof Error ? falha.message : 'Não foi possível salvar a leitura.')
    } finally {
      setSalvando(false)
    }
  }

  return (
    <form className="detalhes-livro-leitura" onSubmit={salvar}>
      <fieldset className="campo">
        <legend>Leitura</legend>
        <div className="detalhes-livro-opcoes">
          {OPCOES.map((opcao) => (
            <label key={opcao.valor}>
              <input
                type="radio"
                name="status-da-leitura"
                value={opcao.valor}
                checked={status === opcao.valor}
                onChange={() => setStatus(opcao.valor)}
              />
              {opcao.rotulo}
            </label>
          ))}
        </div>
      </fieldset>

      {status === 'lendo' && (
        <div className="campo">
          <label htmlFor="pagina-da-leitura">Página atual{paginas ? ` (de ${paginas})` : ''}</label>
          <input
            id="pagina-da-leitura"
            type="number"
            min={0}
            max={paginas}
            step={1}
            value={pagina}
            onChange={(evento) => setPagina(evento.target.value)}
          />
        </div>
      )}

      {erro && (
        <p className="detalhes-livro-erro" role="alert">
          {erro}
        </p>
      )}

      {mudou && (
        <button type="submit" className="botao botao-pequeno" disabled={salvando}>
          {salvando ? 'Salvando…' : 'Salvar leitura'}
        </button>
      )}
    </form>
  )
}
