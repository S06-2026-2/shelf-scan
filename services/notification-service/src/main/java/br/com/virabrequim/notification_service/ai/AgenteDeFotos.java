package br.com.virabrequim.notification_service.ai;

import br.com.virabrequim.notification_service.cliente.Cliente;
import br.com.virabrequim.notification_service.cliente.ClienteService;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.function.Supplier;

/**
 * Trata a foto de um livro que o usuário manda ao bot: lê no OCR, pergunta se pode guardar e, com o "sim",
 * guarda na estante e pede o enriquecimento. Devolve sempre o texto da resposta; quem chama só precisa enviá-lo.
 */
@Component
public class AgenteDeFotos {

    /** O que o bot responde. Com confirmacao, a mensagem leva os botões "Salvar" e "Cancelar" desse código. */
    public record Resposta(String texto, String confirmacao) {

        static Resposta texto(String texto) {
            return new Resposta(texto, null);
        }
    }

    /** Livro lido numa foto, esperando a pessoa tocar em "Salvar" ou "Cancelar". */
    private record Pendente(Long chatId, Long usuarioId, ClienteOcr.Leitura leitura, Instant criadaEm) {
    }

    static final Duration PRAZO_DA_CONFIRMACAO = Duration.ofMinutes(10);

    static final String DESATIVADO =
            "Ainda não consigo ler fotos por aqui. Tente de novo mais tarde.";

    static final String SEM_VINCULO =
            "Para eu ler suas fotos, conecte sua conta pelo botão \"Conectar Telegram\" no site do Shelf Scan.";

    static final String CONTA_SEM_ESTANTE =
            "Sua conta ainda não está ligada a uma estante, então não consigo guardar o livro.";

    static final String LIMITE_ATINGIDO =
            "Calma! Você mandou fotos demais em pouco tempo. Tente de novo em um minuto.";

    static final String FALHA_NA_LEITURA =
            "Não consegui ler essa foto agora. Tente de novo daqui a pouco.";

    static final String NAO_ESTRUTUROU =
            "Li o texto da foto, mas não consegui separar título e autor. Tente uma foto mais de perto e bem "
                    + "iluminada, ou cadastre o livro pelo site.";

    static final String EXPIRADA = "Essa confirmação expirou. Mande a foto de novo.";

    static final String CANCELADO = "Tudo bem, não guardei nada. Se quiser, mande outra foto.";

    private static final Map<String, String> ROTULOS_DOS_CAMPOS = Map.of(
            "sinopse", "sinopse", "isbn", "ISBN", "paginas", "páginas",
            "editora", "editora", "autores", "autores", "tags", "gêneros");

    private static final Logger log = LoggerFactory.getLogger(AgenteDeFotos.class);

    private final Optional<ClienteOcr> ocr;
    private final Optional<ClienteBanco> banco;
    private final ClienteService clienteService;
    private final Clock relogio;
    private final LimiteDeMensagens limite;
    // Confirmações abertas, pelo código que vai nos botões. Ficam só em memória: reiniciar o serviço as esquece.
    private final Map<String, Pendente> pendentes = new ConcurrentHashMap<>();

    public AgenteDeFotos(
            Optional<ClienteOcr> ocr,
            Optional<ClienteBanco> banco,
            ClienteService clienteService,
            Clock relogio,
            @Value("${ocr.fotos-por-minuto:3}") int fotosPorMinuto) {
        this.ocr = ocr;
        this.banco = banco;
        this.clienteService = clienteService;
        this.relogio = relogio;
        this.limite = new LimiteDeMensagens(fotosPorMinuto, relogio);
    }

    /**
     * Lê a foto e pergunta se pode guardar o livro. Ainda não salva nada.
     *
     * @param baixarFoto baixa a foto do Telegram; só é chamada depois de as regras baratas passarem
     */
    public Resposta processar(Long chatId, Supplier<byte[]> baixarFoto) {
        if (ocr.isEmpty() || banco.isEmpty()) {
            return Resposta.texto(DESATIVADO);
        }

        Optional<Cliente> cliente = clienteService.buscarPorChatId(chatId).filter(Cliente::isAtivo);
        if (cliente.isEmpty()) {
            return Resposta.texto(SEM_VINCULO);
        }
        Long usuarioId = idDoBanco(cliente.get());
        if (usuarioId == null) {
            return Resposta.texto(CONTA_SEM_ESTANTE);
        }
        if (!limite.permitir(chatId)) {
            return Resposta.texto(LIMITE_ATINGIDO);
        }

        ClienteOcr.Leitura leitura;
        try {
            leitura = ocr.get().ler(baixarFoto.get());
        } catch (RuntimeException falha) {
            log.warn("Não foi possível ler a foto do chat {}: {}", chatId, falha.getMessage());
            return Resposta.texto(FALHA_NA_LEITURA);
        }
        if (!leitura.estruturado()) {
            return Resposta.texto(NAO_ESTRUTUROU);
        }

        descartarVencidas();
        String codigo = UUID.randomUUID().toString().replace("-", "");
        pendentes.put(codigo, new Pendente(chatId, usuarioId, leitura, relogio.instant()));
        return new Resposta(textoDaConfirmacao(leitura), codigo);
    }

    /** A pessoa tocou em "Salvar na estante": guarda o livro e pede o enriquecimento. */
    public String confirmar(Long chatId, String codigo) {
        Pendente pendente = retirar(chatId, codigo);
        if (pendente == null) {
            return EXPIRADA;
        }
        ClienteOcr.Leitura leitura = pendente.leitura();

        Long livroId;
        try {
            livroId = banco.get().salvar(pendente.usuarioId(), leitura.titulo(), leitura.autores(), leitura.volume(),
                    leitura.editora());
        } catch (RuntimeException falha) {
            log.warn("Não foi possível guardar o livro do chat {}: {}", chatId, falha.getMessage());
            return "Li o livro \"" + leitura.titulo() + "\", mas não consegui guardá-lo na sua estante agora. "
                    + "Tente de novo daqui a pouco.";
        }

        List<String> campos = completarComIa(pendente.usuarioId(), livroId, leitura.textoBruto());
        return resposta(leitura, campos);
    }

    /** A pessoa tocou em "Cancelar": esquece o livro lido. */
    public String cancelar(Long chatId, String codigo) {
        return retirar(chatId, codigo) == null ? EXPIRADA : CANCELADO;
    }

    // Tira a confirmação da fila. O remove(codigo, pendente) é atômico: num toque duplo, só o primeiro leva.
    // Só vale no mesmo chat que mandou a foto e dentro do prazo.
    private Pendente retirar(Long chatId, String codigo) {
        Pendente pendente = codigo == null ? null : pendentes.get(codigo);
        if (pendente == null || !pendente.chatId().equals(chatId) || !pendentes.remove(codigo, pendente)) {
            return null;
        }
        return vencida(pendente) ? null : pendente;
    }

    private boolean vencida(Pendente pendente) {
        return pendente.criadaEm().plus(PRAZO_DA_CONFIRMACAO).isBefore(relogio.instant());
    }

    // Quem nunca toca nos botões não deixa a fila crescer para sempre
    private void descartarVencidas() {
        pendentes.values().removeIf(this::vencida);
    }

    // O livro já está salvo: se a IA falhar, o usuário só fica sem os dados extras.
    private List<String> completarComIa(Long usuarioId, Long livroId, String textoBruto) {
        try {
            return banco.get().enriquecer(usuarioId, livroId, textoBruto);
        } catch (RuntimeException falha) {
            log.warn("O enriquecimento do livro {} falhou: {}", livroId, falha.getMessage());
            return List.of();
        }
    }

    // O usuário do bot é o mesmo id do banco (texto numérico); ids de exemplo, como "teste-1", não servem.
    private static Long idDoBanco(Cliente cliente) {
        try {
            return Long.valueOf(cliente.getUsuarioId());
        } catch (NumberFormatException e) {
            return null;
        }
    }

    private static String textoDaConfirmacao(ClienteOcr.Leitura leitura) {
        StringBuilder texto = new StringBuilder("Encontrei este livro na foto:\n\nTítulo: ").append(leitura.titulo());
        if (!leitura.autores().isEmpty()) {
            texto.append("\nAutor(es): ").append(String.join(", ", leitura.autores()));
        }
        if (preenchido(leitura.volume())) {
            texto.append("\nVolume: ").append(leitura.volume());
        }
        if (preenchido(leitura.editora())) {
            texto.append("\nEditora: ").append(leitura.editora());
        }
        return texto.append("\n\nPosso guardar na sua estante? Se algo estiver errado, cancele e mande outra foto ")
                .append("ou cadastre pelo site.")
                .toString();
    }

    private static boolean preenchido(String texto) {
        return texto != null && !texto.isBlank();
    }

    private static String resposta(ClienteOcr.Leitura leitura, List<String> campos) {
        StringBuilder texto = new StringBuilder("Guardei na sua estante: ").append(leitura.titulo());
        if (!leitura.autores().isEmpty()) {
            texto.append(", de ").append(String.join(", ", leitura.autores()));
        }
        if (leitura.editora() != null && !leitura.editora().isBlank()) {
            texto.append(" (").append(leitura.editora()).append(")");
        }
        texto.append(".");
        if (campos.isEmpty()) {
            texto.append(" Se algo estiver errado, corrija no site.");
        } else {
            texto.append(" A IA completou: ")
                    .append(String.join(", ", campos.stream().map(c -> ROTULOS_DOS_CAMPOS.getOrDefault(c, c)).toList()))
                    .append(" (confira no site).");
        }
        return texto.toString();
    }
}
