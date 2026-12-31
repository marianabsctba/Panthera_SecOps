-- Contas criadas e removidas pelo provedor da organização (SCIM 2.0).
ALTER TABLE usuarios ADD COLUMN scim text CHECK (scim IN ('ativo','removido')), ADD COLUMN scim_dados jsonb;
CREATE UNIQUE INDEX u_scim_nome ON usuarios(lower(scim_dados->>'userName')) WHERE scim='ativo';
CREATE INDEX i_scim_externo ON usuarios((scim_dados->>'externalId')) WHERE scim IS NOT NULL;
