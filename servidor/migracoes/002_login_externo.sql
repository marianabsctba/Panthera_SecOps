-- Pedidos de login em andamento. Uso único, com prazo, vistos por todos os nós.
CREATE TABLE idas(id text PRIMARY KEY, dados jsonb NOT NULL, vence timestamptz NOT NULL);
CREATE INDEX i_idas ON idas(vence);
