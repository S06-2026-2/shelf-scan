import copy
import logging
import threading
import time
from pathlib import Path
from types import SimpleNamespace

import pytest
from fastapi.testclient import TestClient

from api import main
from api.main import app, load_detector
from ocr import exceptions
from ocr.exceptions import OcrError
from ocr.structurer import OPENROUTER_MODEL, GeminiLlm, OpenRouterLlm

SAMPLE_PATH = Path(__file__).resolve().parent.parent / "samples" / "memorias_subsolo.jpg"
EMPTY_BOOK = {"nome": None, "volume": None, "autores": None, "editora": None}
GIF_BYTES = b"GIF89a\x01\x00\x01\x00"

# Resposta válida do contrato, devolvida pelo pipeline falso dos testes de erro
VALID_RESPONSE = {
    "books": [EMPTY_BOOK],
    "raw_text": "",
    "result": "no_text",
    "meta": {"detector": "fallback", "elapsed_ms": 0},
}


class DetectorWithoutRegions:
    """Detector falso que nunca acha caixas: força o fallback, rápido e previsível"""

    def detect_text(self, img):
        return []


def upload(client, data, filename="capa.jpg", content_type="image/jpeg"):
    """Envia os bytes no campo multipart "image", como o front fará com FormData"""
    return client.post("/v1/extraction", files={"image": (filename, data, content_type)})


@pytest.fixture
def client():
    """Cliente sem o lifespan: cada teste define o estado do modelo que quer simular"""
    return TestClient(app)


@pytest.fixture(autouse=True)
def no_agent(monkeypatch):
    """Por padrão a API roda sem o agente: nenhum teste chama o Gemini de verdade,
    mesmo se a chave estiver no ambiente. Quem testa o agente troca por um LLM falso."""
    monkeypatch.setattr(app.state, "llm", None, raising=False)


def set_model_status(status, detector=None):
    app.state.model_status = status
    app.state.detector = detector


def pipeline_raising(error):
    """Pipeline falso que só levanta o erro: testa a tradução para HTTP sem depender do OCR"""
    def fake_pipeline(img_bytes, detector):
        raise error
    return fake_pipeline


def assert_error(response, status, code):
    """Formato único dos erros (contrato, seção 4.3): o status do catálogo e o corpo {"code", "message"}"""
    assert response.status_code == status
    body = response.json()
    assert set(body) == {"code", "message"}
    assert body["code"] == code
    assert body["message"]
    return body


class TestLive:
    """
        /live: o processo responde, independente do modelo
    """

    @pytest.mark.parametrize("status", ["loading", "ready", "error"])
    def test_live_is_always_ok(self, client, status):
        set_model_status(status)

        response = client.get("/live")

        assert response.status_code == 200
        assert response.json() == {"status": "alive"}


class TestHealth:
    """
        /health: só responde 200 quando o modelo está carregado
    """

    @pytest.mark.parametrize("status", ["loading", "error"])
    def test_not_ready_is_503(self, client, status):
        set_model_status(status)

        response = client.get("/health")

        assert response.status_code == 503
        assert response.json() == {"status": status}

    def test_ready_is_200(self, client):
        set_model_status("ready", detector=object())

        response = client.get("/health")

        assert response.status_code == 200
        assert response.json() == {"status": "ready"}


class TestModelLoading:
    """
        Carga do modelo em segundo plano
    """

    def test_failed_load_is_reported_as_error(self, tmp_path):
        """Modelo ausente: o estado vira "error" (e não fica "loading" para sempre)"""
        state = SimpleNamespace()

        load_detector(state, tmp_path / "nao_existe.pb")

        assert state.model_status == "error"
        assert getattr(state, "detector", None) is None

    def test_lifespan_loads_model_in_background(self, east_model_path):
        """
        Ao subir, o servidor já responde /live; o /health passa a 200 quando a
        thread termina de carregar o modelo
        """
        try:
            with TestClient(app) as client:  # o "with" dispara o lifespan
                assert client.get("/live").status_code == 200

                deadline = time.monotonic() + 30
                while client.get("/health").status_code != 200 and time.monotonic() < deadline:
                    time.sleep(0.2)

                assert client.get("/health").json() == {"status": "ready"}
                assert app.state.detector is not None
        finally:
            # Libera os ~630 MB do modelo para os próximos módulos de teste
            set_model_status("loading")


class TestExtraction:
    """
        POST /v1/extraction: o caminho feliz (os erros ficam na etapa C3)
    """

    def test_returns_contract_fields(self, client):
        set_model_status("ready", detector=DetectorWithoutRegions())

        response = upload(client, SAMPLE_PATH.read_bytes())

        assert response.status_code == 200
        body = response.json()
        assert set(body) == {"books", "raw_text", "result", "meta"}
        assert body["books"] == [EMPTY_BOOK]
        assert body["result"] == "unstructured"
        assert body["meta"]["detector"] == "fallback"

    def test_reads_cover_with_east(self, client, text_detector):
        """De ponta a ponta: upload → EAST → OCR por região → JSON"""
        set_model_status("ready", detector=text_detector)

        response = upload(client, SAMPLE_PATH.read_bytes())

        assert response.status_code == 200
        assert response.json()["meta"]["detector"] == "east"
        assert "BORIS" in response.json()["raw_text"].upper()

    def test_route_is_documented(self, client):
        """O /docs mostra a rota e o formato da resposta para o front e o bot"""
        openapi = client.get("/openapi.json").json()

        assert "/v1/extraction" in openapi["paths"]
        assert "ExtractionResponse" in openapi["components"]["schemas"]


class TestDomainErrors:
    """
        Erros do catálogo de domínio (ocr/exceptions.py) viram o status e o code do
        contrato (seção 4.3). A mensagem é a da exceção, para quem lê o log
    """

    @pytest.mark.parametrize("error_name, status, code", [
        pytest.param("FileTooLargeError", 413, "file_too_large", id="file_too_large"),
        pytest.param("UnsupportedFormatError", 415, "unsupported_format", id="unsupported_format"),
        pytest.param("CorruptImageError", 422, "corrupt_image", id="corrupt_image"),
        pytest.param("ImageTooLargeError", 422, "image_too_large", id="image_too_large"),
        pytest.param("ImageTooSmallError", 422, "image_too_small", id="image_too_small"),
    ])
    def test_error_becomes_contract_status(self, client, monkeypatch, error_name, status, code):
        set_model_status("ready", detector=DetectorWithoutRegions())
        error = getattr(exceptions, error_name)("mensagem de teste")
        monkeypatch.setattr("api.main.run_pipeline", pipeline_raising(error))

        response = upload(client, SAMPLE_PATH.read_bytes())

        body = assert_error(response, status, code)
        assert body["message"] == "mensagem de teste"

    def test_every_domain_error_has_a_status(self):
        """Um erro novo no catálogo, sem status na API, viraria 500 sem ninguém perceber"""
        assert set(main.ERROR_STATUS) == {cls.code for cls in OcrError.__subclasses__()}

    @pytest.mark.parametrize("data, status, code", [
        pytest.param(GIF_BYTES, 415, "unsupported_format", id="gif"),
        pytest.param(SAMPLE_PATH.read_bytes()[:200_000], 422, "corrupt_image", id="jpeg_cortado"),
    ])
    def test_real_validation_reaches_client(self, client, data, status, code):
        """Sem pipeline falso: o erro do decode_image atravessa a thread e chega ao cliente"""
        set_model_status("ready", detector=DetectorWithoutRegions())

        response = upload(client, data)

        assert_error(response, status, code)


class TestUploadLimit:
    """
        Limite de tamanho do arquivo, verificado antes de qualquer outra coisa (contrato,
        seção 5). Os testes baixam o limite para não precisar enviar 20 MB
    """

    def test_limit_is_20_mb(self):
        assert main.MAX_UPLOAD_BYTES == 20 * 1024 * 1024

    def test_one_byte_over_limit_is_413(self, client, monkeypatch):
        set_model_status("ready", detector=DetectorWithoutRegions())
        data = SAMPLE_PATH.read_bytes()
        monkeypatch.setattr("api.main.MAX_UPLOAD_BYTES", len(data) - 1)

        response = upload(client, data)

        assert_error(response, 413, "file_too_large")

    def test_file_at_limit_reaches_pipeline_whole(self, client, monkeypatch):
        """O limite é inclusivo, e o pipeline recebe o arquivo inteiro: nenhum byte cortado"""
        set_model_status("ready", detector=DetectorWithoutRegions())
        data = SAMPLE_PATH.read_bytes()
        monkeypatch.setattr("api.main.MAX_UPLOAD_BYTES", len(data))
        received = []

        def fake_pipeline(img_bytes, detector):
            received.append(img_bytes)
            return VALID_RESPONSE

        monkeypatch.setattr("api.main.run_pipeline", fake_pipeline)

        response = upload(client, data)

        assert response.status_code == 200
        assert received == [data]

    def test_size_is_checked_before_format(self, client, monkeypatch):
        """Ordem do contrato, tamanho → magic numbers: um arquivo grande que não é foto dá 413, não 415"""
        set_model_status("ready", detector=DetectorWithoutRegions())
        monkeypatch.setattr("api.main.MAX_UPLOAD_BYTES", 100)

        response = upload(client, b"x" * 101)

        assert_error(response, 413, "file_too_large")


class TestServiceNotReady:
    """
        Sem o modelo carregado, a foto não é lida: 503 para o cliente tentar de novo
    """

    @pytest.mark.parametrize("status", ["loading", "error"])
    def test_not_ready_is_503(self, client, status):
        set_model_status(status)

        response = upload(client, SAMPLE_PATH.read_bytes())

        assert_error(response, 503, "service_not_ready")

    def test_readiness_is_checked_before_reading(self, client):
        """Sem modelo não adianta validar: até um GIF recebe 503, e não 415"""
        set_model_status("loading")

        response = upload(client, GIF_BYTES)

        assert_error(response, 503, "service_not_ready")


class TestInvalidRequest:
    """
        Requisição fora do contrato (validação do próprio FastAPI): 422 com code, no mesmo formato
    """

    @pytest.mark.parametrize("files", [
        pytest.param({"file": ("capa.jpg", GIF_BYTES, "image/jpeg")}, id="campo_file"),
        pytest.param(None, id="sem_arquivo"),
    ])
    def test_missing_image_is_invalid_request(self, client, files):
        """O campo "file" é o que o front envia hoje; a mensagem diz qual campo faltou"""
        set_model_status("ready", detector=DetectorWithoutRegions())

        response = client.post("/v1/extraction", files=files)

        body = assert_error(response, 422, "invalid_request")
        assert "image" in body["message"]


class TestUnexpectedError:
    """
        Erro fora do catálogo: 500 com code, sem os detalhes internos
    """

    def test_unexpected_error_is_500_without_details(self, monkeypatch):
        set_model_status("ready", detector=DetectorWithoutRegions())
        monkeypatch.setattr("api.main.run_pipeline", pipeline_raising(RuntimeError("segredo em /app/ocr")))
        # Sem isso, o TestClient repassa a exceção ao teste em vez de devolver a resposta
        client = TestClient(app, raise_server_exceptions=False)

        response = upload(client, SAMPLE_PATH.read_bytes())

        body = assert_error(response, 500, "internal_error")
        assert "segredo" not in body["message"]


class TestPipelineLock:
    """
        Uma leitura por vez (contrato, seção 5): o EAST é um modelo só, e duas fotos
        ao mesmo tempo trocariam o tamanho de entrada uma da outra
    """

    def test_readings_never_overlap(self, monkeypatch):
        """Três fotos enviadas juntas: em nenhum momento duas leituras rodam ao mesmo tempo"""
        set_model_status("ready", detector=DetectorWithoutRegions())
        active = 0
        max_active = 0
        counter_lock = threading.Lock()

        def slow_pipeline(img_bytes, detector):
            nonlocal active, max_active
            with counter_lock:
                active += 1
                max_active = max(max_active, active)
            time.sleep(0.3)  # tempo para as outras requisições tentarem entrar
            with counter_lock:
                active -= 1
            return VALID_RESPONSE

        monkeypatch.setattr("api.main.run_pipeline", slow_pipeline)
        statuses = []

        def send():
            statuses.append(upload(TestClient(app), SAMPLE_PATH.read_bytes()).status_code)

        threads = [threading.Thread(target=send, daemon=True) for _ in range(3)]
        for thread in threads:
            thread.start()
        for thread in threads:
            thread.join(timeout=10)

        assert statuses == [200, 200, 200]
        assert max_active == 1

    def test_lock_is_released_after_an_error(self, client, monkeypatch):
        """Uma leitura que falha não pode prender as próximas: o lock fica livre depois do erro"""
        set_model_status("ready", detector=DetectorWithoutRegions())
        monkeypatch.setattr("api.main.run_pipeline", pipeline_raising(exceptions.CorruptImageError("quebrada")))

        response = upload(client, SAMPLE_PATH.read_bytes())

        assert response.status_code == 422
        assert not main.PIPELINE_LOCK.locked(), "o lock ficou preso: as próximas leituras esperariam para sempre"


class TestCors:
    """
        CORS: o navegador só entrega a resposta ao site se a origem dele estiver liberada.
        A configuração segue a do notification-service (CORS_ORIGENS_PERMITIDAS)
    """

    def test_default_origin_matches_notifier(self):
        """Mesmo padrão do notification-service: o front do Vite em localhost:5173"""
        assert main.DEFAULT_CORS_ORIGINS == "http://localhost:5173"

    def test_origins_are_comma_separated(self):
        assert main.parse_origins(" http://a.test:1, http://b.test:2 ,,") == ["http://a.test:1", "http://b.test:2"]

    def test_allowed_origin_gets_cors_header(self, client):
        origin = main.CORS_ORIGINS[0]

        response = client.get("/live", headers={"Origin": origin})

        assert response.headers.get("access-control-allow-origin") == origin

    def test_other_origin_gets_no_cors_header(self, client):
        """Outro site não recebe a liberação: o navegador esconde a resposta dele"""
        response = client.get("/live", headers={"Origin": "http://outro-site.test"})

        assert "access-control-allow-origin" not in response.headers

    def test_preflight_allows_post_from_front(self, client):
        """A pergunta prévia do navegador (OPTIONS) libera o POST da foto"""
        origin = main.CORS_ORIGINS[0]

        response = client.options("/v1/extraction", headers={
            "Origin": origin,
            "Access-Control-Request-Method": "POST",
        })

        assert response.status_code == 200
        assert response.headers.get("access-control-allow-origin") == origin
        assert "POST" in response.headers.get("access-control-allow-methods", "")


# O catálogo do contrato (seção 4.3): cada code com o status em que ele aparece
EXPECTED_ERRORS = [
    (413, "file_too_large"),
    (415, "unsupported_format"),
    (422, "corrupt_image"),
    (422, "image_too_large"),
    (422, "image_too_small"),
    (422, "invalid_request"),
    (503, "service_not_ready"),
    (500, "internal_error"),
]


class TestErrorDocs:
    """
        O /docs mostra os erros como a API responde de verdade ({code, message}),
        com um exemplo por code, gerado das mesmas tabelas que a API usa para responder
    """

    @pytest.fixture
    def openapi(self, client):
        return client.get("/openapi.json").json()

    def test_error_schema_is_code_and_message(self, openapi):
        schema = openapi["components"]["schemas"]["ErrorResponse"]

        assert set(schema["properties"]) == {"code", "message"}
        assert set(schema["required"]) == {"code", "message"}

    @pytest.mark.parametrize("status, code", EXPECTED_ERRORS, ids=[code for _, code in EXPECTED_ERRORS])
    def test_each_code_is_an_example_of_its_status(self, openapi, status, code):
        content = openapi["paths"]["/v1/extraction"]["post"]["responses"][str(status)]["content"]["application/json"]

        assert content["schema"]["$ref"].endswith("/ErrorResponse")
        assert content["examples"][code]["value"]["code"] == code
        assert content["examples"][code]["value"]["message"]

    def test_documented_errors_match_the_catalog_exactly(self, openapi):
        """Nem a mais nem a menos: um code a mais ou a menos no /docs confundiria o front"""
        responses = openapi["paths"]["/v1/extraction"]["post"]["responses"]
        documented = {
            (int(status), code)
            for status, response in responses.items() if status != "200"
            for code in response["content"]["application/json"]["examples"]
        }

        assert documented == set(EXPECTED_ERRORS)

    def test_fastapi_default_422_is_gone(self, openapi):
        """O 422 padrão do FastAPI ({"detail": [...]}) não é mais o que a API responde"""
        assert "HTTPValidationError" not in openapi["components"]["schemas"]

    def test_every_code_has_an_example_message(self):
        assert set(main.ERROR_EXAMPLES) == set(main.ERROR_STATUS) | set(main.API_ERROR_STATUS)

    def test_docs_follow_the_status_table(self, monkeypatch):
        """Gerado da tabela: um code novo no catálogo aparece no /docs sem mexer na rota"""
        monkeypatch.setitem(main.ERROR_STATUS, "erro_novo", 415)
        monkeypatch.setitem(main.ERROR_EXAMPLES, "erro_novo", "mensagem de exemplo")

        docs = main.error_docs()

        assert docs[415]["content"]["application/json"]["examples"]["erro_novo"]["value"]["code"] == "erro_novo"

    def test_handlers_use_the_api_status_table(self, client, monkeypatch):
        """A resposta e a documentação leem o mesmo status: mudar a tabela muda os dois"""
        monkeypatch.setitem(main.API_ERROR_STATUS, "service_not_ready", 599)
        set_model_status("loading")

        response = upload(client, SAMPLE_PATH.read_bytes())

        assert response.status_code == 599

    def test_health_documents_503_examples(self, openapi):
        examples = openapi["paths"]["/health"]["get"]["responses"]["503"]["content"]["application/json"]["examples"]

        assert {name: example["value"] for name, example in examples.items()} == {
            "loading": {"status": "loading"},
            "error": {"status": "error"},
        }


# Resposta do pipeline antes do agente: o OCR leu texto, mas os campos ainda estão vazios
UNSTRUCTURED_RESPONSE = {
    "books": [EMPTY_BOOK],
    "raw_text": "MEMÓRIAS\nDO\nSUBSOLO\nDOSTOIÉVSKI",
    "result": "unstructured",
    "meta": {"detector": "east", "elapsed_ms": 900},
}
AGENT_BOOK = {"nome": "Memórias do Subsolo", "volume": None, "autores": ["Dostoiévski"], "editora": "Editora 34"}


def pipeline_returning(response):
    """Pipeline falso que devolve uma cópia da resposta combinada (o structure não pode alterar a original)"""
    def fake_pipeline(img_bytes, detector):
        return copy.deepcopy(response)
    return fake_pipeline


class FakeLlm:
    """LLM falso da API: anota o texto recebido e se o lock do pipeline estava preso na hora"""

    def __init__(self, book=None, error=None):
        self.book = book
        self.error = error
        self.calls = []
        self.lock_was_held = []

    def extract_book(self, raw_text):
        self.calls.append(raw_text)
        self.lock_was_held.append(main.PIPELINE_LOCK.locked())
        if self.error:
            raise self.error
        return dict(self.book) if self.book else None


class TestStructuringAgent:
    """
        POST /v1/extraction com o agente: o livro estruturado chega ao cliente, e a falta
        ou a falha do agente nunca vira erro HTTP
    """

    @pytest.fixture(autouse=True)
    def ready(self, monkeypatch):
        set_model_status("ready", detector=DetectorWithoutRegions())
        monkeypatch.setattr("api.main.run_pipeline", pipeline_returning(UNSTRUCTURED_RESPONSE))

    def use_agent(self, monkeypatch, llm):
        monkeypatch.setattr(app.state, "llm", llm)
        return llm

    def test_structured_book_reaches_the_client(self, client, monkeypatch):
        self.use_agent(monkeypatch, FakeLlm(AGENT_BOOK))

        response = upload(client, SAMPLE_PATH.read_bytes())

        assert response.status_code == 200
        body = response.json()
        assert body["books"] == [AGENT_BOOK]
        assert body["result"] == "structured"
        assert body["raw_text"] == UNSTRUCTURED_RESPONSE["raw_text"]
        assert body["meta"]["elapsed_ms"] >= 900

    def test_agent_receives_the_raw_text(self, client, monkeypatch):
        llm = self.use_agent(monkeypatch, FakeLlm(AGENT_BOOK))

        upload(client, SAMPLE_PATH.read_bytes())

        assert llm.calls == [UNSTRUCTURED_RESPONSE["raw_text"]]

    def test_agent_runs_outside_the_pipeline_lock(self, client, monkeypatch):
        """Enquanto o agente espera o Gemini, a próxima foto já pode usar o EAST"""
        llm = self.use_agent(monkeypatch, FakeLlm(AGENT_BOOK))

        upload(client, SAMPLE_PATH.read_bytes())

        assert llm.lock_was_held == [False]

    def test_without_agent_the_response_is_unchanged(self, client):
        """Sem chave (llm=None): a mesma resposta de antes do agente existir"""
        response = upload(client, SAMPLE_PATH.read_bytes())

        assert response.status_code == 200
        assert response.json() == UNSTRUCTURED_RESPONSE

    def test_agent_failure_is_still_200(self, client, monkeypatch):
        self.use_agent(monkeypatch, FakeLlm(error=RuntimeError("429 RESOURCE_EXHAUSTED")))

        response = upload(client, SAMPLE_PATH.read_bytes())

        assert response.status_code == 200
        assert response.json()["result"] == "unstructured"
        assert response.json()["books"] == [EMPTY_BOOK]

    def test_no_text_does_not_call_the_agent(self, client, monkeypatch):
        llm = self.use_agent(monkeypatch, FakeLlm(AGENT_BOOK))
        monkeypatch.setattr("api.main.run_pipeline", pipeline_returning(VALID_RESPONSE))

        response = upload(client, SAMPLE_PATH.read_bytes())

        assert response.json()["result"] == "no_text"
        assert llm.calls == []


class TestLoadLlm:
    """
        O agente liga só com GEMINI_API_KEY; sem ela (ou se o cliente não puder ser criado),
        a API sobe normalmente, sem o agente
    """

    @pytest.fixture(autouse=True)
    def without_openrouter(self, monkeypatch):
        monkeypatch.delenv("OPENROUTER_API_KEY", raising=False)
        monkeypatch.delenv("OPENROUTER_MODELO", raising=False)

    def test_with_key_the_agent_is_on(self, monkeypatch):
        monkeypatch.setenv("GEMINI_API_KEY", "chave-de-teste")

        assert isinstance(main.load_llm(), GeminiLlm)

    def test_openrouter_key_wins_over_gemini(self, monkeypatch):
        monkeypatch.setenv("OPENROUTER_API_KEY", "chave-openrouter")
        monkeypatch.setenv("GEMINI_API_KEY", "chave-gemini")

        agent = main.load_llm()

        assert isinstance(agent, OpenRouterLlm)
        assert agent.api_key == "chave-openrouter"
        assert agent.model == OPENROUTER_MODEL

    def test_openrouter_model_comes_from_the_env(self, monkeypatch):
        monkeypatch.setenv("OPENROUTER_API_KEY", "chave-openrouter")
        monkeypatch.setenv("OPENROUTER_MODELO", "google/gemini-2.5-flash-lite")

        assert main.load_llm().model == "google/gemini-2.5-flash-lite"

    def test_without_key_the_agent_is_off(self, monkeypatch):
        monkeypatch.delenv("GEMINI_API_KEY", raising=False)

        assert main.load_llm() is None

    def test_empty_key_the_agent_is_off(self, monkeypatch, caplog):
        """O compose passa GEMINI_API_KEY vazia quando a chave não está no .env: é só um
        aviso de agente desligado, não um erro com traceback a cada subida"""
        monkeypatch.setenv("GEMINI_API_KEY", "")

        with caplog.at_level(logging.WARNING):
            assert main.load_llm() is None

        assert [record for record in caplog.records if record.levelno >= logging.ERROR] == []
        assert any("desligado" in record.getMessage() for record in caplog.records)

    def test_client_failure_turns_the_agent_off(self, monkeypatch):
        monkeypatch.setenv("GEMINI_API_KEY", "chave-de-teste")

        def broken_client(*args, **kwargs):
            raise ValueError("cliente quebrado")

        monkeypatch.setattr("api.main.genai.Client", broken_client)

        assert main.load_llm() is None

    def test_lifespan_sets_the_agent(self, monkeypatch):
        agent = FakeLlm(AGENT_BOOK)
        monkeypatch.setattr("api.main.load_llm", lambda: agent)
        monkeypatch.setattr("api.main.load_detector", lambda state, model_path: None)  # sem carregar o EAST

        with TestClient(app):  # o "with" dispara o lifespan
            assert app.state.llm is agent
