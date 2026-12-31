-- Onde cada feed de FTP, e-mail ou banco parou, e qual nó está lendo agora.
CREATE TABLE feed_estado(feed text PRIMARY KEY, dados jsonb NOT NULL DEFAULT '{}', ocupado timestamptz, vez bigint NOT NULL DEFAULT 0);
