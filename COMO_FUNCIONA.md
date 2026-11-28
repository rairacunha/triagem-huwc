# Como o código funciona

Guia rápido dos arquivos `.js` e `.json` deste repositório, para quem vai ler ou mexer no código.

## Como as peças se encaixam

```
index.html  →  carrega os scripts nesta ordem:
  calculos.js → sistema-simulado.js → jszip.min.js → dados-navegador.js → app.js
                                                          ↑ lê mapeamento.json e planilha-modelo.xlsx
```

- **`app.js`** é a "cara" do app, ou seja, as telas.
- **`calculos.js`** guarda as regras clínicas.
- **`dados-navegador.js`** é quem mexe na planilha.
- **`mapeamento.json`** diz em qual célula vai cada campo.

---

## `app.js`: as telas e o fluxo do app

É o maior arquivo e controla tudo o que aparece na tela:

- **Login:** `telaUsuario()`. A lista de usuários e a senha de demonstração ficam nas variáveis `USUARIOS` e `SENHA_DEMO`, no início dessa parte.
- **Mapa do dia:** `telaInicio()`, com a busca por prontuário, a lista de leitos com os selos Risco/Sem risco e o botão **+**. A aba **Visitas de hoje** é montada por `listaVisitas()`.
- **Adicionar paciente:** `telaAdicionar()`, que consulta o "sistema" e pede o nome e o leito.
- **Ficha do paciente:** `abrirPaciente()` e `renderPaciente()`, com as 6 etapas. O conteúdo de cada etapa fica no objeto `PASSO_RENDER` (identificação, peso e medidas, triagem, dieta, controles, revisar). O STRONGkids tem a função própria `passoStrongkids()`.
- **Cálculos ao vivo:** `recalcular()` chama o `calculos.js` sempre que algo muda e atualiza IMC, %PP, escore e data de reavaliação.
- **Salvar:** `salvar()` monta a lista do que mudou e manda para o `dados-navegador.js`.
- **Rascunho e fila:** guarda o que foi digitado no celular (`salvarRascunho()`) e reenvia depois o que não conseguiu gravar (`processarFila()`).
- **Conflito:** `resolverConflitos()` abre a janela "a planilha mudou enquanto você preenchia".
- **Datas:** `campoData()` cria o campo com máscara dd/mm/aaaa e o botão de calendário; `validarData()` confere a data.
- **Observações:** campos com `"semObservacao": true` no `mapeamento.json` ganham o botão "Sem observação"; `observacoesFaltando()` impede salvar enquanto alguma estiver vazia.
- **Evolução:** `telaEvolucao()` mostra o texto da aba de evolução do leito e o botão "Copiar texto para o AGHU" (`copiarTexto()`).

## `calculos.js`: as regras clínicas

Contas puras, sem tela e sem planilha. Por isso dá para testá-las sozinhas.

- `imc()`: peso ÷ altura². Aceita altura em cm (158 vira 1,58).
- `percPerdaPesoPlanilha()`: %PP pela fórmula da planilha.
- `idade()`: idade a partir da data de nascimento.
- `nrs2002()`: Fase 1 (qualquer "sim" abre a Fase 2), Fase 2 (estado + gravidade + 1 ponto se tiver 70 anos ou mais), resultado (3 ou mais é risco) e "ESCORE 0" quando a Fase 1 é toda "não".
- `strongkids()`: 4 perguntas, com a pergunta 2 valendo 2 pontos; resultado baixo, médio ou alto.
- `proximaReavaliacao()`: +2 dias para risco, +7 para sem risco.
- `triagemParaIdade()`: escolhe NRS 2002 (18 anos ou mais) ou STRONGkids (menos de 18).
- `ordemVisitas()`: monta a lista "Visitas de hoje" e a ordem (sem triagem → em risco por escore → sem risco; empate: mais atrasado, depois leito).

Quando falta um dado, essas funções devolvem **"pendente"** em vez de erro.

## `dados-navegador.js`: quem lê e grava a planilha

No GitHub Pages não existe servidor. Este arquivo abre a `planilha-modelo.xlsx` **dentro do navegador** e edita como o Excel faria:

- Lê as abas e as células (`lerAba()`).
- Grava **célula por célula** (`gravarCelulas()`), sempre mantendo o estilo da célula. Se a célula tiver fórmula, ele **recusa** a gravação.
- Cria e preenche as abas **Triagens NRS** e **Pendências** (`acrescentarLinha()`).
- Monta o texto da evolução (`evolucao()`): acha a aba (951…977) do leito, troca cada `=Nutri!X` pelo valor atual e calcula IMC e %PP.
- Guarda a planilha no próprio celular (`persistir()`), gera o arquivo do botão **⬇ Baixar planilha** (`baixarPlanilha()`) e volta ao início com **Recomeçar** (`recomecar()`).

Ele oferece ao `app.js` sempre as mesmas funções: `arquivos`, `mapa`, `salvar`, `pendencia` e `buscarNoSistemaHospitalar`. A versão do notebook usa outro arquivo (`dados.js`, que fala com um servidor Python), e a versão real vai usar um que fale com o Microsoft 365. **Só esta peça muda**; as telas continuam iguais.

## `sistema-simulado.js`: o "AGHU de mentira"

Faz o papel do sistema do hospital na demonstração. Tem 3 pacientes fictícios (prontuários **2000001**, **2000002** e **2000003**) com nome, nascimento, sexo, leito e diagnóstico, e espera 0,4 s para parecer uma consulta de verdade. Quando a TI liberar o AGHU, **este arquivo sai** e a busca passa a consultar o sistema real.

## `jszip.min.js`: biblioteca de terceiros

Um arquivo `.xlsx` é, por dentro, um **ZIP cheio de arquivos XML**. Esta biblioteca pública e gratuita (JSZip, licença MIT, em `JSZIP_LICENSE.md`) abre e fecha esse ZIP no navegador. **Não é código nosso: não precisa mexer nele.** O "min" quer dizer que ele foi comprimido para carregar mais rápido, por isso parece ilegível.

## `sw.js`: funcionamento sem internet

É o *service worker*. Na primeira visita, ele guarda no celular uma cópia das telas do app, para que o app abra mesmo sem rede. A variável `VERSAO` no topo precisa mudar a cada atualização do site. É ela que avisa o celular para trocar a cópia antiga pela nova.

---

## `mapeamento.json`: o "mapa do tesouro" da planilha

Diz em **qual célula** da aba Nutri vai cada campo. Cada leito ocupa um bloco de 10 linhas, e o arquivo guarda:

- **`blocos`:** a linha onde começa cada leito (10, 20, 30…).
- **`campos`:** um item por campo do app, com a posição dentro do bloco, a coluna, o tipo e de onde vêm as opções. Exemplo:

  ```json
  { "key": "peso", "rotulo": "Peso atual (kg)", "linha": 1, "coluna": "E", "tipo": "numero" }
  ```

  Isso quer dizer: o peso vai na coluna **E**, uma linha abaixo do início do bloco (no leito que começa na linha 10, é a célula **E11**). Também marca o que é obrigatório, o que vai para a copa (`"copa": true`) e o que fica fora da tela (`"oculto": true`, como o Diagnóstico).
- **`listas`:** de onde vêm as opções das listas suspensas (intervalos da aba `Lista`).
- **`formulas`:** células de fórmula (IMC, %PP), que o app **nunca** sobrescreve.
- **`camposSoNoApp`:** o que não tem célula na Nutri (data de nascimento, sexo, como o peso foi obtido) e vai só para a aba Triagens NRS.

Se a planilha mudar de layout, basta corrigir este arquivo, sem mexer no código.

## `manifest.webmanifest`: a "carteirinha" do app (também é JSON)

Nome do app, ícone e cores (o azul `#154D7F` do HUWC). É o que permite **"Adicionar à tela inicial"** e abrir em tela cheia, como um aplicativo.

---

## Onde mexer para cada mudança comum

| Quero mudar… | Arquivo |
|---|---|
| Usuários ou senha do login | `app.js` → `USUARIOS` e `SENHA_DEMO` |
| Textos e etapas das telas | `app.js` → `PASSO_RENDER` |
| Regra de pontuação ou de reavaliação | `calculos.js` |
| Em qual célula um campo é gravado | `mapeamento.json` |
| Cores e tamanhos | `estilos.css` (variáveis no topo: `--azul`, `--vermelho-huwc`) |
| Pacientes do "sistema" simulado | `sistema-simulado.js` |

> **Atenção:** este repositório tem a **versão já montada** do site. O projeto completo (servidor do notebook, testes automáticos e o script `web/montar_site.py`, que gera esta pasta) fica fora daqui. Edições feitas direto neste repositório funcionam, mas são sobrescritas na próxima vez que o site for montado. Combine com quem cuida do projeto completo antes de editar.
