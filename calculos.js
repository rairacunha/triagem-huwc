/*
 * Cálculos clínicos do app de triagem.
 * Fonte: POP.UNC.007 v1 (HUWC/EBSERH), Quadro 1 – NRS 2002 (Kondrup et al., 2003),
 * e as fórmulas que já existem na planilha do mapa diário.
 *
 * Regra geral: se falta dado, o resultado é "pendente" (nunca um erro/#DIV/0!).
 * Este arquivo não acessa tela nem rede, para poder ser testado sozinho (testes/calculos.test.js).
 */
(function (raiz) {
  "use strict";

  function numero(v) {
    if (v === null || v === undefined) return null;
    if (typeof v === "number") return isFinite(v) ? v : null;
    var s = String(v).trim().replace(",", ".");
    if (s === "" || isNaN(Number(s))) return null;
    return Number(s);
  }

  /** Altura em metros. Aceita "158" (cm) e converte para 1,58. */
  function alturaEmMetros(v) {
    var n = numero(v);
    if (n === null || n <= 0) return null;
    return n > 3 ? n / 100 : n;
  }

  function pendente(faltando) {
    return { valor: null, pendente: true, faltando: faltando || [] };
  }

  /** IMC = peso ÷ altura² (POP item 3.2). */
  function imc(peso, altura) {
    var p = numero(peso), a = alturaEmMetros(altura), falta = [];
    if (p === null || p <= 0) falta.push("peso");
    if (a === null) falta.push("altura");
    if (falta.length) return pendente(falta);
    return { valor: p / (a * a), pendente: false, faltando: [] };
  }

  /**
   * %PP pela fórmula que está na planilha (célula F s+3): (habitual − atual) × 100 ÷ atual.
   * Decisão da equipe: o protótipo segue a planilha. O POP divide pelo habitual (ver pendências).
   */
  function percPerdaPesoPlanilha(pesoHabitual, pesoAtual) {
    var h = numero(pesoHabitual), a = numero(pesoAtual), falta = [];
    if (h === null || h <= 0) falta.push("peso habitual");
    if (a === null || a <= 0) falta.push("peso atual");
    if (falta.length) return pendente(falta);
    return { valor: (h - a) * 100 / a, pendente: false, faltando: [] };
  }

  /** %PP pela fórmula do POP (item 3.3), só para exibir a comparação. */
  function percPerdaPesoPOP(pesoHabitual, pesoAtual) {
    var h = numero(pesoHabitual), a = numero(pesoAtual);
    if (h === null || h <= 0 || a === null || a <= 0) return pendente();
    return { valor: (h - a) * 100 / h, pendente: false, faltando: [] };
  }

  function lerData(iso) {
    if (!iso) return null;
    var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso));
    if (!m) return null;
    return new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  }

  function dataISO(d) {
    return d.toISOString().slice(0, 10);
  }

  function somarDias(iso, dias) {
    var d = lerData(iso);
    if (!d) return null;
    d.setUTCDate(d.getUTCDate() + dias);
    return dataISO(d);
  }

  /** Idade em anos completos na data de referência (padrão: hoje). */
  function idade(nascimentoISO, referenciaISO) {
    var n = lerData(nascimentoISO);
    var r = lerData(referenciaISO) || lerData(new Date().toISOString());
    if (!n || !r || n > r) return null;
    var anos = r.getUTCFullYear() - n.getUTCFullYear();
    var aindaNao = r.getUTCMonth() < n.getUTCMonth() ||
      (r.getUTCMonth() === n.getUTCMonth() && r.getUTCDate() < n.getUTCDate());
    return aindaNao ? anos - 1 : anos;
  }

  var PERGUNTAS_FASE1 = ["q1", "q2", "q3", "q4", "q5"];

  /**
   * NRS 2002.
   * entrada: { q1..q5: true/false/null, estado: 0-3|null, gravidade: 0-3|null, idade: número|null }
   * Fase 1: qualquer "sim" (inclusive cirurgia de grande porte, q5) abre a Fase 2.
   *         Todas "não" → sem risco, reavaliar semanalmente.
   * Fase 2: estado nutricional (0–3) + gravidade da doença (0–3) + 1 se idade ≥ 70.
   *         ≥ 3 → em risco; < 3 → sem risco.
   */
  function nrs2002(e) {
    e = e || {};
    var respondidas = PERGUNTAS_FASE1.filter(function (q) { return e[q] === true || e[q] === false; });
    var algumSim = PERGUNTAS_FASE1.some(function (q) { return e[q] === true; });
    var r = {
      fase2Necessaria: algumSim, status: "pendente", faltando: [],
      soma: null, pontoIdade: null, total: null, risco: null,
      resultado: null, escoreTexto: null, intervaloDias: null
    };

    if (!algumSim) {
      if (respondidas.length < PERGUNTAS_FASE1.length) {
        r.faltando = PERGUNTAS_FASE1.filter(function (q) { return respondidas.indexOf(q) < 0; });
        return r;
      }
      r.status = "fase1-negativa";
      r.risco = false;
      r.resultado = "Sem risco";
      r.total = 0;
      r.escoreTexto = "ESCORE 0"; // decisão da unidade: fase 1 toda "não" = escore 0
      r.intervaloDias = 7;
      return r;
    }

    var est = numero(e.estado), grav = numero(e.gravidade), id = numero(e.idade);
    if (est === null) r.faltando.push("estado");
    if (grav === null) r.faltando.push("gravidade");
    if (id === null) r.faltando.push("idade");
    if (r.faltando.length) return r;

    r.soma = est + grav;
    r.pontoIdade = id >= 70 ? 1 : 0;
    r.total = r.soma + r.pontoIdade;
    r.risco = r.total >= 3;
    r.resultado = r.risco ? "Risco" : "Sem risco";
    r.escoreTexto = "ESCORE " + r.total;
    r.intervaloDias = r.risco ? 2 : 7;
    r.status = "completo";
    return r;
  }

  /** Próxima reavaliação: em risco → +2 dias; sem risco → +7 dias, a partir da data da triagem. */
  function proximaReavaliacao(dataTriagemISO, resultadoNRS) {
    if (!resultadoNRS || resultadoNRS.intervaloDias === null) return null;
    return somarDias(dataTriagemISO, resultadoNRS.intervaloDias);
  }

  /** Sugestão (não automática) para a pergunta 1 da Fase 1. */
  function sugestaoQ1(valorIMC) {
    if (valorIMC === null || valorIMC === undefined) return null;
    return valorIMC < 20.5;
  }

  var PERGUNTAS_STRONGKIDS = ["sk1", "sk2", "sk3", "sk4"];
  /**
   * Pontos do STRONGkids. A pergunta 2 vale 2 pontos, como no instrumento original
   * (Hulst et al., 2010). O PDF da SBP (2017) escreve "1 ponto", mas a tabela dele vai até 5.
   * Decisão da equipe do projeto (ver docs/PENDENCIAS_LILIAN.md).
   */
  var PONTOS_STRONGKIDS = { sk1: 1, sk2: 2, sk3: 1, sk4: 1 };

  /**
   * STRONGkids (SBP, Documento Científico nº 1, 2017; 1 mês a 18 anos).
   * entrada: { sk1..sk4: true/false/null }
   * 0 = baixo · 1–3 = médio · 4–5 = alto.
   * Planilha: baixo → "Sem risco"; médio e alto → "Risco".
   * Reavaliação: baixo e médio → 7 dias (tabela da SBP); alto → 2 dias (regra da unidade).
   */
  function strongkids(e) {
    e = e || {};
    var faltando = PERGUNTAS_STRONGKIDS.filter(function (q) { return e[q] !== true && e[q] !== false; });
    var r = { instrumento: "strongkids", fase2Necessaria: false, status: "pendente", faltando: faltando,
      soma: null, pontoIdade: null, total: null, risco: null, nivel: null,
      resultado: null, escoreTexto: null, intervaloDias: null, intervencao: null };
    if (faltando.length) return r;
    r.total = PERGUNTAS_STRONGKIDS.reduce(function (t, q) { return t + (e[q] ? PONTOS_STRONGKIDS[q] : 0); }, 0);
    r.soma = r.total;
    r.nivel = r.total >= 4 ? "Alto" : r.total >= 1 ? "Médio" : "Baixo";
    r.risco = r.total >= 1;
    r.resultado = r.risco ? "Risco" : "Sem risco";
    r.escoreTexto = "STRONGKIDS " + r.total + " – " + r.nivel.toUpperCase();
    r.intervaloDias = r.nivel === "Alto" ? 2 : 7;
    r.intervencao = {
      Alto: ["Consultar médico e nutricionista para diagnóstico nutricional completo",
        "Orientação nutricional individualizada e seguimento",
        "Iniciar suplementação oral até conclusão do diagnóstico nutricional"],
      "Médio": ["Consultar médico para diagnóstico completo", "Considerar intervenção nutricional",
        "Checar peso 2x por semana", "Reavaliar risco após uma semana"],
      Baixo: ["Checar peso regularmente", "Reavaliar o risco em uma semana"]
    }[r.nivel];
    r.status = "completo";
    return r;
  }

  /**
   * Lista de visitas do dia, na ordem sugerida.
   * Entra: paciente do mapa sem triagem (ou com triagem incompleta) ou com reavaliação vencida/para hoje.
   * Ordem: 1º sem triagem (POP: triar em 24–72 h) · 2º em risco, maior escore primeiro · 3º sem risco.
   * Empates: mais dias de atraso primeiro, depois a ordem dos leitos.
   * Sai da lista: ao salvar a triagem de hoje, a reavaliação vai para +2/+7 dias.
   * blocos: [{ s, leito, campos: { prontuario, nome, triagem, escoreNRS, reavaliacao, visita, admissao } }]
   */
  function ordemVisitas(blocos, hojeISO) {
    var hoje = lerData(hojeISO);
    function dias(a, b) { return Math.round((a - b) / 864e5); }
    var lista = [];
    (blocos || []).forEach(function (b) {
      var c = b.campos || {};
      var temPaciente = (c.prontuario !== null && c.prontuario !== undefined && String(c.prontuario).trim() !== "") ||
        (c.nome !== null && c.nome !== undefined && String(c.nome).trim() !== "");
      if (!temPaciente) return;
      var m = /(\d+)/.exec(c.escoreNRS || "");
      var escore = m ? Number(m[1]) : null;
      var temResultado = c.triagem === "Risco" || c.triagem === "Sem risco";
      var semTriagem = !temResultado || escore === null;
      var reav = lerData(c.reavaliacao), atraso = reav ? dias(hoje, reav) : null;
      if (!semTriagem && (atraso === null || atraso < 0)) return; // reavaliação no futuro: fora da lista
      var motivo, grupo;
      if (semTriagem) {
        grupo = 0;
        var adm = lerData(c.admissao), internado = adm ? dias(hoje, adm) : null;
        motivo = (lerData(c.visita) ? "Triagem incompleta" : "Sem triagem") +
          (internado !== null && internado >= 0 ? " · internado há " + internado + (internado === 1 ? " dia" : " dias") : "");
      } else {
        grupo = c.triagem === "Risco" ? 1 : 2;
        motivo = atraso > 0 ? "Reavaliação atrasada há " + atraso + (atraso === 1 ? " dia" : " dias") : "Reavaliar hoje";
      }
      lista.push({ s: b.s, leito: b.leito, nome: c.nome, prontuario: c.prontuario, grupo: grupo, escore: escore,
        risco: grupo === 1, atraso: atraso, motivo: motivo, escoreTexto: c.escoreNRS || null });
    });
    lista.sort(function (a, b) {
      if (a.grupo !== b.grupo) return a.grupo - b.grupo;
      var ea = a.escore === null ? -1 : a.escore, eb = b.escore === null ? -1 : b.escore;
      if (ea !== eb) return eb - ea;
      var aa = a.atraso === null ? -1 : a.atraso, ab = b.atraso === null ? -1 : b.atraso;
      if (aa !== ab) return ab - aa;
      return a.s - b.s;
    });
    lista.forEach(function (v, i) { v.ordem = i + 1; });
    return lista;
  }

  /** Instrumentos de triagem disponíveis, escolhidos pela idade. */
  var TRIAGENS = {
    nrs2002: { id: "nrs2002", nome: "NRS 2002 (adultos e idosos)", curto: "NRS 2002", disponivel: true, idadeMinima: 18, calcular: nrs2002 },
    strongkids: { id: "strongkids", nome: "STRONGkids (crianças e adolescentes)", curto: "STRONGkids", disponivel: true, idadeMaxima: 17, calcular: strongkids }
  };

  function triagemParaIdade(anos) {
    if (anos === null || anos === undefined) return TRIAGENS.nrs2002;
    return anos < 18 ? TRIAGENS.strongkids : TRIAGENS.nrs2002;
  }

  var api = {
    ordemVisitas: ordemVisitas,
    strongkids: strongkids, PERGUNTAS_STRONGKIDS: PERGUNTAS_STRONGKIDS, PONTOS_STRONGKIDS: PONTOS_STRONGKIDS,
    numero: numero, alturaEmMetros: alturaEmMetros, imc: imc,
    percPerdaPesoPlanilha: percPerdaPesoPlanilha, percPerdaPesoPOP: percPerdaPesoPOP,
    idade: idade, somarDias: somarDias, nrs2002: nrs2002, proximaReavaliacao: proximaReavaliacao,
    sugestaoQ1: sugestaoQ1, TRIAGENS: TRIAGENS, triagemParaIdade: triagemParaIdade,
    PERGUNTAS_FASE1: PERGUNTAS_FASE1
  };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else raiz.Calculos = api;
})(this);
