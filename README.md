# Triagem Nutricional – demonstração online

Protótipo de app para a **triagem nutricional à beira-leito** (NRS 2002 para adultos e STRONGkids para crianças), que grava direto no mapa diário (planilha Excel), sem papel e sem redigitação.
Trabalho da disciplina *Métodos e Sistema de Trabalho*, Engenharia de Produção (UFC).

👉 **Abrir o app:** https://rairacunha.github.io/triagem-huwc/

> ⚠️ **Somente pacientes FICTÍCIOS.** Não digite dados reais de pacientes.
> Esta demonstração funciona inteira no seu navegador: os dados ficam **só no seu aparelho**
> e nada é enviado para a internet. Cada pessoa que abre o link tem a sua própria cópia.

## Como testar
1. Abra o link no celular. Para usar como aplicativo: menu do navegador → *Adicionar à tela inicial*.
2. Digite seu nome.
3. Busque um prontuário de teste:

| Prontuário | Paciente fictício | O que mostra |
|---|---|---|
| 1000001 | ANA TESTE PEREIRA | adulta com risco nutricional |
| 1000002 | BRUNO TESTE ALVES | sem risco (Fase 1 toda "Não") |
| 1000003 | CARLOS TESTE IDOSO | 70 anos ou mais (+1 ponto) |
| 1000004 | DORA TESTE SOUSA | dado faltando (IMC "pendente") |
| 1000005 | EDSON TESTE LIMA | peso estimado |
| 1000007 | GABRIEL TESTE CRIANCA | criança: STRONGkids |
| 1000006 | (não está no mapa) | vai para a aba Pendências |

**Botão ＋ (adicionar paciente):** os dados viriam do sistema do hospital (AGHU). Na demonstração, ele é **simulado** com 3 prontuários fictícios: **2000001** (adulta, 78 anos), **2000002** (adulto) e **2000003** (criança). Qualquer outro número cai em "não encontrado no sistema" e pede só o nome completo. Depois é só escolher o leito onde o paciente está.

4. Preencha as etapas e toque em **Salvar na planilha**.
5. Na tela inicial, **⬇ Baixar planilha** gera o `.xlsx` preenchido: abra no Excel e veja as abas *Nutri*, *Copa*, *Triagens NRS* e *Pendências*. **Recomeçar** volta ao início.

## Sobre o código
Explicação de cada arquivo `.js` e `.json`: **[COMO_FUNCIONA.md](COMO_FUNCIONA.md)**.

App web estático (HTML, CSS e JavaScript), sem servidor. A planilha é editada no próprio navegador com [JSZip](https://stuk.github.io/jszip/) (licença MIT, ver `JSZIP_LICENSE.md`), célula por célula, preservando fórmulas, formatação e listas suspensas.
