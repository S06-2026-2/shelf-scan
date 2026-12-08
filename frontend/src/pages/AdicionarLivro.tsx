import { useEffect, useRef, useState, type DragEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { modoDemonstracao, reconhecerLivro } from '../api/ocr'
import { CameraFoto } from '../components/CameraFoto'
import { Passos } from '../components/Passos'
import { reduzirImagem } from '../utilitarios/imagem'
import './AdicionarLivro.css'

const TIPOS_ACEITOS = ['image/jpeg', 'image/png', 'image/webp']
const LIMITE_BYTES = 10 * 1024 * 1024

function formatarTamanho(bytes: number): string {
  return bytes >= 1024 * 1024
    ? `${(bytes / 1024 / 1024).toFixed(1)} MB`
    : `${Math.max(1, Math.round(bytes / 1024))} KB`
}

export function AdicionarLivro() {
  const navegar = useNavigate()
  const [arquivo, setArquivo] = useState<File | null>(null)
  const [previa, setPrevia] = useState<string | null>(null)
  const [lendo, setLendo] = useState(false)
  const [erro, setErro] = useState<string | null>(null)
  const [arrastando, setArrastando] = useState(false)
  const [cameraAberta, setCameraAberta] = useState(false)
  // Campo de arquivo com capture: no celular sem câmera ao vivo, abre o app da câmera
  const entradaDaCamera = useRef<HTMLInputElement>(null)

  // A URL da pré-visualização é criada ao escolher o arquivo e liberada ao trocar ou sair da tela.
  const urlAtual = useRef<string | null>(null)

  useEffect(() => {
    return () => {
      if (urlAtual.current) URL.revokeObjectURL(urlAtual.current)
    }
  }, [])

  function trocarPrevia(novo: File) {
    if (urlAtual.current) URL.revokeObjectURL(urlAtual.current)
    urlAtual.current = URL.createObjectURL(novo)
    setPrevia(urlAtual.current)
  }

  function escolher(novo: File | undefined) {
    if (!novo) return
    if (!TIPOS_ACEITOS.includes(novo.type)) {
      setErro('Use um arquivo JPG, PNG ou WebP.')
      return
    }
    if (novo.size > LIMITE_BYTES) {
      setErro('A imagem passa de 10 MB. Escolha uma menor.')
      return
    }
    setErro(null)
    setArquivo(novo)
    trocarPrevia(novo)
  }

  function aoSoltar(evento: DragEvent<HTMLLabelElement>) {
    evento.preventDefault()
    setArrastando(false)
    if (!lendo) escolher(evento.dataTransfer.files[0])
  }

  // A câmera ao vivo só existe em localhost ou HTTPS. Fora disso (celular pelo IP da rede), usa o campo com capture.
  function abrirCamera() {
    if (typeof navigator.mediaDevices?.getUserMedia === 'function') setCameraAberta(true)
    else entradaDaCamera.current?.click()
  }

  async function reconhecer() {
    if (!arquivo) return
    setLendo(true)
    setErro(null)
    try {
      const imagem = await reduzirImagem(arquivo)
      const leitura = await reconhecerLivro(imagem)
      navegar('/estante/adicionar/confirmar', { state: { leitura, imagem } })
    } catch (falha) {
      setErro(falha instanceof Error ? falha.message : 'Algo deu errado.')
    } finally {
      setLendo(false)
    }
  }

  return (
    <div className="adicionar">
      <Passos atual={1} />

      <header>
        <h1>Adicionar livro via OCR</h1>
        <p className="adicionar-descricao">
          Envie uma foto nítida da capa ou da lombada do livro, ou tire uma agora com a câmera.
        </p>
      </header>

      <label
        className={arrastando ? 'adicionar-area arrastando' : 'adicionar-area'}
        onDragOver={(evento) => {
          evento.preventDefault()
          setArrastando(true)
        }}
        onDragLeave={() => setArrastando(false)}
        onDrop={aoSoltar}
      >
        <input
          type="file"
          className="adicionar-input"
          accept={TIPOS_ACEITOS.join(',')}
          disabled={lendo}
          onChange={(evento) => escolher(evento.target.files?.[0])}
        />
        {previa ? (
          <img src={previa} alt="Pré-visualização da foto escolhida" className="adicionar-previa" />
        ) : (
          <>
            <strong>Arraste a foto aqui ou clique para escolher</strong>
            <span>JPG, PNG ou WebP, até 10 MB</span>
          </>
        )}
      </label>

      <div className="adicionar-camera">
        <span>ou</span>
        <button type="button" className="botao" onClick={abrirCamera} disabled={lendo}>
          Tirar foto com a câmera
        </button>
        <input
          ref={entradaDaCamera}
          type="file"
          className="adicionar-input"
          accept="image/*"
          capture="environment"
          tabIndex={-1}
          aria-hidden="true"
          onChange={(evento) => escolher(evento.target.files?.[0])}
        />
      </div>

      {cameraAberta && <CameraFoto aoTirar={escolher} aoFechar={() => setCameraAberta(false)} />}

      {arquivo && (
        <p className="adicionar-arquivo">
          {arquivo.name} · {formatarTamanho(arquivo.size)}
        </p>
      )}
      {erro && (
        <p className="adicionar-erro" role="alert">
          {erro}
        </p>
      )}
      {modoDemonstracao && (
        <p className="adicionar-aviso">Modo demonstração: o reconhecimento ainda é simulado.</p>
      )}

      <div className="adicionar-acoes">
        <Link to="/estante" className="botao">
          Cancelar
        </Link>
        <button
          type="button"
          className="botao botao-primario"
          onClick={reconhecer}
          disabled={!arquivo || lendo}
        >
          {lendo ? 'Lendo a capa…' : 'Reconhecer livro'}
        </button>
      </div>
    </div>
  )
}
