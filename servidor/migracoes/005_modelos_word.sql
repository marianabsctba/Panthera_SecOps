-- Arquivo de cada modelo do Word. Nome, aplicação e grupos ficam em objetos, com o tipo 'modelo'.
CREATE TABLE modelos(sha256 text PRIMARY KEY, dados bytea NOT NULL);
ALTER TABLE modelos ALTER dados SET STORAGE EXTERNAL;
