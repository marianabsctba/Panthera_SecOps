CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE TABLE config(chave text PRIMARY KEY, valor text NOT NULL);
INSERT INTO config VALUES ('v:meta','1'),('v:pessoas','1');
CREATE TABLE apps(ordem serial, id text PRIMARY KEY, meta jsonb NOT NULL);
-- Numeração (INC-1, INC-2…) por sequência: não trava quem cria ao mesmo tempo. Gravação desfeita pode pular um número.
CREATE FUNCTION numeracao() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
  IF TG_OP = 'INSERT' THEN EXECUTE format('CREATE SEQUENCE %I', 'cod_' || NEW.id); ELSE EXECUTE format('DROP SEQUENCE IF EXISTS %I', 'cod_' || OLD.id); END IF; RETURN NULL; END $$;
CREATE TRIGGER t_numeracao AFTER INSERT OR DELETE ON apps FOR EACH ROW EXECUTE FUNCTION numeracao();
CREATE TABLE objetos(tipo text, id text, dono bigint, dados jsonb NOT NULL, ordem serial, PRIMARY KEY(tipo,id));
CREATE TABLE usuarios(
  id bigserial PRIMARY KEY, login text NOT NULL, nome text NOT NULL, email text, senha text, externo text UNIQUE,
  ativo boolean NOT NULL DEFAULT true, grupos text[] NOT NULL DEFAULT '{}', falhas int NOT NULL DEFAULT 0, bloqueado_ate timestamptz,
  trocar boolean NOT NULL DEFAULT false, ultimo timestamptz, totp text, totp_passo bigint, recuperacao text[]);
CREATE UNIQUE INDEX u_login ON usuarios(lower(login));
CREATE TABLE sessoes(token text PRIMARY KEY, usuario bigint NOT NULL REFERENCES usuarios ON DELETE CASCADE, criada timestamptz NOT NULL, vista timestamptz NOT NULL, pendente boolean NOT NULL DEFAULT false);
CREATE INDEX i_sessoes ON sessoes(usuario);
CREATE TABLE tokens(id bigserial PRIMARY KEY, usuario bigint NOT NULL REFERENCES usuarios ON DELETE CASCADE, nome text NOT NULL, resumo text UNIQUE NOT NULL, criado timestamptz NOT NULL, vence timestamptz NOT NULL, usado timestamptz);

-- Registro de qualquer aplicação. leitores nulo: vale só o papel. leitores preenchido: permissão de registro.
CREATE TABLE registros(
  id bigserial PRIMARY KEY, app text NOT NULL, seq bigint NOT NULL, versao int NOT NULL, titulo text NOT NULL DEFAULT '', dados jsonb NOT NULL DEFAULT '{}',
  fluxo jsonb, tempos jsonb, erros jsonb, leitores text[], editores text[], busca text NOT NULL DEFAULT '', relogio boolean NOT NULL DEFAULT false,
  criado timestamptz NOT NULL, criado_por bigint NOT NULL, atualizado timestamptz NOT NULL, atualizado_por bigint NOT NULL, UNIQUE(app,seq));
CREATE INDEX i_reg_app ON registros(app, id DESC);
CREATE INDEX i_reg_criado ON registros(app, criado DESC);
CREATE INDEX i_reg_dados ON registros USING gin(dados jsonb_path_ops);
CREATE INDEX i_reg_status ON registros(app, (dados->'status'->>0));
CREATE INDEX i_reg_busca ON registros USING gin(busca gin_trgm_ops);
CREATE INDEX i_reg_relogio ON registros(id) WHERE relogio;
CREATE INDEX i_reg_fluxo ON registros(app, (fluxo->>'no')) WHERE fluxo->>'estado' = 'andamento';
CREATE TABLE vinculos(de bigint NOT NULL REFERENCES registros ON DELETE CASCADE, app text NOT NULL, campo text NOT NULL, para bigint NOT NULL REFERENCES registros ON DELETE CASCADE, PRIMARY KEY(de,campo,para));
CREATE INDEX i_vinculos ON vinculos(para, app, campo, de);
CREATE TABLE historico(id bigserial PRIMARY KEY, registro bigint NOT NULL REFERENCES registros ON DELETE CASCADE, quando timestamptz NOT NULL, usuario bigint NOT NULL, origem text, mudancas jsonb NOT NULL);
CREATE INDEX i_historico ON historico(registro, id DESC);
CREATE TABLE anexos(id text PRIMARY KEY, registro bigint NOT NULL REFERENCES registros ON DELETE CASCADE, campo text NOT NULL, nome text, tipo text, tamanho int, sha256 text, quando timestamptz, usuario bigint, conteudo bytea);
ALTER TABLE anexos ALTER conteudo SET STORAGE EXTERNAL;
CREATE INDEX i_anexos ON anexos(registro);
CREATE TABLE avisos(id bigserial PRIMARY KEY, usuario bigint NOT NULL REFERENCES usuarios ON DELETE CASCADE, quando timestamptz NOT NULL, assunto text, corpo text, registro bigint REFERENCES registros ON DELETE CASCADE, lido boolean NOT NULL DEFAULT false);
CREATE INDEX i_avisos ON avisos(usuario, quando DESC, id DESC);
CREATE INDEX i_avisos_novos ON avisos(usuario) WHERE NOT lido;
CREATE INDEX i_avisos_reg ON avisos(registro);
CREATE TABLE execucoes(id bigserial PRIMARY KEY, feed text, quando timestamptz, ms int, estado text, lidos int, criados int, atualizados int, falhas int, detalhe text);
CREATE INDEX i_execucoes ON execucoes(feed, id DESC);
CREATE TABLE auditoria(id bigserial PRIMARY KEY, quando text NOT NULL, usuario bigint, acao text NOT NULL, alvo text NOT NULL, detalhe text NOT NULL, elo text NOT NULL);
-- Quem usa o banco pela aplicação não apaga nem reescreve a trilha.
CREATE FUNCTION trilha_fixa() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'a trilha de auditoria não pode ser alterada'; END $$;
CREATE TRIGGER t_trilha BEFORE UPDATE OR DELETE ON auditoria FOR EACH ROW EXECUTE FUNCTION trilha_fixa();
CREATE TRIGGER t_trilha_t BEFORE TRUNCATE ON auditoria FOR EACH STATEMENT EXECUTE FUNCTION trilha_fixa();

-- Fila de tarefas: qualquer nó pega a próxima com SKIP LOCKED. A trava vence se o nó cair.
CREATE TABLE fila(id bigserial PRIMARY KEY, tipo text NOT NULL, dados jsonb NOT NULL DEFAULT '{}', chave text, estado text NOT NULL DEFAULT 'pendente', rodar_em timestamptz NOT NULL DEFAULT now(), trava_ate timestamptz, tentativas int NOT NULL DEFAULT 0, erro text, criada timestamptz NOT NULL DEFAULT now());
CREATE UNIQUE INDEX u_fila_chave ON fila(chave) WHERE estado = 'pendente' AND chave IS NOT NULL;
CREATE INDEX i_fila ON fila(rodar_em, id) WHERE estado IN ('pendente','rodando');
