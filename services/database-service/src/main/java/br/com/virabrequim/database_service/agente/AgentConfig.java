package br.com.virabrequim.database_service.agente;

import br.com.virabrequim.database_service.agente.catalogo.PropriedadesCatalogo;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import tools.jackson.databind.json.JsonMapper;

// Liga o agente enriquecedor a um LLM: a OpenRouter se houver OPENROUTER_API_KEY, senão o Gemini.
@Configuration
@EnableConfigurationProperties({PropriedadesEnriquecedor.class, PropriedadesOpenRouter.class,
        PropriedadesCatalogo.class})
public class AgentConfig {

    @Bean
    public ClienteLlm clienteLlm(PropriedadesEnriquecedor gemini, PropriedadesOpenRouter openRouter,
            JsonMapper jsonMapper) {
        if (openRouter.ligado()) {
            return new OpenRouterCliente(openRouter, jsonMapper);
        }
        return new GeminiCliente(gemini, jsonMapper);
    }
}
