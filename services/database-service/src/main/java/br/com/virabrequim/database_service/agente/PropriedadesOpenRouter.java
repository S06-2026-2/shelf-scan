package br.com.virabrequim.database_service.agente;

import org.springframework.boot.context.properties.ConfigurationProperties;

import java.time.Duration;

// Configuração da OpenRouter (bloco agente.openrouter do application.yaml).
// Com apiKey preenchida, o agente enriquecedor usa a OpenRouter no lugar do Gemini.
@ConfigurationProperties("agente.openrouter")
public record PropriedadesOpenRouter(
        String apiKey,
        String modelo,
        String url,
        Duration tempoLimite
) {

    public boolean ligado() {
        return apiKey != null && !apiKey.isBlank();
    }
}
