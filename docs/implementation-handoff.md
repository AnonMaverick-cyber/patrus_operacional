# Implementação modular

Leia DESIGN.md, design-contract.md, ARQUITETURA.md e os serviços SSA antes de alterar contratos.

1. Preservar auth/access/account, razão físico e migrations aplicadas. Novos domínios usam migrations aditivas e SQL parametrizado, sem db push.
2. Shell/navegação/busca em componentes de layout; preferências parciais no backend. Grupos e ações seguem permissões.
3. Torre: TanStack instalado, página de viagem, matriz e drawer reutilizam documentos e tratamentos existentes. Apenas páginas de dados chegam ao navegador.
4. Fontes: RELATÓRIO BENNER como fonte primária; cadastro auxiliar de lojas separado; distribuição sobre documentos atuais. Nunca carregar pivôs como documentos ou importar produção automaticamente.
5. Apisul: corrigir semântica de ETA/distância e isolar worker dos jobs locais. Nenhum seletor/endereço não observado será inventado; ativação e homologação externa dependem de URL/autorização/credenciais.
6. Reutilizar componentes existentes e logos locais; tipografia operacional >=12px, dark tokens, mobile sem compressão de tabela inteira. Nenhuma nova transmissão externa para mapas.
7. Provar primeiro a navegação, busca, drawer por célula, totais, preferências por usuário e fluxo físico existente. Executar build/API/Edge, inspeções IDE e registrar limitações reais.
