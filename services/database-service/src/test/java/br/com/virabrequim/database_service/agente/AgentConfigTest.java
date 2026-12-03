package br.com.virabrequim.database_service.agente;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.json.JsonMapper;

import java.time.Duration;

import static org.assertj.core.api.Assertions.assertThat;

class AgentConfigTest {

    private final PropriedadesEnriquecedor gemini =
            new PropriedadesEnriquecedor("chave-gemini", "gemini", "http://localhost", Duration.ofSeconds(1));

    private ClienteLlm cliente(String chaveOpenRouter) {
        PropriedadesOpenRouter openRouter =
                new PropriedadesOpenRouter(chaveOpenRouter, "modelo/or", "http://localhost", Duration.ofSeconds(1));
        return new AgentConfig().clienteLlm(gemini, openRouter, new JsonMapper());
    }

    @Test
    @DisplayName("Com OPENROUTER_API_KEY o agente usa a OpenRouter; sem ela, o Gemini")
    void escolheOCliente() {
        assertThat(cliente("chave-or")).isInstanceOf(OpenRouterCliente.class);
        assertThat(cliente("chave-or").modelo()).isEqualTo("modelo/or");
        assertThat(cliente("")).isInstanceOf(GeminiCliente.class);
        assertThat(cliente(null)).isInstanceOf(GeminiCliente.class);
    }
}
