import { useEffect, useRef, useState } from 'react'
import './CameraFoto.css'

interface Propriedades {
  aoTirar: (foto: File) => void
  aoFechar: () => void
}

type Estado = { tipo: 'abrindo' } | { tipo: 'pronta' } | { tipo: 'erro'; mensagem: string }

function mensagemDaFalha(falha: unknown): string {
  const nome = falha instanceof DOMException ? falha.name : ''
  if (nome === 'NotAllowedError') {
    return 'A câmera foi bloqueada. Libere o acesso nas permissões do navegador ou envie um arquivo.'
  }
  if (nome === 'NotFoundError' || nome === 'OverconstrainedError') {
    return 'Não encontrei nenhuma câmera neste aparelho. Envie um arquivo.'
  }
  if (nome === 'NotReadableError') return 'A câmera está sendo usada por outro programa. Feche-o e tente de novo.'
  return 'Não foi possível abrir a câmera. Envie um arquivo.'
}

// Câmera ao vivo num <dialog>: usa a câmera traseira quando existe (celular), senão a webcam.
export function CameraFoto({ aoTirar, aoFechar }: Propriedades) {
  const caixa = useRef<HTMLDialogElement>(null)
  const video = useRef<HTMLVideoElement>(null)
  const [estado, setEstado] = useState<Estado>({ tipo: 'abrindo' })

  useEffect(() => {
    // No modo de desenvolvimento o React roda o efeito duas vezes; abrir de novo um <dialog> aberto dá erro
    if (!caixa.current?.open) caixa.current?.showModal()
  }, [])

  useEffect(() => {
    let fluxo: MediaStream | null = null
    let cancelado = false
    navigator.mediaDevices
      .getUserMedia({
        video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } },
        audio: false,
      })
      .then((recebido) => {
        if (cancelado) {
          recebido.getTracks().forEach((faixa) => faixa.stop())
          return
        }
        fluxo = recebido
        if (video.current) video.current.srcObject = recebido
        setEstado({ tipo: 'pronta' })
      })
      .catch((falha) => {
        if (!cancelado) setEstado({ tipo: 'erro', mensagem: mensagemDaFalha(falha) })
      })
    // Desliga a câmera ao fechar o painel (senão a luz da webcam continua acesa)
    return () => {
      cancelado = true
      fluxo?.getTracks().forEach((faixa) => faixa.stop())
    }
  }, [])

  // Copia o quadro atual do vídeo para um canvas e transforma em JPEG, como se fosse um arquivo escolhido
  function tirar() {
    const atual = video.current
    if (!atual || atual.videoWidth === 0) return
    const quadro = document.createElement('canvas')
    quadro.width = atual.videoWidth
    quadro.height = atual.videoHeight
    quadro.getContext('2d')?.drawImage(atual, 0, 0)
    quadro.toBlob(
      (foto) => {
        if (!foto) {
          setEstado({ tipo: 'erro', mensagem: 'Não consegui capturar a foto. Tente de novo.' })
          return
        }
        aoTirar(new File([foto], 'foto-da-camera.jpg', { type: 'image/jpeg' }))
        caixa.current?.close()
      },
      'image/jpeg',
      0.92,
    )
  }

  return (
    <dialog ref={caixa} className="camera" onClose={aoFechar} aria-labelledby="titulo-camera">
      <h2 id="titulo-camera">Tirar foto do livro</h2>
      <p className="camera-dica">Enquadre a capa ou a lombada, com boa luz e sem reflexo.</p>

      <video ref={video} className="camera-video" autoPlay playsInline muted hidden={estado.tipo === 'erro'} />
      {estado.tipo === 'abrindo' && <p role="status">Abrindo a câmera…</p>}
      {estado.tipo === 'erro' && (
        <p className="camera-erro" role="alert">
          {estado.mensagem}
        </p>
      )}

      <div className="camera-acoes">
        <button type="button" className="botao" onClick={() => caixa.current?.close()}>
          Cancelar
        </button>
        <button type="button" className="botao botao-primario" onClick={tirar} disabled={estado.tipo !== 'pronta'}>
          Tirar foto
        </button>
      </div>
    </dialog>
  )
}
