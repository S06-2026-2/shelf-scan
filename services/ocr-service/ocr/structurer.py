"""Agente estruturador: transforma o texto bruto do OCR nos campos do livro.

O raw_text vai para um LLM (OpenRouter se houver OPENROUTER_API_KEY, senão Gemini), que devolve nome, volume, autores e editora num
JSON com schema fixo. O agente é opcional: sem chave, com erro ou acima do tempo
limite, a resposta do pipeline segue como "unstructured", com o texto bruto.
"""

import json
import logging
import time
import urllib.error
import urllib.request
from concurrent.futures import ThreadPoolExecutor

from google.genai import types
from pydantic import BaseModel

logger = logging.getLogger(__name__)

# Modelo estável mais rápido da linha 3.5, com free tier
MODEL = "gemini-3.5-flash-lite"

# O nosso limite: passado esse tempo, a foto segue sem o agente
LLM_TIMEOUT_S = 10

# Prazo que o SDK manda ao servidor do Gemini, em milissegundos; o servidor recusa menos que 10 s
SERVER_DEADLINE_MS = 10_000

# OpenRouter: usada no lugar do Gemini quando houver OPENROUTER_API_KEY (o modelo vem de OPENROUTER_MODELO)
OPENROUTER_URL = "https://openrouter.ai/api/v1"
OPENROUTER_MODEL = "anthropic/claude-haiku-5.5"

EMPTY_BOOK = {"nome": None, "volume": None, "autores": None, "editora": None}

PROMPT = """Você recebe as linhas de texto que um OCR leu numa foto da capa ou da lombada de um livro, de cima para baixo. As palavras podem vir partidas em duas linhas, com letras trocadas ou com ruído.

Identifique o livro e devolva: nome (o título), volume, autores e editora.
- autores: quem escreveu e, em mangás e HQs, também quem desenhou (roteiro e arte). Não inclua tradutores, revisores nem outros créditos.
- volume: só quando o texto mostrar uma marca de volume junto do número, como "Vol.", "Volume", "nº" ou "#". Sem essa marca, use null.
- Se aparecerem vários volumes da mesma série, devolva o livro uma vez só.
- Use null em qualquer campo que não der para identificar com segurança. Não invente: use só o que está no texto, corrigindo apenas erros evidentes do OCR.

Texto lido:
"""

# Criado uma vez só, no módulo: uma chamada que estourou o tempo continua na thread
# dela até o Gemini responder, e a foto seguinte não precisa esperar por ela
EXECUTOR = ThreadPoolExecutor(max_workers=4, thread_name_prefix="llm")


class LlmBook(BaseModel):
    """Schema que o Gemini preenche: os mesmos campos do Book da API (api/schemas.py)"""

    nome: str | None
    volume: str | None
    autores: list[str] | None
    editora: str | None


def strict_schema(schema):
    """Schema do pydantic no formato que o modo strict da OpenAI exige: sem propriedades extras e todas obrigatórias"""
    schema = {key: value for key, value in schema.items() if key != "title"}
    schema["additionalProperties"] = False
    schema["required"] = list(schema["properties"])
    schema["properties"] = {
        name: {key: value for key, value in prop.items() if key not in ("title", "default")}
        for name, prop in schema["properties"].items()
    }
    return schema


LLM_BOOK_SCHEMA = strict_schema(LlmBook.model_json_schema())


class GeminiLlm:
    """Pede ao Gemini os campos do livro a partir do texto do OCR

    O cliente vem de fora (genai.Client() na API, um falso nos testes), assim como
    o run_pipeline recebe o detector pronto.
    """

    def __init__(self, client):
        self.client = client

    def extract_book(self, raw_text):
        """Faz uma chamada ao Gemini e devolve o livro que ele achou

        ARGS:
            raw_text: Texto lido pelo OCR, uma região por linha

        RETURNS:
            Dicionário com nome, volume, autores e editora, ou None se o modelo
            não devolveu um JSON no schema

        RAISES:
            Erros do SDK (rede, cota, chave inválida); quem trata é o structure
        """
        response = self.client.models.generate_content(
            model=MODEL,
            contents=PROMPT + raw_text,
            config=types.GenerateContentConfig(
                response_mime_type="application/json",
                response_schema=LlmBook,
                http_options=types.HttpOptions(timeout=SERVER_DEADLINE_MS),
            ),
        )
        if response.parsed is None:
            return None
        return response.parsed.model_dump()


class OpenRouterLlm:
    """Pede o livro a um modelo da OpenRouter (API compatível com a da OpenAI)

    Mesma interface da GeminiLlm (extract_book), então o structure não muda. A resposta
    vem num JSON com o schema do LlmBook (response_format json_schema).
    """

    def __init__(self, api_key, model=OPENROUTER_MODEL, base_url=OPENROUTER_URL, timeout_s=LLM_TIMEOUT_S):
        self.api_key = api_key
        self.model = model
        self.base_url = base_url.rstrip("/")
        self.timeout_s = timeout_s

    def extract_book(self, raw_text):
        """Faz uma chamada a /chat/completions e devolve o livro que o modelo achou

        ARGS:
            raw_text: Texto lido pelo OCR, uma região por linha

        RETURNS:
            Dicionário com nome, volume, autores e editora, ou None se o modelo
            não devolveu um JSON no schema

        RAISES:
            Erros de rede, de HTTP (cota, chave inválida, 5xx) ou da OpenRouter; quem trata é o structure
        """
        body = {
            "model": self.model,
            "messages": [{"role": "user", "content": PROMPT + raw_text}],
            "response_format": {
                "type": "json_schema",
                "json_schema": {"name": "livro", "strict": True, "schema": LLM_BOOK_SCHEMA},
            },
            # Só provedores que entendem o response_format; sem isso a OpenRouter poderia ignorá-lo
            # Sem temperature: com require_parameters, um modelo que não a aceita (ex.: claude-haiku-5.5) dá 404
            "provider": {"require_parameters": True},
        }
        request = urllib.request.Request(
            f"{self.base_url}/chat/completions",
            data=json.dumps(body).encode("utf-8"),
            headers={
                "Authorization": f"Bearer {self.api_key}",
                "Content-Type": "application/json",
                "X-Title": "Shelf Scan",
            },
            method="POST",
        )
        try:
            with urllib.request.urlopen(request, timeout=self.timeout_s) as response:
                answer = json.loads(response.read().decode("utf-8"))
        except urllib.error.HTTPError as exc:
            # O motivo vem no corpo (ex.: "No endpoints found..."); sem ele o log diria só "Not Found"
            detail = exc.read().decode("utf-8", errors="replace")[:300]
            raise RuntimeError(f"OpenRouter respondeu {exc.code}: {detail}") from exc

        # A OpenRouter às vezes devolve 200 com o erro do provedor no corpo
        if "error" in answer:
            raise RuntimeError(f"OpenRouter: {answer['error'].get('message', answer['error'])}")
        content = answer["choices"][0]["message"].get("content")
        if not content:
            return None
        try:
            return LlmBook.model_validate_json(content).model_dump()
        except ValueError:
            return None


def clean_text(value):
    """Tira os espaços das pontas; texto vazio vira None (o contrato não usa "")"""
    if value is None:
        return None
    return value.strip() or None


def clean_book(book):
    """Deixa o livro do LLM no formato do contrato: só os 4 campos, sem "" nem lista vazia"""
    autores = [autor.strip() for autor in (book.get("autores") or []) if autor.strip()]
    return {
        "nome": clean_text(book.get("nome")),
        "volume": clean_text(book.get("volume")),
        "autores": autores or None,
        "editora": clean_text(book.get("editora")),
    }


def structure(result, llm, timeout_s=LLM_TIMEOUT_S):
    """Preenche o livro da resposta do pipeline com o que o LLM extrair do texto bruto

    ARGS:
        result: Resposta do run_pipeline (não é alterada)
        llm: Objeto com extract_book(raw_text), como a GeminiLlm; None quando não há chave
        timeout_s: Quanto esperar o LLM antes de seguir sem ele

    RETURNS:
        Nova resposta no formato do contrato:
            - "structured" com o livro, se o LLM achou o título
            - "unstructured" com o livro vazio, se não achou, falhou ou demorou
            - a própria resposta recebida, se não há llm ou se o OCR não leu nada
        Quando o LLM é chamado, meta.elapsed_ms passa a incluir o tempo dele.
    """
    if llm is None or result["result"] == "no_text":
        return result

    start = time.perf_counter()
    try:
        future = EXECUTOR.submit(llm.extract_book, result["raw_text"])
        book = future.result(timeout=timeout_s)
    except Exception as exc:
        # A chave vai num cabeçalho da requisição, então não aparece na mensagem do erro
        logger.warning("agente estruturador falhou (%r); a foto segue sem estrutura", exc)
        book = None
    agent_ms = round((time.perf_counter() - start) * 1000)

    meta = {**result["meta"], "elapsed_ms": result["meta"]["elapsed_ms"] + agent_ms}
    book = clean_book(book) if book else None
    if book and book["nome"]:
        return {**result, "books": [book], "result": "structured", "meta": meta}
    return {**result, "books": [dict(EMPTY_BOOK)], "result": "unstructured", "meta": meta}
