package br.com.virabrequim.database_service.agente;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

class OpenRouterClienteTest {

    private static final Map<String, Object> SCHEMA = Map.of("type", "OBJECT",
            "properties", Map.of("isbn", Map.of("type", "STRING", "nullable", true)));

    private final ServidorFalso openRouter = new ServidorFalso();
    private final JsonMapper jsonMapper = new JsonMapper();
    private final List<Map<String, Object>> argumentosRecebidos = new ArrayList<>();
    private final Ferramenta soma = new Ferramenta("soma", "soma", Map.of("type", "OBJECT"), argumentos -> {
        argumentosRecebidos.add(argumentos);
        return Map.of("total", 3);
    });

    @AfterEach
    void fechar() {
        openRouter.close();
    }

    private OpenRouterCliente cliente(String chave) {
        return new OpenRouterCliente(new PropriedadesOpenRouter(chave, "modelo/teste", openRouter.url(),
                Duration.ofSeconds(5)), jsonMapper, Duration.ofMillis(1));
    }

    private String gerar() {
        return cliente("chave").gerarJson("oi", SCHEMA, List.of(soma));
    }

    // Os argumentos chegam como texto JSON dentro do JSON, por isso o escape
    private String chamada(String nome, String argumentos) {
        return """
                {"choices": [{"message": {"role": "assistant", "content": null, "tool_calls": [
                  {"id": "c1", "type": "function", "function": {"name": "%s", "arguments": %s}}]}}]}
                """.formatted(nome, jsonMapper.writeValueAsString(argumentos));
    }

    private JsonNode corpo(int indice) {
        return jsonMapper.readTree(openRouter.corpos.get(indice));
    }

    @Test
    @DisplayName("Executa a ferramenta pedida, devolve o resultado na conversa e retorna os argumentos da conclusão")
    void cicloCompleto() {
        openRouter.responde(200, chamada("soma", "{\"a\": 1}")).responde(200, chamada("concluir", "{\"isbn\": \"x\"}"));

        assertThat(jsonMapper.readTree(gerar()).path("isbn").asString()).isEqualTo("x");

        assertThat(argumentosRecebidos).containsExactly(Map.of("a", 1));
        JsonNode conversa = corpo(1).path("messages");
        assertThat(conversa.size()).isEqualTo(3);
        assertThat(conversa.path(1).path("tool_calls").path(0).path("id").asString()).isEqualTo("c1");
        JsonNode resultado = conversa.path(2);
        assertThat(resultado.path("role").asString()).isEqualTo("tool");
        assertThat(resultado.path("tool_call_id").asString()).isEqualTo("c1");
        assertThat(jsonMapper.readTree(resultado.path("content").asString()).path("total").asInt()).isEqualTo(3);
        assertThat(openRouter.caminhos).allMatch(caminho -> caminho.startsWith("/chat/completions"));
        assertThat(openRouter.autorizacoes).containsOnly("Bearer chave");
        assertThat(corpo(0).path("model").asString()).isEqualTo("modelo/teste");
        assertThat(corpo(0).path("tool_choice").asString()).isEqualTo("required");
        assertThat(corpo(0).has("temperature")).isFalse();
    }

    @Test
    @DisplayName("Os schemas do formato Gemini viram JSON Schema (minúsculas, nullable vira tipo com null)")
    void conversaoDoSchema() {
        openRouter.responde(200, chamada("concluir", "{}"));

        gerar();

        JsonNode funcoes = corpo(0).path("tools");
        JsonNode concluir = funcoes.path(1).path("function");
        assertThat(concluir.path("name").asString()).isEqualTo("concluir");
        assertThat(concluir.path("parameters").path("type").asString()).isEqualTo("object");
        JsonNode isbn = concluir.path("parameters").path("properties").path("isbn");
        assertThat(isbn.path("type").toString()).isEqualTo("[\"string\",\"null\"]");
        assertThat(isbn.has("nullable")).isFalse();
    }

    @Test
    @DisplayName("Na última rodada só a conclusão é permitida, e depois dela o agente desiste")
    void limiteDeRodadas() {
        for (int i = 0; i < OpenRouterCliente.MAX_RODADAS; i++) {
            openRouter.responde(200, chamada("soma", "{}"));
        }

        assertThatThrownBy(this::gerar).isInstanceOf(AgenteIndisponivelException.class);

        assertThat(openRouter.corpos).hasSize(OpenRouterCliente.MAX_RODADAS);
        assertThat(corpo(OpenRouterCliente.MAX_RODADAS - 1).path("tool_choice").path("function").path("name")
                .asString()).isEqualTo("concluir");
    }

    @Test
    @DisplayName("Argumentos vazios viram objeto vazio")
    void argumentosVazios() {
        openRouter.responde(200, chamada("soma", "")).responde(200, chamada("concluir", "{}"));

        gerar();

        assertThat(argumentosRecebidos).containsExactly(Map.of());
    }

    @Test
    @DisplayName("Ferramenta que não existe: o modelo recebe um erro e a conversa continua")
    void ferramentaDesconhecida() {
        openRouter.responde(200, chamada("inventada", "{}")).responde(200, chamada("concluir", "{}"));

        gerar();

        assertThat(openRouter.corpos.get(1)).contains("Ferramenta desconhecida");
    }

    @Test
    @DisplayName("Limite (429) e erro do servidor (5xx): tenta mais uma vez")
    void novaTentativa() {
        openRouter.responde(429, "{}").responde(200, chamada("concluir", "{}"));
        assertThat(gerar()).isEqualTo("{}");

        openRouter.responde(503, "{}").responde(503, "{}");
        assertThatThrownBy(this::gerar).isInstanceOf(AgenteIndisponivelException.class).hasMessageContaining("503");
        assertThat(openRouter.corpos).hasSize(4);
    }

    @Test
    @DisplayName("Erro do pedido (400 ou 402) não é repetido e traz o motivo")
    void erroDoPedido() {
        openRouter.responde(400, "{\"error\": {\"message\": \"modelo inexistente\"}}");
        assertThatThrownBy(this::gerar).isInstanceOf(AgenteIndisponivelException.class)
                .hasMessageContaining("modelo inexistente");

        openRouter.responde(402, "{}");
        assertThatThrownBy(this::gerar).isInstanceOf(AgenteIndisponivelException.class)
                .hasMessageContaining("Créditos");
        assertThat(openRouter.corpos).hasSize(2);
    }

    @Test
    @DisplayName("Erro dentro de um 200, resposta sem mensagem e falta de chave viram AgenteIndisponivelException")
    void semConteudo() {
        openRouter.responde(200, "{\"error\": {\"message\": \"provedor caiu\"}}");
        assertThatThrownBy(this::gerar).isInstanceOf(AgenteIndisponivelException.class)
                .hasMessageContaining("provedor caiu");

        openRouter.responde(200, "{\"choices\": []}");
        assertThatThrownBy(this::gerar).isInstanceOf(AgenteIndisponivelException.class);

        assertThatThrownBy(() -> cliente("").gerarJson("oi", SCHEMA, List.of()))
                .isInstanceOf(AgenteIndisponivelException.class).hasMessageContaining("OPENROUTER_API_KEY");
        assertThat(openRouter.corpos).hasSize(2);
    }
}
