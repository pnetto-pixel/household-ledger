# Household Ledger 1.82.0 · Operação e rollback

Use o código de cada melhoria para desligá-la ou reativá-la sem alterar as outras opções. Os 19 controles começam ativos em [lib/features.js](lib/features.js). Eles valem para todos os usuários da implantação e só entram em vigor com um novo build e a publicação conjunta da interface e das APIs.

**O rollback de código preserva as gravações já realizadas.** Se alguém aceitou uma correção do Venmo, restaurou um arquivo ou apagou um lançamento, desligar a função mantém o resultado dessa ação. Para desfazer dados, use o procedimento separado de recuperação.

## Reverter uma funcionalidade

1. Confira se cada aparelho terminou de salvar e se não há conflitos ou revisões abertas. Antes de mexer na persistência ou no acesso, baixe uma cópia atual e confirme que consegue abri-la. Não limpe o armazenamento do navegador.
2. Em uma cópia de trabalho da versão em uso, escolha o código na tabela. Este exemplo desliga apenas os atalhos para o extrato.

```sh
node tools/feature.js
node tools/feature.js off F3
git diff -- lib/features.js
npm test
npm run build
```

3. Confira no diff que só o controle desejado mudou. Registre a alteração no Git e siga a regra de versão do projeto em [household-ledger.md](household-ledger.md). Para um novo PR, atualize pelo menos o patch no título e no cabeçalho de `src/App.jsx`. Publique interface e APIs da mesma revisão. Mantenha as variáveis do ambiente.
4. Feche e reabra a PWA e as abas depois da atualização. Confira a versão exibida, o login, a casa, o total do mês, os orçamentos, a fila e uma função que permaneceu ativa. Com F3 desligado, os cartões continuam mostrando os valores e F4 ainda abre os grupos da revisão mensal.
5. Para reativar, execute `node tools/feature.js on F3`, teste e publique de novo. Para um conjunto específico, use por exemplo `node tools/feature.js off F3 F4`. O comando só edita o arquivo de controles no disco. Os commits de implementação agrupam mudanças relacionadas, portanto prefira os controles para reverter um item isolado.

## Efeito de cada controle

| ID | Melhoria ativa | O que muda ao desligar |
|---|---|---|
| S1 | Saída sincronizada entre abas | Desliga a sincronização imediata. Com S3 ativo, a sessão ainda é revogada no servidor. Feche as outras abas. |
| S2 | Privacidade nos editores e aviso de exportação | Os editores podem mostrar valores com o olho fechado. Evite essa opção em telas compartilhadas. |
| S3 | Cookie de sessão e expiração por inatividade no servidor | Volta ao token local enviado por cabeçalho. Exige novo login na troca. A lista de acesso e o limite absoluto continuam valendo. |
| S4 | Respostas bancárias reduzidas | A sincronização pode voltar a transportar lançamentos completos, inclusive campos brutos. Não recupera campos já removidos da fila. |
| C1 | Retirada seletiva de pendências SimpleFin depois de salvar | Pausa a limpeza. O cron pode acumular itens já importados. A proteção contra exclusão de toda a fila permanece. Ao reativar, o próximo cron ou salvamento reconcilia os IDs. |
| C2 | Controle de versão das configurações e repetição de gravações | Volta ao fluxo sem verificação de versão. Termine as edições e evite salvar simultaneamente em dois aparelhos. |
| C3 | Recuperação das alterações locais por pessoa e casa | Volta ao formato anterior de rascunho. Resolva os conflitos em cada aparelho antes da mudança. Reative C3 no mesmo perfil e entre com a mesma conta para reler os rascunhos novos. |
| C4 | Horário e quantidade na prévia da cópia diária | Oculta os detalhes adicionais da prévia. A janela real de sete dias continua visível. |
| C5 | Backup criptografado e restauração revisada | Volta ao fluxo anterior de transações. Arquivos criptografados exigem C5 ativo para restauração. Guarde a senha. |
| D1 | Preservação da prévia de importação | A revisão pode reiniciar ao alternar de aba. Termine o lote antes de mudar. |
| D2 | Páginas de 100, seleção visível e revisão de incertezas | Volta à visualização limitada a 400 linhas. Confira o total selecionado antes de importar. |
| D3 | Alvos de toque, foco e legibilidade | Voltam controles compactos, mais rótulos e saída no topo. |
| D4 | Primeiro uso, estados vazios e layout em duas colunas | Volta à apresentação anterior da Home e de Trends. |
| F1 | Histórico de consultas e importações por provedor | Interrompe a gravação e a exibição do histórico. Até 20 eventos ficam no Redis por 30 dias desde a última gravação da lista. |
| F2 | Comparação e decisão sobre alterações Venmo | Volta ao aviso para revisão manual. Decisões já salvas permanecem. |
| F3 | Abrir os lançamentos de uma categoria, orçamento ou comerciante | Retira os atalhos nos cartões e mantém as demais formas de navegar. |
| F4 | Revisão do mês | Oculta pendências, desvios e recorrências sugeridas na Home. Nenhum mês fica bloqueado. |
| E1 | Indicadores operacionais e registro de gravações | Suspende as métricas adicionais. Os testes continuam disponíveis. |
| E2 | Mesma chave da casa no cron e no login | Volta a exigir `APP_PASSWORD` no cron. Se o ambiente usa apenas `HOUSEHOLD_ID`, mantenha E2 ativo. A separação dos módulos permanece. |

As opções controlam comportamentos. Correções comuns, como a proteção de cache das APIs, a redução de detalhes de erros, o bloqueio da remoção integral da fila e a exigência de uma lista de acesso, permanecem mesmo com todos os controles desligados.

## Antes da primeira publicação

- Configure **ALLOWED_EMAILS** com os endereços autorizados separados por vírgulas, somente no servidor. Sem essa lista, o login fica indisponível. Use o mesmo ID de cliente em `GOOGLE_CLIENT_ID` e `VITE_GOOGLE_CLIENT_ID`. Use HTTPS e a mesma origem para a interface e as APIs. Conte com um novo login na migração. Com S3 ativo, a sessão expira depois de 30 minutos de inatividade ou 30 dias no total.
- Preserve `REDIS_URL` e o valor usado para identificar a casa. `APP_PASSWORD` tem precedência sobre `HOUSEHOLD_ID`. Mudar essa origem pode abrir outra casa vazia. Se isso acontecer, interrompa as gravações, confira as variáveis e volte à configuração anterior antes de considerar uma restauração.
- Confira as configurações do cron e dos provedores em [CONSTRAINTS.md](CONSTRAINTS.md). Não coloque segredos em variáveis públicas. Valide primeiro com armazenamento isolado. Em um aparelho real, confira a atualização da PWA, o retorno após suspensão, a saída em duas abas, o uso com VoiceOver e uma recuperação offline.
- Rascunhos locais guardam as edições necessárias à recuperação no navegador, sem criptografia local. Oculte os valores na tela e proteja o perfil e o aparelho. A máscara visual não protege os dados em disco.

## Recuperar dados

1. Interrompa edições em outros aparelhos, sincronize os rascunhos e abra **Settings → Backup & restore**. Para voltar a uma cópia diária, escolha a data em **Settings → Daily snapshots** e prossiga no painel dessa cópia.
2. Com C5 ativo, use uma senha exclusiva de pelo menos 12 caracteres em **Download encrypted safety copy**. Guarde o arquivo fora do Redis e a senha separadamente. Não existe recuperação da senha. Selecione o arquivo recém-baixado para verificação antes de prosseguir.
3. Para restaurar outro arquivo, digite a senha dele e selecione-o. Para a cópia diária, use **Review selected snapshot**. Confira quantidade atual, itens ausentes, novos e possíveis duplicatas. A opção padrão acrescenta apenas itens novos. **Replace all transactions** substitui os lançamentos e pode remover itens mais recentes. A substituição das configurações exige um arquivo compatível e seleção explícita.
4. Confirme e espere a resposta. Em caso de 409, confira o que mudou, recarregue e faça uma nova cópia de segurança antes de repetir. Em caso de falha de rede, confira a versão no servidor antes de reenviar. Depois da atualização, compare totais, regras e orçamentos em ambos os aparelhos.

A exportação inclui lançamentos salvos, orçamentos, regras, contas e agrupamentos. Ficam de fora sessões, credenciais bancárias, a fila e rascunhos ainda locais. A cópia externa depende do download. O Redis tenta guardar a primeira cópia bem-sucedida das transações por dia UTC, com validade de sete dias. Pode haver dias sem cópia e edições posteriores no mesmo dia ficam de fora.

## Diagnóstico e testes

Em **Settings → Daily snapshots**, confira o tamanho do histórico, a última cópia e o uso de memória quando disponível. Os eventos `ledger.save` registram status HTTP, duração e bytes quando informados pelo cliente. Nenhum serviço externo de alertas é configurado por este código.

| Sinal | Resposta recomendada |
|---|---|
| Memória a partir de 80% ou erro 507 | Exporte os dados já salvos, preserve o rascunho e verifique a capacidade do Redis antes de retomar as gravações. Evite apagar o histórico para abrir espaço. |
| 409 recorrente | Pause as outras edições, revise os conflitos e confirme o resultado em um aparelho antes de retomar nos demais. |
| 503 durante a gravação | Preserve a edição, verifique a disponibilidade do serviço e tente de novo após a recuperação. |
| Falta de cópia após um dia UTC com gravações | Faça uma exportação manual, verifique erros de snapshot e confira a memória disponível. |
| PUT perto de 80% do limite de corpo da hospedagem ou latência crescente | Compare com as medições de 10 mil e 25 mil linhas sintéticas. Planeje gravações incrementais antes de atingir o limite. Os tempos locais não estimam a rede de produção. |

Use Node 20 compatível com o projeto e `npm ci`. Para os testes adicionais, use **apenas um Redis descartável local** em `127.0.0.1:16384` e um ambiente Python com Playwright e Chromium conforme [CI](.github/workflows/ci.yml).

```sh
npm test
npm run build
node tools/check-redis.js 16384
python tools/check-browser.py dist
python tools/check-rollback.py 16384
```

O último comando copia os arquivos necessários para um diretório temporário. Alterna um controle por vez, confere os demais, testa as APIs locais e verifica a volta ao arquivo original. Por fim desliga todos na cópia e executa testes, build e abertura das cinco abas em três larguras. Esse procedimento não publica o app.

## Voltar à versão inteira

Se os controles individuais forem insuficientes, selecione a implantação anterior conhecida na Vercel ou prepare outra árvore de trabalho no commit `03abd72` da v1.81.0. A tag local `ledger-before-1.82` aponta para esse commit.

```sh
git worktree add -b rollback/ledger-1.81 ../ledger-1.81 03abd72
```

Antes de voltar, conclua os rascunhos da v1.82, faça uma cópia verificada e pause as importações. A v1.81 não lê os backups criptografados nem os novos rascunhos e pode limpar a fila SimpleFin inteira durante uma importação. Preserve as variáveis da casa e o Redis. Voltar ao código anterior também retira proteções de sessão. Para recuperar uma cópia criptografada, republique a v1.82 com C5 ativo.
