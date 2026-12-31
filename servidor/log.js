/* Uma linha JSON por evento, pronta para o coletor de logs. Nunca leva senha, token nem conteúdo de registro. */
export const log = (nivel, msg, dados = {}) => { if (process.env.LOG !== 'nenhum') (nivel === 'erro' ? process.stderr : process.stdout).write(JSON.stringify({ quando: new Date().toISOString(), nivel, msg, ...dados }) + '\n'); };
