import { useState, type FormEvent } from 'react'
import { editarLivro } from '../../api/livros'
import { usuarioAtual } from '../../mocks/usuario'
import type { DetalhesDoLivro } from '../../tipos/livro'
import { numeroOpcional, separarLista } from '../../utilitarios/formulario'

interface Propriedades {
  livroId: string
  detalhes: DetalhesDoLivro
  aoSalvar: () => Promise<void>
  aoCancelar: () => void
}

// Todos os campos começam com o que o banco tem. Apagar um campo apaga o dado no banco.
export function EditarLivro({ livroId, detalhes, aoSalvar, aoCancelar }: Propriedades) {
  const [titulo, setTitulo] = useState(detalhes.titulo)
  const [autores, setAutores] = useState(detalhes.autores.join(', '))
  const [editora, setEditora] = useState(detalhes.editora ?? '')
  const [volume, setVolume] = useState(detalhes.volume ?? '')
  const [isbn, setIsbn] = useState(detalhes.isbn ?? '')
  const [paginas, setPaginas] = useState(detalhes.paginas === undefined ? '' : String(detalhes.paginas))
  const [generos, setGeneros] = useState(detalhes.tags.join(', '))
  const [sinopse, setSinopse] = useState(detalhes.sinopse ?? '')
  const [salvando, setSalvando] = useState(false)
  const [erro, setErro] = useState<string | null>(null)

  async function salvar(evento: FormEvent) {
    evento.preventDefault()
    if (titulo.trim() === '') {
      setErro('Informe o título do livro.')
      return
    }
    setErro(null)
    setSalvando(true)
    try {
      await editarLivro(usuarioAtual.id, livroId, {
        titulo: titulo.trim(),
        autores: separarLista(autores),
        editora: editora.trim(),
        volume: volume.trim(),
        isbn: isbn.trim(),
        paginas: numeroOpcional(paginas),
        generos: separarLista(generos),
        sinopse: sinopse.trim(),
      })
      await aoSalvar()
    } catch (falha) {
      setErro(falha instanceof Error ? falha.message : 'Não foi possível salvar as alterações.')
    } finally {
      setSalvando(false)
    }
  }

  return (
    <form className="detalhes-livro-formulario" onSubmit={salvar}>
      <div className="campo campo-largo">
        <label htmlFor="editar-titulo">Título</label>
        <input id="editar-titulo" maxLength={300} value={titulo} onChange={(e) => setTitulo(e.target.value)} />
      </div>
      <div className="campo campo-largo">
        <label htmlFor="editar-autores">Autor(es), separados por vírgula</label>
        <input id="editar-autores" value={autores} onChange={(e) => setAutores(e.target.value)} />
      </div>
      <div className="campo">
        <label htmlFor="editar-editora">Editora</label>
        <input id="editar-editora" maxLength={120} value={editora} onChange={(e) => setEditora(e.target.value)} />
      </div>
      <div className="campo">
        <label htmlFor="editar-volume">Volume</label>
        <input id="editar-volume" value={volume} onChange={(e) => setVolume(e.target.value)} />
      </div>
      <div className="campo">
        <label htmlFor="editar-isbn">ISBN</label>
        <input id="editar-isbn" value={isbn} onChange={(e) => setIsbn(e.target.value)} />
      </div>
      <div className="campo">
        <label htmlFor="editar-paginas">Páginas (total)</label>
        <input
          id="editar-paginas"
          type="number"
          min={0}
          step={1}
          value={paginas}
          onChange={(e) => setPaginas(e.target.value)}
        />
      </div>
      <div className="campo campo-largo">
        <label htmlFor="editar-generos">Gêneros, separados por vírgula</label>
        <input id="editar-generos" value={generos} onChange={(e) => setGeneros(e.target.value)} />
      </div>
      <div className="campo campo-largo">
        <label htmlFor="editar-sinopse">Sinopse</label>
        <textarea id="editar-sinopse" rows={5} value={sinopse} onChange={(e) => setSinopse(e.target.value)} />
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
          {salvando ? 'Salvando…' : 'Salvar alterações'}
        </button>
      </div>
    </form>
  )
}
