# =============================================================================
# tests/test_rag_retrieval.py
#
# Unit tests for glinker/rag/retrieval.py.
# No real FAISS index or transformer models required — the module-level state
# is injected directly so the RAG logic can be exercised in isolation.
# =============================================================================
import types
import numpy as np
import pytest

import glinker.rag.retrieval as R


# ── Helpers ───────────────────────────────────────────────────────────────────

def _reset_rag():
    """Restore RAG module to the unloaded state between tests."""
    R._clinician_index    = None
    R._clinician_chunks   = None
    R._clinician_metadata = None
    R._clinician_bm25     = None
    R.CLINICIAN_RAG_READY = False
    R.RAG_READY           = False


@pytest.fixture(autouse=True)
def reset_rag():
    _reset_rag()
    yield
    _reset_rag()


# ── _tokenize_for_bm25 ────────────────────────────────────────────────────────

def test_tokenize_basic():
    tokens = R._tokenize_for_bm25("chest pain radiating to arm")
    assert isinstance(tokens, list)
    assert all(isinstance(t, str) for t in tokens)
    assert len(tokens) > 0


def test_tokenize_filters_single_chars():
    tokens = R._tokenize_for_bm25("a b c fever")
    # 'a', 'b', 'c' are single-char and should be filtered
    assert "a" not in tokens
    assert "b" not in tokens
    assert "c" not in tokens


def test_tokenize_lowercases():
    tokens = R._tokenize_for_bm25("Hypertension FEVER")
    for t in tokens:
        assert t == t.lower()


def test_tokenize_empty_string():
    assert R._tokenize_for_bm25("") == []


def test_tokenize_medical_suffix_fallback(monkeypatch):
    # Simulate no NLTK stemmer available
    monkeypatch.setattr(R, "_stemmer", False)
    tokens = R._tokenize_for_bm25("hypertension inflammation")
    assert len(tokens) >= 1


# ── _rrf_merge ────────────────────────────────────────────────────────────────

def test_rrf_merge_combines_lists():
    dense  = [(0, 0.9), (1, 0.8), (2, 0.7)]
    sparse = [(2, 15.0), (1, 12.0), (3, 10.0)]
    merged = R._rrf_merge(dense, sparse)
    # All 4 unique indices should appear
    indices = [idx for idx, _ in merged]
    assert set(indices) == {0, 1, 2, 3}


def test_rrf_merge_scores_higher_for_top_ranked():
    # Index 0 is first in both lists — should have highest combined score
    dense  = [(0, 0.9), (1, 0.5)]
    sparse = [(0, 10.0), (1, 5.0)]
    merged = R._rrf_merge(dense, sparse)
    assert merged[0][0] == 0


def test_rrf_merge_empty_inputs():
    assert R._rrf_merge([], []) == []
    assert R._rrf_merge([(0, 0.9)], []) == [(0, pytest.approx(1 / 61, rel=1e-3))]


# ── _make_result ──────────────────────────────────────────────────────────────

def test_make_result_structure():
    chunks   = ["This is a chunk about chest pain."]
    metadata = [{"source": "harrison.pdf", "doc_type": "textbook", "title": "Cardiology", "audience": "clinician"}]
    result = R._make_result(chunks, metadata, 0, 0.87)
    assert result["text"] == chunks[0]
    assert result["source"] == "harrison.pdf"
    assert result["doc_type"] == "textbook"
    assert result["title"] == "Cardiology"
    assert result["audience"] == "clinician"
    assert result["score"] == 0.87


def test_make_result_missing_metadata_fields():
    chunks   = ["chunk text"]
    metadata = [{}]  # no optional fields
    result = R._make_result(chunks, metadata, 0, 0.5)
    assert result["source"] == "unknown"
    assert result["doc_type"] == ""
    assert result["title"] == ""


# ── retrieve_context ─────────────────────────────────────────────────────────

def test_retrieve_context_returns_empty_when_not_ready():
    # CLINICIAN_RAG_READY is False (autouse fixture ensures this)
    result = R.retrieve_context("chest pain")
    assert result == []


def test_retrieve_context_returns_empty_for_blank_query():
    R.CLINICIAN_RAG_READY = True
    result = R.retrieve_context("   ")
    assert result == []


def test_retrieve_context_returns_empty_for_empty_list():
    R.CLINICIAN_RAG_READY = True
    result = R.retrieve_context([])
    assert result == []


def _build_mock_faiss_index(vectors: np.ndarray):
    """Create a small real FAISS flat index from vectors (no model required)."""
    import faiss
    dim   = vectors.shape[1]
    index = faiss.IndexFlatIP(dim)  # inner-product = cosine if vectors are normalised
    index.add(vectors.astype("float32"))
    return index


def _inject_simple_rag(monkeypatch, scores_above_floor=True):
    """
    Inject a minimal in-memory FAISS index + metadata into the retrieval module.
    Uses a stub embed model that returns controlled vectors.
    """
    dim = 4
    # Three chunks, each represented by a unit vector
    chunk_vecs = np.array([
        [1.0, 0.0, 0.0, 0.0],
        [0.0, 1.0, 0.0, 0.0],
        [0.9, 0.1, 0.0, 0.0],  # close to first
    ], dtype="float32")

    R._clinician_index    = _build_mock_faiss_index(chunk_vecs)
    R._clinician_chunks   = ["Chest pain is a common cardiac symptom.",
                             "Fever and cough suggest infection.",
                             "Angina manifests as chest tightness."]
    R._clinician_metadata = [
        {"source": "s1.pdf", "doc_type": "textbook", "title": "T1", "audience": "clinician"},
        {"source": "s2.pdf", "doc_type": "guideline", "title": "T2", "audience": "clinician"},
        {"source": "s3.pdf", "doc_type": "textbook", "title": "T3", "audience": "clinician"},
    ]
    R._clinician_bm25     = None  # FAISS-only for simplicity
    R.CLINICIAN_RAG_READY = True

    # Stub embed model: returns [1,0,0,0] so it's identical to chunk 0
    query_vec = np.array([[1.0, 0.0, 0.0, 0.0]], dtype="float32")
    if not scores_above_floor:
        query_vec = np.array([[0.0, 0.0, 0.0, 1.0]], dtype="float32")  # unrelated

    class _MockModel:
        def encode(self, texts, normalize_embeddings=True):
            return query_vec

    # Disable reranker (requires transformer models)
    monkeypatch.setattr(R, "_load_reranker", lambda: None)

    from glinker import config
    monkeypatch.setattr(config, "get_embed_model", lambda: _MockModel())


def test_retrieve_context_returns_results(monkeypatch):
    _inject_simple_rag(monkeypatch, scores_above_floor=True)
    results = R.retrieve_context("chest pain")
    assert isinstance(results, list)
    assert len(results) > 0
    # Every result must have the expected keys
    for r in results:
        assert "text" in r
        assert "source" in r
        assert "score" in r


def test_retrieve_context_accepts_list_of_queries(monkeypatch):
    _inject_simple_rag(monkeypatch)
    results = R.retrieve_context(["chest pain", "angina symptoms"])
    assert isinstance(results, list)


def test_retrieve_context_deduplicates_across_queries(monkeypatch):
    _inject_simple_rag(monkeypatch)
    results = R.retrieve_context(["chest pain", "chest pain"])
    # Same query twice → no duplicate chunks
    texts = [r["text"] for r in results]
    assert len(texts) == len(set(texts))


def test_retrieve_context_filters_low_scores(monkeypatch):
    _inject_simple_rag(monkeypatch, scores_above_floor=False)
    # Query vector is orthogonal to all chunk vectors → cosine score = 0
    results = R.retrieve_context("completely unrelated")
    # Everything should be filtered out by SIMILARITY_FLOOR
    assert results == []


def test_retrieve_context_string_input_coerced(monkeypatch):
    _inject_simple_rag(monkeypatch)
    # Must work for both str and list[str]
    r1 = R.retrieve_context("chest pain")
    r2 = R.retrieve_context(["chest pain"])
    assert len(r1) == len(r2)


# ── retrieve_context with BM25 path ──────────────────────────────────────────

def test_retrieve_context_with_bm25(monkeypatch):
    _inject_simple_rag(monkeypatch)

    # Build a simple BM25 object over the same chunks
    try:
        from rank_bm25 import BM25Okapi
        tokenized   = [R._tokenize_for_bm25(c) for c in R._clinician_chunks]
        R._clinician_bm25 = BM25Okapi(tokenized)
        results = R.retrieve_context("chest pain angina")
        assert isinstance(results, list)
    except ImportError:
        pytest.skip("rank_bm25 not installed")


# ── _faiss_search and _bm25_search ───────────────────────────────────────────

def test_faiss_search_returns_pairs(monkeypatch):
    _inject_simple_rag(monkeypatch)
    pairs = R._faiss_search(R._clinician_index, "chest pain", k=2)
    assert isinstance(pairs, list)
    assert len(pairs) <= 2
    for idx, score in pairs:
        assert isinstance(idx, int)
        assert isinstance(score, float)


def test_bm25_search_returns_pairs(monkeypatch):
    _inject_simple_rag(monkeypatch)
    try:
        from rank_bm25 import BM25Okapi
    except ImportError:
        pytest.skip("rank_bm25 not installed")
    tokenized = [R._tokenize_for_bm25(c) for c in R._clinician_chunks]
    bm25 = BM25Okapi(tokenized)
    pairs = R._bm25_search(bm25, "chest pain", k=2)
    assert isinstance(pairs, list)
    for idx, score in pairs:
        assert isinstance(idx, int)
        assert isinstance(score, float)
