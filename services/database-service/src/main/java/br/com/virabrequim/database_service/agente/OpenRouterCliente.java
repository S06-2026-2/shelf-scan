package br.com.virabrequim.database_service.agente;

import org.springframework.http.MediaType;
import org.springframework.http.client.JdkClientHttpRequestFactory;
import org.springframework.web.client.ResourceAccessException;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientException;
import org.springframework.web.client.RestClientResponseException;
import tools.jackson.core.JacksonException;
import tools.jackson.core.type.TypeReference;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

import java.net.http.HttpClient;
import java.time.Duration;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;

// Chama a OpenRouter (/chat/completions, formato da OpenAI) com function calling. Mesmo laço do GeminiCliente: o modelo
// pede ferramentas, o código executa e devolve os resultados; a conclusão é a função "concluir", cujos parâmetros são o
// schema da resposta. Os schemas do agente estão no formato do Gemini (OBJECT, nullable) e são convertidos para
// JSON Schema aqui.
public class OpenRouterCliente implements ClienteLlm {

    static final String CONCLUIR = GeminiCliente.CONCLUIR;
    static final int MAX_RODADAS = GeminiCliente.MAX_RODADAS;
    private static final Duration PRAZO_DAS_CONSULTAS = Duration.ofSeconds(25);

    private final PropriedadesOpenRouter propriedades;
    private final JsonMapper jsonMapper;
    private final RestClient restClient;
    private final Duration esperaEntreTentativas;

    public OpenRouterCliente(PropriedadesOpenRouter propriedades, JsonMapper jsonMapper) {
        this(propriedades, jsonMapper, Duration.ofSeconds(1));
    }

    // Só para testes: espera curta entre as tentativas
    OpenRouterCliente(PropriedadesOpenRouter propriedades, JsonMapper jsonMapper, Duration esperaEntreTentativas) {
        this.propriedades = propriedades;
        this.jsonMapper = jsonMapper;
        this.esperaEntreTentativas = esperaEntreTentativas;

        HttpClient httpClient = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(5)).build();
        JdkClientHttpRequestFactory fabrica = new JdkClientHttpRequestFactory(httpClient);
        fabrica.setReadTimeout(propriedades.tempoLimite());

        this.restClient = RestClient.builder()
                .baseUrl(propriedades.url())
                .requestFactory(fabrica)
                .build();
    }

    @Override
    public String gerarJson(String prompt, Map<String, Object> schema, List<Ferramenta> ferramentas) {
        if (!propriedades.ligado()) {
            throw new AgenteIndisponivelException(
                    "Agente de enriquecimento desligado: configure a variável OPENROUTER_API_KEY.");
        }

        List<Object> conversa = new ArrayList<>();
        conversa.add(Map.of("role", "user", "content", prompt));
        long limite = System.nanoTime() + PRAZO_DAS_CONSULTAS.toNanos();

        for (int rodada = 1; rodada <= MAX_RODADAS; rodada++) {
            boolean soConcluir = rodada == MAX_RODADAS || System.nanoTime() > limite;
            JsonNode mensagem = mensagemGerada(chamarComNovaTentativa(corpo(conversa, schema, ferramentas, soConcluir)));

            List<JsonNode> chamadas = new ArrayList<>();
            mensagem.path("tool_calls").forEach(chamadas::add);
            for (JsonNode chamada : chamadas) {
                if (CONCLUIR.equals(chamada.path("function").path("name").asString(""))) {
                    return jsonMapper.writeValueAsString(argumentos(chamada));
                }
            }
            if (chamadas.isEmpty() || soConcluir) {
                break;
            }
            // A mensagem do modelo volta como veio (com os tool_calls), seguida de um resultado por chamada
            conversa.add(mensagem);
            for (JsonNode chamada : chamadas) {
                conversa.add(resultado(chamada, ferramentas));
            }
        }
        throw new AgenteIndisponivelException("O modelo da OpenRouter não concluiu o enriquecimento.");
    }

    private Map<String, Object> corpo(List<Object> conversa, Map<String, Object> schema, List<Ferramenta> ferramentas,
            boolean soConcluir) {
        List<Object> funcoes = new ArrayList<>();
        for (Ferramenta ferramenta : ferramentas) {
            funcoes.add(funcao(ferramenta.nome(), ferramenta.descricao(), ferramenta.parametros()));
        }
        funcoes.add(funcao(CONCLUIR, "Encerra o trabalho e devolve o resultado.", schema));

        // required = responder sempre com uma chamada de função; na última rodada, só a conclusão
        Object escolha = soConcluir
                ? Map.of("type", "function", "function", Map.of("name", CONCLUIR))
                : "required";
        return Map.of(
                "model", propriedades.modelo(),
                "messages", conversa,
                "tools", funcoes,
                "tool_choice", escolha,
                // Só provedores que suportam tools; sem isso a OpenRouter poderia mandar para um que ignora as funções.
                // Sem temperature: com require_parameters, um modelo que não a aceita (ex.: claude-haiku-5.5) dá 404
                "provider", Map.of("require_parameters", true));
    }

    private static Map<String, Object> funcao(String nome, String descricao, Map<String, Object> parametros) {
        return Map.of("type", "function", "function",
                Map.of("name", nome, "description", descricao, "parameters", jsonSchema(parametros)));
    }

    // Schema no formato do Gemini (tipos em maiúsculas, "nullable") para JSON Schema (minúsculas, tipo com "null")
    @SuppressWarnings("unchecked")
    static Map<String, Object> jsonSchema(Map<String, Object> schemaGemini) {
        Map<String, Object> convertido = new LinkedHashMap<>();
        boolean anulavel = Boolean.TRUE.equals(schemaGemini.get("nullable"));
        schemaGemini.forEach((chave, valor) -> {
            switch (chave) {
                case "nullable" -> { }
                case "type" -> {
                    String tipo = valor.toString().toLowerCase(Locale.ROOT);
                    convertido.put("type", anulavel ? List.of(tipo, "null") : tipo);
                }
                case "properties" -> {
                    Map<String, Object> propriedades = new LinkedHashMap<>();
                    ((Map<String, Object>) valor).forEach((nome, propriedade) ->
                            propriedades.put(nome, jsonSchema((Map<String, Object>) propriedade)));
                    convertido.put("properties", propriedades);
                }
                case "items" -> convertido.put("items", jsonSchema((Map<String, Object>) valor));
                default -> convertido.put(chave, valor);
            }
        });
        return convertido;
    }

    // Os argumentos vêm como texto JSON; sem argumentos, alguns modelos mandam "" ou "{}"
    private JsonNode argumentos(JsonNode chamada) {
        String texto = chamada.path("function").path("arguments").asString("");
        if (texto.isBlank()) {
            return jsonMapper.createObjectNode();
        }
        try {
            return jsonMapper.readTree(texto);
        } catch (JacksonException ex) {
            throw new AgenteIndisponivelException("O modelo devolveu argumentos ilegíveis.", ex);
        }
    }

    private Map<String, Object> resultado(JsonNode chamada, List<Ferramenta> ferramentas) {
        String nome = chamada.path("function").path("name").asString("");
        JsonNode args = argumentos(chamada);
        Map<String, Object> argumentos = args.isObject()
                ? jsonMapper.convertValue(args, new TypeReference<Map<String, Object>>() { })
                : Map.of();
        Map<String, Object> retorno = ferramentas.stream()
                .filter(ferramenta -> ferramenta.nome().equals(nome))
                .findFirst()
                .map(ferramenta -> ferramenta.executar().apply(argumentos))
                .orElse(Map.of("erro", "Ferramenta desconhecida."));

        return Map.of(
                "role", "tool",
                "tool_call_id", chamada.path("id").asString(""),
                "content", jsonMapper.writeValueAsString(retorno));
    }

    // Cota (429) e falha do servidor (5xx) costumam ser passageiras: tenta mais uma vez antes de desistir
    private String chamarComNovaTentativa(Map<String, Object> corpo) {
        try {
            return chamar(corpo);
        } catch (RestClientResponseException ex) {
            int status = ex.getStatusCode().value();
            if (status != 429 && status < 500) {
                throw new AgenteIndisponivelException(mensagemDoErro(ex), ex);
            }
        } catch (ResourceAccessException ex) {
            throw new AgenteIndisponivelException("A OpenRouter não respondeu a tempo.", ex);
        } catch (RestClientException ex) {
            throw new AgenteIndisponivelException("Falha ao chamar a OpenRouter.", ex);
        }

        try {
            Thread.sleep(esperaEntreTentativas);
            return chamar(corpo);
        } catch (InterruptedException ex) {
            Thread.currentThread().interrupt();
            throw new AgenteIndisponivelException("O enriquecimento foi interrompido.", ex);
        } catch (RestClientResponseException ex) {
            throw new AgenteIndisponivelException(mensagemDoErro(ex), ex);
        } catch (RestClientException ex) {
            throw new AgenteIndisponivelException("Falha ao chamar a OpenRouter.", ex);
        }
    }

    private String chamar(Map<String, Object> corpo) {
        return restClient.post()
                .uri("/chat/completions")
                .header("Authorization", "Bearer " + propriedades.apiKey())
                .header("X-Title", "Shelf Scan")
                .contentType(MediaType.APPLICATION_JSON)
                .body(jsonMapper.writeValueAsString(corpo))
                .retrieve()
                .body(String.class);
    }

    @Override
    public String modelo() {
        return propriedades.modelo();
    }

    // A resposta vem em choices[0].message; a OpenRouter às vezes devolve 200 com o erro do provedor no corpo
    private JsonNode mensagemGerada(String resposta) {
        try {
            JsonNode raiz = jsonMapper.readTree(resposta);
            if (raiz.path("error").isObject()) {
                throw new AgenteIndisponivelException(
                        "A OpenRouter respondeu com erro: " + raiz.path("error").path("message").asString(""));
            }
            JsonNode mensagem = raiz.path("choices").path(0).path("message");
            if (!mensagem.isObject()) {
                throw new AgenteIndisponivelException("A OpenRouter não devolveu conteúdo.");
            }
            return mensagem;
        } catch (JacksonException ex) {
            throw new AgenteIndisponivelException("A OpenRouter devolveu uma resposta ilegível.", ex);
        }
    }

    private String mensagemDoErro(RestClientResponseException ex) {
        int status = ex.getStatusCode().value();
        if (status == 429) {
            return "Limite da OpenRouter atingido (429): tente de novo em instantes.";
        }
        if (status == 402) {
            return "Créditos da OpenRouter esgotados (402).";
        }
        String motivo;
        try {
            motivo = jsonMapper.readTree(ex.getResponseBodyAsString()).path("error").path("message").asString("");
        } catch (JacksonException erroDeLeitura) {
            motivo = "";
        }
        return "A OpenRouter respondeu com erro " + status + (motivo.isBlank() ? "." : ": " + motivo);
    }
}
