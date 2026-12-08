# Arquitetura e situação da entrega

O servidor executa diretamente no Windows, por main.py, node scripts/server.mjs ou npm.cmd start. Node.js serve React e a API NestJS na mesma porta. PostgreSQL persiste os dados e pode ser o banco nativo local ou um servidor corporativo autorizado. Os clientes utilizam o navegador na rede interna.

## Domínios e integridade

- auth.ts, access.ts, account.ts e mfa.ts: Argon2id, sessões opacas, primeiro acesso, recuperação, CSRF, limites de tentativas, permissões, contexto de filial e autenticador TOTP. Os segredos MFA são criptografados e omitidos das consultas e da auditoria.
- A Torre de Controle reúne as consultas operacionais, viagens, documentos e prazos da filial SSA. Os serviços em `apps/api/src/ssa` atendem o portal.
- Os arquivos de migração preservam a estrutura e o histórico das instalações existentes.

## Implantação

Consulte o [manual operacional](OPERACAO.md) para as fontes de dados, a calibração e a homologação. O [guia de implantação](IMPLANTACAO.md) descreve a configuração do servidor.
