package br.com.virabrequim.notification_service.ai;

import br.com.virabrequim.notification_service.cliente.Cliente;
import br.com.virabrequim.notification_service.cliente.ClienteService;
import org.junit.jupiter.api.Test;

import java.lang.reflect.Field;
import java.net.SocketTimeoutException;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.function.Supplier;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

class AgenteDeFotosTest {

    private static final Long CHAT = 123L;
    private static final byte[] FOTO = {9, 9};

    private final ClienteOcr ocr = mock(ClienteOcr.class);
    private final ClienteBanco banco = mock(ClienteBanco.class);
    private final ClienteService clienteService = mock(ClienteService.class);
    private Instant agora = Instant.parse("2026-11-23T12:00:00Z");

    // Relógio que só anda quando o teste muda "agora"; parado, todas as fotos caem dentro do mesmo minuto.
    private final Clock relogio = new Clock() {
        @Override
        public ZoneId getZone() {
            return ZoneOffset.UTC;
        }

        @Override
        public Clock withZone(ZoneId zona) {
            return this;
        }

        @Override
        public Instant instant() {
            return agora;
        }
    };
    private final AtomicInteger downloads = new AtomicInteger();
    private final Supplier<byte[]> baixarFoto = () -> {
        downloads.incrementAndGet();
        return FOTO;
    };

    private AgenteDeFotos agente(int fotosPorMinuto) {
        return new AgenteDeFotos(Optional.of(ocr), Optional.of(banco), clienteService, relogio, fotosPorMinuto);
    }

    private void vincular(String usuarioId, boolean ativo) {
        Cliente cliente = new Cliente(usuarioId, CHAT, "Ana", "ana");
        cliente.setAtivo(ativo);
        when(clienteService.buscarPorChatId(CHAT)).thenReturn(Optional.of(cliente));
    }

    private static ClienteOcr.Leitura leituraEstruturada() {
        return new ClienteOcr.Leitura(true, "Memórias do Subsolo", List.of("Fiódor Dostoiévski"), null, "Editora 34",
                "MEMORIAS DO SUBSOLO");
    }

    // Lê a foto do livro de exemplo e devolve o código da confirmação.
    private String lerLivro(AgenteDeFotos agente) {
        AgenteDeFotos.Resposta resposta = agente.processar(CHAT, baixarFoto);
        assertNotNull(resposta.confirmacao(), resposta.texto());
        return resposta.confirmacao();
    }

    private void bancoSalvaOLivroDeExemplo() {
        when(banco.salvar(eq(7L), anyString(), any(), any(), any())).thenReturn(42L);
        when(banco.enriquecer(eq(7L), eq(42L), any())).thenReturn(List.of());
    }

    @SuppressWarnings("unchecked")
    private static Map<String, ?> pendentes(AgenteDeFotos agente) throws ReflectiveOperationException {
        Field campo = AgenteDeFotos.class.getDeclaredField("pendentes");
        campo.setAccessible(true);
        return (Map<String, ?>) campo.get(agente);
    }

    @Test
    void semOcrOuSemBanco_estaDesativado() {
        AgenteDeFotos semOcr = new AgenteDeFotos(Optional.empty(), Optional.of(banco), clienteService, relogio, 3);
        AgenteDeFotos semBanco = new AgenteDeFotos(Optional.of(ocr), Optional.empty(), clienteService, relogio, 3);

        assertEquals(AgenteDeFotos.DESATIVADO, semOcr.processar(CHAT, baixarFoto).texto());
        assertEquals(AgenteDeFotos.DESATIVADO, semBanco.processar(CHAT, baixarFoto).texto());
        verifyNoInteractions(clienteService);
    }

    @Test
    void chatSemVinculo_pedeParaConectar_eNaoBaixaNada() {
        when(clienteService.buscarPorChatId(CHAT)).thenReturn(Optional.empty());

        assertEquals(AgenteDeFotos.SEM_VINCULO, agente(3).processar(CHAT, baixarFoto).texto());

        assertEquals(0, downloads.get());
        verifyNoInteractions(ocr, banco);
    }

    @Test
    void vinculoDesativado_contaComoSemVinculo() {
        vincular("7", false);

        assertEquals(AgenteDeFotos.SEM_VINCULO, agente(3).processar(CHAT, baixarFoto).texto());
    }

    @Test
    void usuarioDeExemploQueNaoEhIdDoBanco_naoGuarda() {
        vincular("teste-1", true);

        assertEquals(AgenteDeFotos.CONTA_SEM_ESTANTE, agente(3).processar(CHAT, baixarFoto).texto());

        assertEquals(0, downloads.get());
        verifyNoInteractions(ocr, banco);
    }

    @Test
    void limiteEstourado_naoBaixaAFotoNemChamaOOcr() {
        vincular("7", true);
        when(ocr.ler(any())).thenReturn(new ClienteOcr.Leitura(false, null, List.of(), null, null, "x"));
        AgenteDeFotos agente = agente(2);

        agente.processar(CHAT, baixarFoto);
        agente.processar(CHAT, baixarFoto);
        String terceira = agente.processar(CHAT, baixarFoto).texto();

        assertEquals(AgenteDeFotos.LIMITE_ATINGIDO, terceira);
        assertEquals(2, downloads.get());
    }

    @Test
    void fotoQueNaoBaixa_respondeFalhaNaLeitura() {
        vincular("7", true);
        Supplier<byte[]> falha = () -> {
            throw new IllegalStateException("sem rede");
        };

        assertEquals(AgenteDeFotos.FALHA_NA_LEITURA, agente(3).processar(CHAT, falha).texto());
        verifyNoInteractions(ocr, banco);
    }

    @Test
    void ocrForaDoAr_respondeFalhaNaLeitura_eNaoSalva() {
        vincular("7", true);
        when(ocr.ler(any())).thenThrow(new IllegalStateException(new SocketTimeoutException("lento")));

        assertEquals(AgenteDeFotos.FALHA_NA_LEITURA, agente(3).processar(CHAT, baixarFoto).texto());

        verifyNoInteractions(banco);
    }

    @Test
    void ocrSoComTextoBruto_naoSalvaNada() {
        vincular("7", true);
        when(ocr.ler(any())).thenReturn(new ClienteOcr.Leitura(false, null, List.of(), null, null, "FIO} DOR"));

        assertEquals(AgenteDeFotos.NAO_ESTRUTUROU, agente(3).processar(CHAT, baixarFoto).texto());

        verifyNoInteractions(banco);
    }

    @Test
    void fotoEstruturada_perguntaAntesDeGuardar_eNaoChamaOBanco() {
        vincular("7", true);
        when(ocr.ler(FOTO)).thenReturn(leituraEstruturada());

        AgenteDeFotos.Resposta resposta = agente(3).processar(CHAT, baixarFoto);

        assertEquals("Encontrei este livro na foto:\n\nTítulo: Memórias do Subsolo\nAutor(es): Fiódor Dostoiévski"
                + "\nEditora: Editora 34\n\nPosso guardar na sua estante? Se algo estiver errado, cancele e mande "
                + "outra foto ou cadastre pelo site.", resposta.texto());
        assertEquals(32, resposta.confirmacao().length());
        verifyNoInteractions(banco);
    }

    @Test
    void fotoComVolume_mostraOVolumeNaPergunta() {
        vincular("7", true);
        when(ocr.ler(FOTO)).thenReturn(new ClienteOcr.Leitura(true, "Duna", List.of(), "2", " ", "x"));

        String texto = agente(3).processar(CHAT, baixarFoto).texto();

        assertTrue(texto.contains("Título: Duna\nVolume: 2\n\nPosso guardar"), texto);
    }

    @Test
    void confirmar_guardaNaEstanteDoUsuario_eCitaOQueAIaCompletou() {
        vincular("7", true);
        when(ocr.ler(FOTO)).thenReturn(leituraEstruturada());
        when(banco.salvar(eq(7L), eq("Memórias do Subsolo"), eq(List.of("Fiódor Dostoiévski")), any(),
                eq("Editora 34"))).thenReturn(42L);
        when(banco.enriquecer(7L, 42L, "MEMORIAS DO SUBSOLO")).thenReturn(List.of("sinopse", "isbn", "paginas"));
        AgenteDeFotos agente = agente(3);

        String resposta = agente.confirmar(CHAT, lerLivro(agente));

        assertEquals("Guardei na sua estante: Memórias do Subsolo, de Fiódor Dostoiévski (Editora 34). "
                + "A IA completou: sinopse, ISBN, páginas (confira no site).", resposta);
    }

    @Test
    void confirmar_semCamposNovos_pedeParaCorrigirNoSite() {
        vincular("7", true);
        when(ocr.ler(FOTO)).thenReturn(new ClienteOcr.Leitura(true, "Dom Casmurro", List.of(), null, null, "x"));
        when(banco.salvar(eq(7L), eq("Dom Casmurro"), eq(List.of()), any(), any())).thenReturn(5L);
        when(banco.enriquecer(eq(7L), eq(5L), anyString())).thenReturn(List.of());
        AgenteDeFotos agente = agente(3);

        String resposta = agente.confirmar(CHAT, lerLivro(agente));

        assertEquals("Guardei na sua estante: Dom Casmurro. Se algo estiver errado, corrija no site.", resposta);
    }

    @Test
    void confirmar_quandoAIaFalha_oLivroContinuaSalvo() {
        vincular("7", true);
        when(ocr.ler(FOTO)).thenReturn(leituraEstruturada());
        when(banco.salvar(eq(7L), anyString(), any(), any(), any())).thenReturn(42L);
        when(banco.enriquecer(eq(7L), eq(42L), any())).thenThrow(new IllegalStateException("503"));
        AgenteDeFotos agente = agente(3);

        String resposta = agente.confirmar(CHAT, lerLivro(agente));

        assertTrue(resposta.startsWith("Guardei na sua estante: Memórias do Subsolo"));
        assertTrue(resposta.endsWith("Se algo estiver errado, corrija no site."));
    }

    @Test
    void confirmar_quandoOBancoNaoGuarda_avisaComOTituloLido_eNaoPedeAIa() {
        vincular("7", true);
        when(ocr.ler(FOTO)).thenReturn(leituraEstruturada());
        when(banco.salvar(eq(7L), anyString(), any(), any(), any())).thenThrow(new IllegalStateException("fora"));
        AgenteDeFotos agente = agente(3);

        String resposta = agente.confirmar(CHAT, lerLivro(agente));

        assertTrue(resposta.contains("\"Memórias do Subsolo\""));
        assertTrue(resposta.contains("não consegui guardá-lo"));
        verify(banco, never()).enriquecer(any(), any(), any());
    }

    @Test
    void confirmarDuasVezes_salvaUmaVezSo() {
        vincular("7", true);
        when(ocr.ler(FOTO)).thenReturn(leituraEstruturada());
        bancoSalvaOLivroDeExemplo();
        AgenteDeFotos agente = agente(3);
        String codigo = lerLivro(agente);

        agente.confirmar(CHAT, codigo);
        String segunda = agente.confirmar(CHAT, codigo);

        assertEquals(AgenteDeFotos.EXPIRADA, segunda);
        verify(banco, times(1)).salvar(any(), any(), any(), any(), any());
    }

    @Test
    void confirmarDepoisDoPrazo_expirou_eNaoSalva() {
        vincular("7", true);
        when(ocr.ler(FOTO)).thenReturn(leituraEstruturada());
        AgenteDeFotos agente = agente(3);
        String codigo = lerLivro(agente);

        agora = agora.plus(AgenteDeFotos.PRAZO_DA_CONFIRMACAO).plusSeconds(1);

        assertEquals(AgenteDeFotos.EXPIRADA, agente.confirmar(CHAT, codigo));
        verifyNoInteractions(banco);
    }

    @Test
    void confirmarNoFimDoPrazo_aindaSalva() {
        vincular("7", true);
        when(ocr.ler(FOTO)).thenReturn(leituraEstruturada());
        bancoSalvaOLivroDeExemplo();
        AgenteDeFotos agente = agente(3);
        String codigo = lerLivro(agente);

        agora = agora.plus(AgenteDeFotos.PRAZO_DA_CONFIRMACAO);

        assertTrue(agente.confirmar(CHAT, codigo).startsWith("Guardei na sua estante"));
    }

    @Test
    void confirmarVindoDeOutroChat_expirou_eNaoSalva() {
        vincular("7", true);
        when(ocr.ler(FOTO)).thenReturn(leituraEstruturada());
        bancoSalvaOLivroDeExemplo();
        AgenteDeFotos agente = agente(3);
        String codigo = lerLivro(agente);

        assertEquals(AgenteDeFotos.EXPIRADA, agente.confirmar(999L, codigo));
        verifyNoInteractions(banco);

        // A tentativa de outro chat não apaga a confirmação de quem mandou a foto
        assertTrue(agente.confirmar(CHAT, codigo).startsWith("Guardei na sua estante"));
    }

    @Test
    void codigoDesconhecidoOuNulo_expirou() {
        AgenteDeFotos agente = agente(3);

        assertEquals(AgenteDeFotos.EXPIRADA, agente.confirmar(CHAT, "nao-existe"));
        assertEquals(AgenteDeFotos.EXPIRADA, agente.confirmar(CHAT, null));
        assertEquals(AgenteDeFotos.EXPIRADA, agente.cancelar(CHAT, "nao-existe"));
        assertEquals(AgenteDeFotos.EXPIRADA, agente.cancelar(CHAT, null));
        verifyNoInteractions(banco);
    }

    @Test
    void cancelar_naoSalva_eOConfirmarDepoisExpirou() {
        vincular("7", true);
        when(ocr.ler(FOTO)).thenReturn(leituraEstruturada());
        AgenteDeFotos agente = agente(3);
        String codigo = lerLivro(agente);

        assertEquals(AgenteDeFotos.CANCELADO, agente.cancelar(CHAT, codigo));
        assertEquals(AgenteDeFotos.EXPIRADA, agente.confirmar(CHAT, codigo));
        verifyNoInteractions(banco);
    }

    @Test
    void fotoNova_descartaAsConfirmacoesVencidas() throws ReflectiveOperationException {
        vincular("7", true);
        when(ocr.ler(FOTO)).thenReturn(leituraEstruturada());
        AgenteDeFotos agente = agente(3);
        String antiga = lerLivro(agente);

        agora = agora.plus(AgenteDeFotos.PRAZO_DA_CONFIRMACAO).plusSeconds(1);
        String nova = lerLivro(agente);

        assertNull(pendentes(agente).get(antiga));
        assertEquals(1, pendentes(agente).size());
        assertNotNull(pendentes(agente).get(nova));
    }
}
