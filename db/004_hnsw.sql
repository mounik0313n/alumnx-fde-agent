-- HNSW index for the KB vector search (cosine distance, matching the <=> operator in searchKb).
CREATE INDEX IF NOT EXISTS chunks_embedding_hnsw ON kb.chunks USING hnsw (embedding vector_cosine_ops);
