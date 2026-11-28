/*
 * Telas do app de triagem nutricional (protótipo).
 * Fluxo: mapa do dia → busca por prontuário (ou nome) → triagem em passos → salvar na planilha.
 * Tudo o que é digitado fica salvo no celular (rascunho) até a planilha confirmar a gravação.
 */
(function () {
  "use strict";
  var C = window.Calculos;

  // ------------------------------------------------------------------ utilidades
  function $(sel) { return document.querySelector(sel); }
  function h(tag, attrs) {
    var e = document.createElement(tag);
    if (attrs) Object.keys(attrs).forEach(function (k) {
      var v = attrs[k];
      if (v === null || v === undefined || v === false) return;
      if (k === "class") e.className = v;
      else if (k === "texto") e.textContent = v;
      else if (k.slice(0, 2) === "on") e.addEventListener(k.slice(2), v);
      else e.setAttribute(k, v === true ? "" : v);
    });
    for (var i = 2; i < arguments.length; i++) anexar(e, arguments[i]);
    return e;
  }
  function anexar(pai, filho) {
    if (filho === null || filho === undefined || filho === false) return;
    if (Array.isArray(filho)) { filho.forEach(function (f) { anexar(pai, f); }); return; }
    pai.appendChild(typeof filho === "string" || typeof filho === "number" ? document.createTextNode(String(filho)) : filho);
  }
  var LS = {
    ler: function (k, padrao) { try { var v = localStorage.getItem(k); return v === null ? padrao : JSON.parse(v); } catch (e) { return padrao; } },
    gravar: function (k, v) { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { return false; } },
    apagar: function (k) { try { localStorage.removeItem(k); } catch (e) { /* sem armazenamento */ } }
  };
  function hojeISO() {
    var d = new Date(); d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
    return d.toISOString().slice(0, 10);
  }
  function dataBR(iso) {
    if (!iso) return "—";
    var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
    return m ? m[3] + "/" + m[2] + "/" + m[1] : String(iso);
  }
  function num1(v, casas) {
    return v === null || v === undefined ? "—" : Number(v).toLocaleString("pt-BR", { minimumFractionDigits: casas === undefined ? 1 : casas, maximumFractionDigits: casas === undefined ? 1 : casas });
  }
  function soDigitos(s) { return String(s === null || s === undefined ? "" : s).replace(/\D/g, ""); }
  function nomeNorm(s) {
    return String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/\s+/g, " ").trim().toUpperCase();
  }
  function vazio(v) { return v === null || v === undefined || (typeof v === "string" && v.trim() === ""); }
  function iguais(a, b) {
    if (vazio(a) && vazio(b)) return true;
    var na = C.numero(a), nb = C.numero(b);
    if (na !== null && nb !== null && typeof a !== "boolean") return Math.abs(na - nb) < 1e-9;
    return String(a).trim() === String(b).trim();
  }
  function copia(o) { return JSON.parse(JSON.stringify(o || {})); }
  function opcaoEquivalente(valor, opcoes) {
    if (vazio(valor)) return null;
    var alvo = String(valor).trim().replace(/:$/, "").toLowerCase();
    return (opcoes || []).find(function (o) { return o.trim().replace(/:$/, "").toLowerCase() === alvo; }) || null;
  }
  var tToast;
  function toast(msg, ms) {
    var t = $("#toast"); t.textContent = msg; t.classList.add("visivel");
    clearTimeout(tToast); tToast = setTimeout(function () { t.classList.remove("visivel"); }, ms || 3200);
  }

  // ------------------------------------------------------------------ estado
  var CFG = null;            // mapeamento.json
  var CAMPOS = {};           // key -> config (planilha + só no app)
  var E = { arquivo: null, mapa: null, offline: false, tela: "inicio", p: null };

  var TEXTOS_FASE1 = {
    q1: "1. Apresenta IMC < 20,5?",
    q2: "2. Houve perda de peso nos últimos três meses?",
    q3: "3. Houve redução na ingestão alimentar na última semana?",
    q4: "4. Portador de doença grave, mau estado geral ou em UTI?",
    q5: "Foi iniciada (ou será feita) cirurgia de grande porte?"
  };
  var ESCALA_ESTADO = [
    ["Ausente", "Estado nutricional normal"],
    ["Leve", "Perda de peso > 5% em três meses ou ingestão alimentar de 50% a 75% das necessidades calóricas na última semana"],
    ["Moderado", "Perda de peso > 5% em dois meses ou IMC entre 18,5 e 20,5 + queda do estado geral ou ingestão alimentar de 25 a 60% das necessidades calóricas na última semana"],
    ["Grave", "Perda de peso > 5% em um mês (> 15% em três meses) ou IMC < 18,5 + queda do estado geral ou ingestão alimentar de 0% a 25% das necessidades calóricas na última semana"]
  ];
  var ESCALA_GRAVIDADE = [
    ["Ausente", "Necessidades nutricionais normais"],
    ["Leve", "Fratura do quadril, pacientes crônicos, em particular com complicações agudas, cirrose, DPOC, hemodiálise crônica, diabetes e câncer"],
    ["Moderado", "Cirurgia abdominal de grande porte, fraturas, pneumonia grave, leucemia e linfomas"],
    ["Grave", "Transplante de medula óssea, pacientes em cuidado intensivo (APACHE > 10)"]
  ];
  var PASSOS = [
    { id: "identificacao", nome: "Identificação" },
    { id: "antropometria", nome: "Peso e medidas" },
    { id: "nrs", nome: "Triagem de risco" },
    { id: "dieta", nome: "Dieta e copa" },
    { id: "controles", nome: "Controles" },
    { id: "revisar", nome: "Revisar e salvar" }
  ];
  var METODO_PARA_TIPO = {
    "Balança (paciente foi até ela)": "Peso Aferido", "Balança levada ao leito": "Peso Aferido",
    "Estimado": "Peso Estimado", "Referido pelo paciente/acompanhante": "Peso Referido"
  };

  // ------------------------------------------------------------------ início
  async function iniciar() {
    if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(function () {});
    try {
      CFG = await (await fetch("mapeamento.json")).json();
      LS.gravar("cfg", CFG);
    } catch (e) { CFG = LS.ler("cfg", null); }
    if (!CFG) { $("#tela").textContent = "Não foi possível abrir o app. Verifique a conexão e tente de novo."; return; }
    CFG.campos.concat(CFG.camposSoNoApp).forEach(function (c) { CAMPOS[c.key] = c; });

    window.addEventListener("online", function () { atualizarStatus(); processarFila(); });
    window.addEventListener("offline", atualizarStatus);
    $("#topo-status").addEventListener("click", mostrarFila);
    setInterval(processarFila, 20000);
    setInterval(verificarMudancasNaPlanilha, 45000);
    document.addEventListener("visibilitychange", function () { if (!document.hidden) verificarMudancasNaPlanilha(); });

    if (!LS.ler("usuario")) return telaUsuario();
    await carregarArquivos();
    telaInicio();
    processarFila();
  }

  // ------------------------------------------------------------------ login (DEMONSTRAÇÃO)
  // Protótipo: a senha fica no próprio código e não protege nada de verdade.
  // Na versão real, o login é a conta institucional da EBSERH (Microsoft 365).
  var USUARIOS = { priscila: "Priscila" };
  var SENHA_DEMO = "1234";

  function telaUsuario() {
    E.tela = "login";
    document.body.classList.add("no-login");
    var usuario = h("input", { id: "login-usuario", type: "text", autocomplete: "username", autocapitalize: "none", spellcheck: "false", placeholder: "Ex.: priscila" });
    var senha = h("input", { id: "login-senha", type: "password", autocomplete: "current-password", placeholder: "Senha" });
    var erro = h("div", { class: "aviso risco", role: "alert", style: "display:none" });
    [usuario, senha].forEach(function (c) { c.addEventListener("input", function () { erro.style.display = "none"; }); });
    async function entrar(ev) {
      if (ev) ev.preventDefault();
      var u = usuario.value.trim(), chave = u.toLowerCase();
      if (!u) { usuario.focus(); return; }
      if (senha.value !== SENHA_DEMO) {
        erro.textContent = "Usuário ou senha incorretos. Na demonstração, a senha é " + SENHA_DEMO + ".";
        erro.style.display = "block"; senha.value = ""; senha.focus(); return;
      }
      var nome = USUARIOS[chave] || u.replace(/\s+/g, " ").replace(/(^|\s)\S/g, function (l) { return l.toUpperCase(); });
      LS.gravar("usuario", nome);
      LS.gravar("login", { usuario: chave, nome: nome, em: new Date().toISOString() });
      document.body.classList.remove("no-login");
      await carregarArquivos(); telaInicio(); processarFila();
      toast("Bem-vinda, " + nome + "!");
    }
    trocarTela(h("div", { class: "login" },
      h("img", { class: "login-logo", src: "icones/logo-huwc.png", alt: "Hospital Universitário Walter Cantídio – UFC" }),
      h("h1", null, "Triagem Nutricional"),
      h("p", { class: "mudo", style: "margin-top:-6px" }, "Unidade de Nutrição"),
      h("form", { class: "cartao login-form", onsubmit: entrar },
        h("label", { for: "login-usuario" }, "Usuário"), usuario,
        h("label", { for: "login-senha" }, "Senha"), senha,
        erro,
        h("button", { class: "botao largo", type: "submit", id: "botao-entrar" }, "Entrar")),
      h("div", { class: "aviso info login-demo" },
        h("b", null, "Acesso de demonstração"), h("br"),
        "Usuária cadastrada: ", h("b", null, "priscila"), " · senha ", h("b", null, SENHA_DEMO), h("br"),
        "Outras pessoas: digite seu nome com a mesma senha. Seu nome vai junto com cada triagem gravada."),
      h("p", { class: "dica", style: "text-align:center" }, "Protótipo acadêmico. Na versão real, o acesso será pelo login institucional da EBSERH.")));
    usuario.focus();
  }

  function sair() {
    LS.apagar("usuario"); LS.apagar("login");
    E.p = null;
    telaUsuario();
  }

  async function carregarArquivos() {
    try {
      var r = await Dados.arquivos();
      E.arquivos = r.arquivos;
      LS.gravar("arquivos", r.arquivos);
      var escolhido = LS.ler("arquivoEscolhido");
      E.arquivo = (escolhido && r.arquivos.some(function (a) { return a.arquivo === escolhido.arquivo && escolhido.dia === hojeISO(); })) ? escolhido.arquivo : r.padrao;
    } catch (e) {
      E.arquivos = LS.ler("arquivos", []);
      E.arquivo = (LS.ler("arquivoEscolhido") || {}).arquivo || (E.arquivos[0] || {}).arquivo;
    }
    if (E.arquivo) await carregarMapa();
  }

  async function carregarMapa(silencioso) {
    try {
      E.mapa = await Dados.mapa(E.arquivo);
      E.offline = false;
      LS.gravar("mapa:" + E.arquivo, E.mapa);
    } catch (e) {
      if (e instanceof ErroRede) {
        E.offline = true;
        E.mapa = E.mapa || LS.ler("mapa:" + E.arquivo, null);
        if (!silencioso) toast("Sem conexão: mostrando a última versão do mapa salva no celular.");
      } else if (!silencioso) toast(e.message);
    }
    atualizarTopo();
  }

  function atualizarTopo() {
    var m = E.mapa;
    $("#topo-clinica").textContent = m ? "Triagem · " + (m.clinica || "Mapa") : "Triagem Nutricional";
    $("#topo-data").textContent = m ? "Mapa de " + dataBR(m.dataMapa) + (E.offline ? " (offline)" : "") : "";
    atualizarStatus();
  }

  function atualizarStatus() {
    var b = $("#topo-status"), fila = LS.ler("fila", []);
    b.className = "status";
    if (fila.length) { b.classList.add("fila"); b.textContent = "⏳ " + fila.length + " a enviar"; }
    else if (!navigator.onLine || E.offline) { b.classList.add("offline"); b.textContent = "Offline"; }
    else b.textContent = "✓ Conectado";
  }

  function trocarTela(conteudo, barra) {
    var t = $("#tela"); t.innerHTML = ""; anexar(t, conteudo);
    var antiga = document.querySelector(".barra"); if (antiga) antiga.remove();
    if (barra) document.body.appendChild(barra);
  }

  // ------------------------------------------------------------------ tela: mapa do dia
  function telaInicio() {
    E.tela = "inicio"; E.p = null;
    var m = E.mapa;
    if (!m) {
      trocarTela(h("div", null, h("h1", { texto: "Sem mapa disponível" }),
        h("p", { class: "mudo", texto: "Não encontrei a planilha do dia e não há cópia salva no celular. Confira se o servidor da demonstração está ligado." }),
        h("button", { class: "botao", type: "button", onclick: async function () { await carregarArquivos(); telaInicio(); } }, "Tentar de novo")));
      return;
    }
    var entrada = h("input", { id: "busca-prontuario", type: "search", inputmode: "numeric", autocomplete: "off", placeholder: "Nº do prontuário", "aria-label": "Número do prontuário" });
    var form = h("form", { class: "busca", onsubmit: function (ev) { ev.preventDefault(); buscar(entrada.value); } },
      entrada, h("button", { class: "botao", type: "submit" }, "Buscar"));

    var fila = LS.ler("fila", []);
    var conflitos = fila.filter(function (f) { return f.status === "conflito"; });
    var seletor = (E.arquivos || []).length > 1 ? h("select", { "aria-label": "Mapa do dia", onchange: async function (ev) {
      E.arquivo = ev.target.value; LS.gravar("arquivoEscolhido", { arquivo: E.arquivo, dia: hojeISO() });
      await carregarMapa(); telaInicio();
    } }, E.arquivos.map(function (a) {
      return h("option", { value: a.arquivo, selected: a.arquivo === E.arquivo }, a.arquivo + (a.data === hojeISO() ? " (hoje)" : ""));
    })) : null;

    var aguardando = {};
    fila.forEach(function (f) { if (f.s) aguardando[f.s] = true; });
    var visitas = C.ordemVisitas(m.blocos, hojeISO());
    var aba = LS.ler("abaInicio", "mapa");

    var leitos = m.blocos.map(function (b) {
      var c = b.campos, ocupado = !vazio(c.prontuario) || !vazio(c.nome);
      var selos = [];
      if (aguardando[b.s]) selos.push(h("span", { class: "selo alerta" }, "⏳ a enviar"));
      else if (c.triagem === "Risco") selos.push(h("span", { class: "selo risco" }, "Risco"));
      else if (c.triagem === "Sem risco") selos.push(h("span", { class: "selo ok" }, "Sem risco"));
      else if (ocupado) selos.push(h("span", { class: "selo neutro" }, "Sem triagem"));
      var info = [];
      if (!vazio(c.prontuario)) info.push("Pront. " + c.prontuario);
      if (c.reavaliacao) {
        var atras = c.reavaliacao < hojeISO(), hoje = c.reavaliacao === hojeISO();
        info.push((atras ? "⚠ reavaliação atrasada " : hoje ? "Reavaliar HOJE " : "Reaval. ") + dataBR(c.reavaliacao));
      }
      return h("button", { class: "leito" + (ocupado ? "" : " vazio"), type: "button", disabled: !ocupado,
        onclick: ocupado ? function () { abrirPaciente(b); } : null },
        h("span", { class: "leito-num" }, b.leito),
        h("span", { style: "min-width:0" },
          h("span", { class: "leito-nome" }, ocupado ? (c.nome || "(sem nome na planilha)") : "Sem paciente no mapa"),
          info.length ? h("span", { class: "leito-info", style: "display:block" }, info.join(" · ")) : null),
        h("span", null, selos));
    });

    trocarTela(h("div", null,
      seletor,
      m.bloqueio ? h("div", { class: "aviso alerta" }, "🔒 " + m.bloqueio) : null,
      conflitos.length ? h("div", { class: "aviso risco" }, conflitos.length + " triagem(ns) precisam de decisão porque a planilha foi alterada por outra pessoa. ",
        h("button", { class: "link", type: "button", onclick: mostrarFila }, "Resolver agora")) : null,
      abasInicio(visitas),
      aba === "visitas" ? listaVisitas(visitas) : [
        h("h1", { texto: "Buscar paciente" }),
        form,
        h("p", { class: "dica" }, "Paciente que ainda não está no mapa? Toque em “+ Adicionar paciente”: os dados vêm do sistema do hospital e você escolhe o leito."),
        h("h2", null, "Mapa do dia ", botaoAtualizar()),
        h("div", { class: "leitos" }, leitos)],
      h("button", { class: "fab", type: "button", id: "botao-adicionar", "aria-label": "Adicionar paciente", title: "Adicionar paciente",
        onclick: function () { telaAdicionar(); } }, h("span", { "aria-hidden": "true" }, "+"), h("span", { class: "fab-texto" }, "Adicionar paciente")),
      Dados.baixarPlanilha ? h("div", { class: "cartao", style: "margin-top:16px" },
        h("b", null, "Planilha da demonstração"),
        h("p", { class: "mudo", style: "margin:6px 0 10px" }, "Tudo o que você grava fica numa cópia da planilha neste aparelho. Baixe para abrir no Excel e conferir as abas Nutri, Copa, Triagens NRS e Pendências."),
        h("div", { class: "busca" },
          h("button", { class: "botao", type: "button", id: "baixar-planilha", onclick: async function () { var n = await Dados.baixarPlanilha(); toast("Baixando " + n); } }, "⬇ Baixar planilha"),
          h("button", { class: "botao secundario", type: "button", onclick: async function () {
            if (!window.confirm("Apagar as triagens desta demonstração e voltar aos 6 pacientes sem triagem?")) return;
            await Dados.recomecar(); await carregarArquivos(); telaInicio(); toast("Demonstração reiniciada.");
          } }, "Recomeçar"))) : null,
      h("p", { class: "mudo", style: "margin-top:16px" }, "Pendências registradas neste mapa: " + (m.pendencias || 0) + ". Conectada como: " + LS.ler("usuario") + " · ",
        h("button", { class: "link", type: "button", onclick: sair }, "Sair"))
    ));
  }

  function botaoAtualizar() {
    return h("button", { class: "link", type: "button", onclick: async function () {
      await carregarMapa(); if (E.tela === "inicio") telaInicio(); toast("Mapa atualizado com a planilha.");
    } }, "↻ Atualizar");
  }

  function abasInicio(visitas) {
    var aba = LS.ler("abaInicio", "mapa");
    function botao(id, texto) {
      return h("button", { class: "aba-inicio" + (aba === id ? " atual" : ""), type: "button", id: "aba-" + id, role: "tab",
        "aria-selected": String(aba === id), onclick: function () { LS.gravar("abaInicio", id); telaInicio(); window.scrollTo(0, 0); } }, texto);
    }
    return h("div", { class: "abas-inicio", role: "tablist" },
      botao("mapa", "Mapa do dia"),
      botao("visitas", ["Visitas de hoje ", h("span", { class: "contador" + (visitas.length ? "" : " zero") }, String(visitas.length))]));
  }

  /** Visitas do dia, na ordem sugerida (ver Calculos.ordemVisitas). */
  function listaVisitas(visitas) {
    var cab = [h("h1", { style: "margin-bottom:4px" }, "Visitas de hoje"),
      h("p", { class: "dica", style: "margin-top:0" }, "Ordem sugerida: 1º sem triagem (prazo de 24–72 h) · 2º em risco, maior escore primeiro · 3º sem risco. Ao salvar a triagem de hoje, o paciente sai da lista. ", botaoAtualizar())];
    if (!visitas.length) return [cab, h("div", { class: "aviso ok", id: "visitas-vazia" }, "✓ Nenhuma visita pendente hoje. Todos os pacientes do mapa estão em dia.")];
    return [cab, h("ol", { class: "visitas", id: "lista-visitas" }, visitas.map(function (v) {
      var b = E.mapa.blocos.find(function (x) { return x.s === v.s; });
      var selo = v.grupo === 0 ? h("span", { class: "selo alerta" }, /^Triagem incompleta/.test(v.motivo) ? "Incompleta" : "Sem triagem")
        : h("span", { class: "selo " + (v.risco ? "risco" : "ok") }, (v.risco ? "Risco" : "Sem risco") + (v.escoreTexto ? " · " + v.escoreTexto.replace(/^ESCORE /, "escore ").replace(/^STRONGKIDS /, "SK ") : ""));
      return h("li", null, h("button", { class: "visita" + (v.risco ? " visita-risco" : ""), type: "button", onclick: function () { abrirPaciente(b); } },
        h("span", { class: "visita-ordem", "aria-label": "Ordem " + v.ordem }, String(v.ordem)),
        h("span", { class: "visita-info" },
          h("span", { class: "visita-nome" }, v.nome || "(sem nome)"),
          h("span", { class: "leito-info" }, "Leito " + v.leito + (v.prontuario ? " · Pront. " + v.prontuario : "")),
          h("span", { class: "visita-motivo" + (v.atraso > 0 ? " atrasada" : "") }, v.motivo)),
        selo));
    }))];
  }

  function buscar(texto) {
    var pront = soDigitos(texto);
    if (!pront) { toast("Digite o número do prontuário."); return; }
    var b = E.mapa.blocos.find(function (x) { return soDigitos(x.campos.prontuario) === pront; });
    if (b) return abrirPaciente(b);
    telaNaoEncontrado(pront);
  }

  function telaNaoEncontrado(pront) {
    E.tela = "naoEncontrado";
    var nome = h("input", { id: "busca-nome", autocomplete: "off", placeholder: "Nome completo do paciente", autocapitalize: "characters" });
    var resultado = h("div");
    function procurar() {
      resultado.innerHTML = "";
      var alvo = nomeNorm(nome.value);
      if (alvo.split(" ").length < 2) { toast("Digite o nome completo (nome e sobrenome)."); return; }
      var b = E.mapa.blocos.find(function (x) { return nomeNorm(x.campos.nome) === alvo; });
      if (b) {
        anexar(resultado, h("div", { class: "cartao" },
          h("p", null, h("b", null, "Encontrado pelo nome no leito " + b.leito)),
          h("p", { class: "mudo" }, "Prontuário na planilha: " + (b.campos.prontuario || "(vazio)") + ". " +
            (vazio(b.campos.prontuario) ? "Ao salvar, o prontuário " + pront + " será gravado neste leito." :
              "⚠ É diferente do digitado (" + pront + "). Confira antes de continuar.")),
          h("button", { class: "botao largo", type: "button", onclick: function () { abrirPaciente(b, { prontuarioDigitado: pront }); } }, "Abrir este paciente")));
      } else {
        anexar(resultado, h("div", { class: "aviso alerta" },
          h("p", { style: "margin-top:0" }, h("b", null, "Também não encontrei pelo nome.")),
          h("p", null, "A triagem completa será gravada na aba Pendências da planilha, sem mexer nos leitos. Depois alguém da equipe encaixa o paciente no mapa."),
          h("button", { class: "botao largo", type: "button", onclick: function () {
            abrirPaciente(null, { pendencia: true, prontuarioDigitado: pront, nomeDigitado: nome.value.trim().toUpperCase() });
          } }, "Fazer triagem e registrar em Pendências")));
      }
    }
    var externo = h("div", { class: "cartao" },
      h("p", { style: "margin-top:0" }, "Paciente novo? Adicione pelo prontuário: os dados vêm do sistema do hospital e você escolhe o leito."),
      h("button", { class: "botao largo", type: "button", onclick: function () { telaAdicionar(pront); } }, "+ Adicionar este paciente"));
    trocarTela(h("div", null,
      h("button", { class: "link", type: "button", onclick: telaInicio }, "← Voltar ao mapa"),
      h("h1", null, "Prontuário " + pront + " não está no mapa de hoje"),
      externo,
      h("p", { class: "mudo" }, "Ou, se ele já estiver no mapa com outro prontuário, procure pelo nome completo:"),
      h("form", { onsubmit: function (ev) { ev.preventDefault(); procurar(); } }, nome, h("p", null),
        h("button", { class: "botao largo", type: "submit" }, "Buscar pelo nome")),
      resultado));
    nome.focus();
  }

  // ------------------------------------------------------------------ adicionar paciente (botão +)
  function telaAdicionar(prontInicial) {
    E.tela = "adicionar";
    var dados = null; // paciente escolhido: { prontuario, nome, ..., origem }
    var pront = h("input", { id: "add-prontuario", type: "search", inputmode: "numeric", autocomplete: "off", placeholder: "Nº do prontuário", value: prontInicial || "" });
    var area = h("div");

    function opcoesLeito(sugerido) {
      return E.mapa.blocos.map(function (b) {
        var ocupado = !vazio(b.campos.prontuario) || !vazio(b.campos.nome);
        return h("option", { value: String(b.s), selected: sugerido && b.leito === sugerido },
          b.leito + (ocupado ? " – ocupado: " + (b.campos.nome || "pront. " + b.campos.prontuario) : " – vazio"));
      });
    }

    function passoLeito() {
      var leito = h("select", { id: "add-leito" },
        h("option", { value: "" }, "Escolha o leito onde o paciente está"),
        opcoesLeito(dados.leito),
        h("option", { value: "pendencias" }, "Não sei o leito → registrar em Pendências"));
      anexar(area, h("div", { class: "campo" }, h("label", { for: "add-leito" }, "Leito do paciente"), leito,
        dados.leito ? h("div", { class: "dica" }, "Leito informado pelo sistema: " + dados.leito + ". Confira e mude se precisar.") : null));
      anexar(area, h("button", { class: "botao largo", type: "button", id: "add-confirmar", onclick: function () {
        if (!leito.value) { toast("Escolha o leito do paciente."); leito.focus(); return; }
        if (leito.value === "pendencias") {
          return abrirPaciente(null, { pendencia: true, prontuarioDigitado: soDigitos(dados.prontuario), nomeDigitado: dados.nome, novo: dados });
        }
        var b = E.mapa.blocos.find(function (x) { return String(x.s) === leito.value; });
        var ocupado = !vazio(b.campos.prontuario) || !vazio(b.campos.nome);
        if (ocupado && !window.confirm("O leito " + b.leito + " está com " + (b.campos.nome || "outro paciente") +
            " no mapa. Substituir? Os dados do paciente anterior neste leito serão apagados ao salvar (o app faz backup antes).")) return;
        abrirPaciente(b, { novo: dados });
      } }, "Adicionar e iniciar triagem"));
    }

    async function buscar(ev) {
      if (ev) ev.preventDefault();
      var n = soDigitos(pront.value);
      area.innerHTML = ""; dados = null;
      if (!n) { toast("Digite o número do prontuário."); return; }
      var ja = E.mapa.blocos.find(function (x) { return soDigitos(x.campos.prontuario) === n; });
      if (ja) {
        anexar(area, h("div", { class: "aviso info" }, "Este prontuário já está no mapa, no leito " + ja.leito + ". ",
          h("button", { class: "link", type: "button", onclick: function () { abrirPaciente(ja); } }, "Abrir paciente")));
        return;
      }
      anexar(area, h("p", { class: "mudo" }, "Consultando o sistema do hospital…"));
      var pac = null;
      try { pac = await Dados.buscarNoSistemaHospitalar(n); } catch (e) { pac = null; }
      if (E.tela !== "adicionar") return;
      area.innerHTML = "";
      if (pac) {
        dados = Object.assign({}, pac, { prontuario: n, origem: "sistema" });
        anexar(area, h("div", { class: "cartao", id: "add-encontrado" },
          h("div", { class: "aviso ok", style: "margin-top:0" }, "✓ Encontrado no sistema do hospital" + (window.SistemaSimulado ? " (simulado)" : "")),
          h("p", { style: "margin:6px 0" }, h("b", { style: "font-size:18px" }, pac.nome)),
          h("p", { class: "mudo", style: "margin:4px 0" }, [
            "Prontuário " + n,
            pac.nascimento ? "Nascimento " + dataBR(pac.nascimento) + " (" + C.idade(pac.nascimento) + " anos)" : null,
            pac.sexo || null,
            pac.admissao ? "Admissão " + dataBR(pac.admissao) : null
          ].filter(Boolean).join(" · ")),
          pac.diagnostico ? h("p", { class: "mudo", style: "margin:4px 0" }, pac.diagnostico) : null));
        passoLeito();
      } else {
        var nome = h("input", { id: "add-nome", autocomplete: "off", autocapitalize: "characters", placeholder: "Nome completo do paciente" });
        anexar(area, h("div", { class: "aviso alerta" }, "Prontuário " + n + " não encontrado no sistema. Informe o nome completo para continuar."));
        anexar(area, h("div", { class: "campo" }, h("label", { for: "add-nome" }, "Nome completo"), nome));
        anexar(area, h("button", { class: "botao secundario largo", type: "button", id: "add-continuar", onclick: function () {
          var v = nome.value.trim().replace(/\s+/g, " ");
          if (v.split(" ").length < 2) { toast("Digite o nome completo (nome e sobrenome)."); nome.focus(); return; }
          dados = { prontuario: n, nome: v.toUpperCase(), origem: "manual" };
          this.remove();
          passoLeito();
        } }, "Continuar"));
        nome.focus();
      }
    }

    trocarTela(h("div", null,
      h("button", { class: "link", type: "button", onclick: telaInicio }, "← Voltar ao mapa"),
      h("h1", null, "Adicionar paciente"),
      h("p", { class: "mudo" }, "Digite o prontuário. Os dados vêm do sistema do hospital; se não houver, basta o nome completo."),
      h("form", { class: "busca", onsubmit: buscar }, pront, h("button", { class: "botao", type: "submit", id: "add-buscar" }, "Buscar")),
      area));
    if (prontInicial) buscar(); else pront.focus();
  }

  // ------------------------------------------------------------------ paciente
  function chaveRascunho(p) {
    return "rascunho:" + E.arquivo + ":" + (p.pendencia ? "P" : p.s) + ":" + (soDigitos(p.form.prontuario) || "novo");
  }

  function abrirPaciente(bloco, op) {
    op = op || {};
    var base = {};
    CFG.campos.forEach(function (c) { base[c.key] = bloco ? bloco.campos[c.key] : null; });
    var novo = op.novo || null;
    var pront = novo ? soDigitos(novo.prontuario) : (soDigitos(base.prontuario) || op.prontuarioDigitado);
    var extrasBase = copia((E.mapa.triagens || {})[pront] || {});
    ["q1", "q2", "q3", "q4", "q5", "sk1", "sk2", "sk3", "sk4"].forEach(function (q) {
      if (extrasBase[q] === "Sim") extrasBase[q] = true; else if (extrasBase[q] === "Não") extrasBase[q] = false;
    });
    var p = {
      s: bloco ? bloco.s : null, leito: bloco ? bloco.leito : null, pendencia: !!op.pendencia,
      base: base, form: copia(base), extrasBase: extrasBase, extras: copia(extrasBase),
      passo: 0, prontuarioEsperado: bloco ? base.prontuario : null, atualizadosPelaPlanilha: {}
    };
    if (extrasBase.q1 === true || extrasBase.q1 === false) p.extras._q1Manual = true; // já respondida antes
    if (novo) {
      // paciente novo neste leito: limpa o que era do paciente anterior (se houver) e usa os dados do sistema
      CFG.campos.forEach(function (c) { if (c.key !== "tipoPeso" && !c.formula) p.form[c.key] = null; });
      p.novoPaciente = true;
      p.form.prontuario = soDigitos(novo.prontuario);
      p.form.nome = novo.nome;
      ["admissao", "servico", "diagnostico"].forEach(function (k) { if (novo[k]) p.form[k] = novo[k]; });
      if (novo.nascimento) p.extras.nascimento = novo.nascimento;
      if (novo.sexo) p.extras.sexo = novo.sexo;
      p.origemDados = novo.origem;
    }
    if (vazio(p.form.prontuario) && op.prontuarioDigitado) p.form.prontuario = op.prontuarioDigitado;
    if (vazio(p.form.nome) && op.nomeDigitado) p.form.nome = op.nomeDigitado;
    if (vazio(p.form.visita)) p.form.visita = hojeISO();

    var rasc = LS.ler(chaveRascunho(p));
    if (rasc && rasc.form) {
      p.form = rasc.form; p.extras = rasc.extras || p.extras; p.passo = rasc.passo || 0;
      toast("Rascunho restaurado: você continua de onde parou.");
    }
    E.p = p; E.tela = "paciente";
    recalcular();
    renderPaciente();
  }

  function salvarRascunho() {
    var p = E.p; if (!p) return;
    LS.gravar(chaveRascunho(p), { form: p.form, extras: p.extras, passo: p.passo, em: Date.now() });
  }

  function valor(key) {
    var p = E.p;
    return CAMPOS[key] && CFG.camposSoNoApp.indexOf(CAMPOS[key]) >= 0 ? p.extras[key] : p.form[key];
  }

  function definir(key, v, semRender) {
    var p = E.p;
    if (key in p.extras || ["nascimento", "sexo", "metodoPeso", "tipoAltura", "q1", "q2", "q3", "q4", "q5", "estado", "gravidade", "sk1", "sk2", "sk3", "sk4"].indexOf(key) >= 0) p.extras[key] = v;
    else p.form[key] = v;
    if (key === "q1") p.extras._q1Manual = true;
    if (key === "pesoAdm") p.extras._pesoAdmManual = true;
    if (key === "metodoPeso" && METODO_PARA_TIPO[v]) {
      var op = opcaoEquivalente(METODO_PARA_TIPO[v], E.mapa.opcoes.tipoPeso);
      if (op) p.form.tipoPeso = op;
    }
    recalcular();
    salvarRascunho();
    if (semRender) { renderResumo(); atualizarCalculados(); } else renderPaciente(true);
  }

  function recalcular() {
    var p = E.p, f = p.form, x = p.extras;
    if (!vazio(x.nascimento)) {
      var id = C.idade(x.nascimento, f.visita || hojeISO());
      if (id !== null) f.idade = id;
    }
    // Primeiro peso: na 1ª visita, o peso atual vira o "peso de admissão" (H s+1) e fica guardado.
    // Nas visitas seguintes ele não muda e serve de comparação.
    p.segundaVisita = !p.novoPaciente && !vazio(p.base.pesoAdm);
    if (!p.segundaVisita && !x._pesoAdmManual) f.pesoAdm = vazio(f.peso) ? null : f.peso;
    var imc = C.imc(f.peso, f.altura);
    var pp = C.percPerdaPesoPlanilha(f.pesoHab, f.peso);
    // pergunta 1 da Fase 1: marcada automaticamente pelo IMC, até a nutricionista mudar
    var instrumento = C.triagemParaIdade(C.numero(f.idade));
    if (instrumento.id === "nrs2002" && !x._q1Manual && !imc.pendente) x.q1 = C.sugestaoQ1(imc.valor);
    var nrs = instrumento.id === "strongkids" ? C.strongkids({ sk1: x.sk1, sk2: x.sk2, sk3: x.sk3, sk4: x.sk4 }) : C.nrs2002({ q1: x.q1, q2: x.q2, q3: x.q3, q4: x.q4, q5: x.q5,
      estado: x.estado, gravidade: x.gravidade, idade: C.numero(f.idade) });
    if (nrs.resultado) {
      f.triagem = opcaoEquivalente(nrs.resultado, E.mapa.opcoes.risco) || nrs.resultado;
      f.escoreNRS = nrs.escoreTexto;
      f.reavaliacao = C.proximaReavaliacao(f.visita || hojeISO(), nrs);
    } else {
      f.triagem = p.base.triagem; f.escoreNRS = p.base.escoreNRS; f.reavaliacao = p.base.reavaliacao;
    }
    p.calc = { imc: imc, pp: pp, nrs: nrs, instrumento: instrumento };
  }

  function faltandoPorPasso() {
    var p = E.p, f = {};
    function falta(passo, rot) { (f[passo] = f[passo] || []).push(rot); }
    CFG.campos.concat(CFG.camposSoNoApp).forEach(function (c) {
      if (c.obrigatorio && !c.calculado && vazio(valor(c.key))) falta(c.secao, c.rotulo);
    });
    if (vazio(p.form.idade)) falta("identificacao", "Idade");
    var n = p.calc.nrs;
    if (n.status === "pendente") {
      n.faltando.forEach(function (k) {
        if (k === "idade") return;
        if (/^sk/.test(k)) { falta("nrs", "STRONGkids: pergunta " + k.slice(2)); return; }
        falta("nrs", k === "estado" ? "Fase 2: estado nutricional" : k === "gravidade" ? "Fase 2: gravidade da doença" : "Fase 1: pergunta " + TEXTOS_FASE1[k].replace(/^\d\.\s*/, ""));
      });
    }
    return f;
  }

  function renderPaciente(manterRolagem) {
    var p = E.p, y = window.scrollY;
    var faltando = faltandoPorPasso();
    var titulo = p.pendencia ? "Pendência · " + (p.form.nome || "novo paciente") : (p.form.nome || "(sem nome)");
    var cab = h("div", { class: "cab-paciente" },
      h("button", { class: "link", type: "button", onclick: function () { salvarRascunho(); telaInicio(); }, "aria-label": "Voltar ao mapa" }, "← Mapa"),
      h("div", { class: "titulo" }, h("strong", null, titulo),
        h("span", { class: "mudo" }, (p.pendencia ? "Será gravado na aba Pendências" : "Leito " + p.leito) + (p.form.prontuario ? " · Pront. " + p.form.prontuario : ""))),
      !p.pendencia && p.s && Dados.evolucao ? h("button", { class: "botao secundario botao-evolucao", type: "button", id: "botao-evolucao",
        onclick: function () { salvarRascunho(); telaEvolucao(); } }, "Evolução") : null);
    var passos = h("nav", { class: "passos", "aria-label": "Etapas" }, PASSOS.map(function (ps, i) {
      return h("button", { class: "passo" + (i === p.passo ? " atual" : ""), type: "button", "aria-current": i === p.passo ? "step" : null,
        onclick: function () { p.passo = i; salvarRascunho(); renderPaciente(); window.scrollTo(0, 0); } },
        (i + 1) + ". " + ps.nome, faltando[ps.id] ? h("span", { class: "ponto", title: "Há campos pendentes" }) : null);
    }));
    var avisos = Object.keys(p.atualizadosPelaPlanilha).length ? h("div", { class: "aviso info" },
      "↻ Atualizado com o que foi alterado na planilha: " + Object.keys(p.atualizadosPelaPlanilha).map(function (k) { return CAMPOS[k].rotulo; }).join(", ") + ".") : null;
    var corpo = h("section", { id: "passo-corpo" }, PASSO_RENDER[PASSOS[p.passo].id](faltando));
    var ultimo = p.passo === PASSOS.length - 1;
    var barra = h("div", { class: "barra" },
      p.passo > 0 ? h("button", { class: "botao secundario", type: "button", onclick: function () { p.passo--; salvarRascunho(); renderPaciente(); window.scrollTo(0, 0); } }, "← Voltar") : null,
      ultimo ? h("button", { class: "botao", type: "button", id: "botao-salvar", onclick: salvar }, p.pendencia ? "Registrar em Pendências" : "Salvar na planilha")
        : h("button", { class: "botao", type: "button", onclick: function () { p.passo++; salvarRascunho(); renderPaciente(); window.scrollTo(0, 0); } }, "Próximo →"));
    trocarTela(h("div", null, cab, h("div", { class: "resumo", id: "resumo" }), passos, avisos, corpo), barra);
    renderResumo();
    var atual = document.querySelector(".passo.atual");
    if (atual && atual.scrollIntoView) atual.scrollIntoView({ block: "nearest", inline: "center" });
    if (manterRolagem) window.scrollTo(0, y);
  }

  function renderResumo() {
    var p = E.p, r = $("#resumo"); if (!r) return;
    var n = p.calc.nrs;
    function ind(rot, val, classe) { return h("div", { class: "indicador " + (classe || "") }, h("small", null, rot), h("b", null, val)); }
    r.innerHTML = "";
    anexar(r, [
      ind("IMC", p.calc.imc.pendente ? "pendente" : num1(p.calc.imc.valor), p.calc.imc.pendente ? "pendente" : ""),
      ind("%PP", p.calc.pp.pendente ? "pendente" : num1(p.calc.pp.valor) + "%", p.calc.pp.pendente ? "pendente" : ""),
      ind(p.calc.instrumento.id === "strongkids" ? "STRONGkids" : "NRS", n.status === "completo" ? String(n.total) : n.status === "fase1-negativa" ? "0" : "pendente",
        n.risco === true ? "risco" : n.risco === false ? "ok" : "pendente"),
      ind("Reavaliar", p.form.reavaliacao && n.resultado ? dataBR(p.form.reavaliacao).slice(0, 5) : "pendente", n.resultado ? "" : "pendente")
    ]);
  }

  // ------------------------------------------------------------------ evolução (texto para o AGHU)
  async function telaEvolucao() {
    var p = E.p; if (!p || !p.s) return;
    E.tela = "evolucao";
    var corpo = h("div", null, h("p", { class: "mudo" }, "Carregando a evolução…"));
    var pendentes = Object.keys(alteracoes()).length;
    trocarTela(h("div", null,
      h("div", { class: "cab-paciente" },
        h("button", { class: "link", type: "button", onclick: function () { E.tela = "paciente"; renderPaciente(); window.scrollTo(0, 0); } }, "← Ficha"),
        h("div", { class: "titulo" }, h("strong", null, "Evolução nutricional"), h("span", { class: "mudo" }, (p.form.nome || "") + " · Leito " + p.leito))),
      pendentes ? h("div", { class: "aviso alerta" }, "Há " + pendentes + " alteração(ões) ainda não salva(s) na ficha. A evolução mostra o que está salvo na planilha.") : null,
      corpo));
    window.scrollTo(0, 0);
    var r;
    try { r = await Dados.evolucao(E.arquivo, p.s); }
    catch (e) { corpo.innerHTML = ""; anexar(corpo, h("div", { class: "aviso risco" }, e.message || "Não foi possível ler a evolução.")); return; }
    if (E.tela !== "evolucao") return;
    var linhas = r.linhas.filter(function (l) { return l.rotulo || l.valores.some(Boolean); });
    // une os valores da linha: unidade fica junto do número; dois valores de texto são separados por " – "
    function juntar(vals) {
      return vals.filter(Boolean).reduce(function (acc, v) {
        if (!acc) return v;
        return /^(kg|m|cm|kg\/m²|%)$/i.test(v) ? acc + " " + v : acc + " – " + v;
      }, "");
    }
    var texto = linhas.map(function (l) {
      var v = juntar(l.valores);
      return (l.rotulo + (v ? " " + v : "")).trim();
    }).join("\n");
    var lista = h("div", { class: "cartao evolucao", id: "evolucao-texto" }, linhas.map(function (l) {
      var titulo = /^#/.test(l.rotulo) && !l.valores.some(Boolean);
      var v = juntar(l.valores);
      return h("div", { class: "evo-linha" + (titulo ? " evo-titulo" : "") },
        h("span", { class: "evo-rotulo" }, l.rotulo.replace(/^#\s*/, "")),
        v ? h("span", { class: "evo-valor" }, v) : null);
    }));
    corpo.innerHTML = "";
    anexar(corpo, [
      h("div", { class: "busca", style: "margin:6px 0 4px" },
        h("button", { class: "botao largo", type: "button", id: "copiar-evolucao", onclick: function () { copiarTexto(texto); } }, "Copiar texto para o AGHU")),
      h("p", { class: "dica" }, "Texto da aba " + r.aba + " da planilha, com os dados salvos. Campos vazios aparecem em branco."),
      lista]);
  }

  function copiarTexto(t) {
    function ok() { toast("Evolução copiada. Cole no AGHU."); }
    if (navigator.clipboard && window.isSecureContext) { navigator.clipboard.writeText(t).then(ok, copiaAntiga); } else copiaAntiga();
    function copiaAntiga() {
      var ta = h("textarea", { style: "position:fixed;left:-9999px;top:0" }); ta.value = t; document.body.appendChild(ta);
      ta.select(); try { document.execCommand("copy"); ok(); } catch (e) { toast("Não foi possível copiar automaticamente: selecione o texto e copie."); }
      ta.remove();
    }
  }

  // ------------------------------------------------------------------ componentes de campo
  function rotulo(c, extra) {
    var p = E.p, alterado = c && CFG.campos.indexOf(c) >= 0 && !iguais(p.form[c.key], p.base[c.key]);
    return [c.rotulo, c.obrigatorio ? h("span", { class: "obrig", "aria-label": "obrigatório" }, "*") : null,
      c.copa ? h("span", { class: "tag copa" }, "Campo salvo em copa") : null,
      alterado ? h("span", { class: "tag alterado" }, "alterado") : null,
      p.atualizadosPelaPlanilha[c.key] ? h("span", { class: "tag planilha" }, "veio da planilha") : null,
      extra || null];
  }

  function campo(key, op) {
    op = op || {};
    var c = CAMPOS[key], v = valor(key), id = "f-" + key, controle;
    if (c.tipo === "lista" || c.tipo === "opcoes") {
      var opcoes = c.tipo === "lista" ? E.mapa.opcoes[c.lista] : c.opcoes;
      var atual = c.tipo === "lista" ? (opcoes.indexOf(v) >= 0 ? v : opcaoEquivalente(v, opcoes)) : v;
      controle = h("div", { class: "chips", role: "group", "aria-label": c.rotulo }, opcoes.map(function (o) {
        return h("button", { class: "chip", type: "button", "aria-pressed": String(atual === o),
          onclick: function () { definir(key, atual === o ? null : o); } }, o.trim().replace(/:$/, ""));
      }));
      if (!vazio(v) && !atual) controle = [controle, h("div", { class: "dica" }, "Valor atual na planilha (fora da lista): “" + v + "”")];
      return h("div", { class: "campo" }, h("div", { class: "rotulo" }, rotulo(c)), controle, op.dica ? h("div", { class: "dica" }, op.dica) : null);
    }
    if (c.tipo === "textoLongo") {
      controle = h("textarea", { id: id, rows: 3, oninput: function (ev) { definir(key, ev.target.value, true); } });
      controle.value = v || "";
    } else if (c.tipo === "data") {
      controle = campoData(key, id, v);
    } else {
      var attrs = { id: id, type: "text", autocomplete: "off", value: v === null || v === undefined ? "" : String(v).replace(".", c.tipo === "numero" ? "," : ".") };
      if (c.tipo === "numero") { attrs.inputmode = "decimal"; attrs.value = v === null || v === undefined ? "" : String(v).replace(".", ","); }
      if (c.teclado) attrs.inputmode = c.teclado;
      if (op.somenteLeitura) attrs.readonly = true;
      attrs.oninput = function (ev) {
        var t = ev.target.value;
        definir(key, c.tipo === "numero" ? (vazio(t) ? null : (C.numero(t) === null ? t : C.numero(t))) : t, true);
      };
      if (key === "altura") attrs.onblur = function (ev) {
        var m = C.alturaEmMetros(ev.target.value);
        if (m !== null && m !== C.numero(ev.target.value)) { definir("altura", Math.round(m * 100) / 100); toast("Altura convertida para metros: " + num1(m, 2) + " m"); }
      };
      controle = h("input", attrs);
    }
    if (c.semObservacao) {
      // Campos de observação: obrigatórios, com a opção "Sem observação"
      var semObs = v === SEM_OBS;
      if (semObs) { controle.disabled = true; controle.value = ""; controle.placeholder = "Marcado como “Sem observação”"; }
      controle = [h("div", { class: "chips", style: "margin-bottom:8px" },
        h("button", { class: "chip mini", type: "button", id: id + "-semobs", "aria-pressed": String(semObs),
          onclick: function () { definir(key, semObs ? null : SEM_OBS); } }, "Sem observação")), controle];
    }
    var sug = c.sugestoes ? h("div", { class: "chips", style: "margin-top:8px" }, c.sugestoes.map(function (s) {
      return h("button", { class: "chip mini", type: "button", "aria-pressed": String(v === s), onclick: function () { definir(key, s); } }, s);
    })) : null;
    return h("div", { class: "campo" }, h("label", { for: id }, rotulo(c, op.tag)), controle, sug, op.dica ? h("div", { class: "dica" }, op.dica) : null);
  }

  var SEM_OBS = "Sem observação";

  /** dd/mm/aaaa (8 dígitos) → { valor: "aaaa-mm-dd" } ou { erro } */
  function validarData(digitos, key) {
    var d = +digitos.slice(0, 2), m = +digitos.slice(2, 4), a = +digitos.slice(4, 8);
    if (a < 1900 || a > 2100) return { erro: "Ano fora do intervalo (1900 a 2100). Use dd/mm/aaaa." };
    var dt = new Date(Date.UTC(a, m - 1, d));
    if (m < 1 || m > 12 || dt.getUTCDate() !== d || dt.getUTCMonth() !== m - 1) return { erro: "Data inválida. Use dd/mm/aaaa." };
    var iso = dt.toISOString().slice(0, 10);
    if ((key === "nascimento" || key === "admissao") && iso > hojeISO()) return { erro: "Esta data não pode ser no futuro." };
    return { valor: iso };
  }

  /**
   * Campo de data com máscara dd/mm/aaaa (teclado numérico) + botão de calendário.
   * Só grava quando a data está completa e válida, e NÃO redesenha a tela durante a
   * digitação (era isso que fazia o cursor pular para o próximo campo no meio do ano).
   */
  function campoData(key, id, v) {
    var txt = h("input", { id: id, type: "text", inputmode: "numeric", autocomplete: "off", placeholder: "dd/mm/aaaa",
      maxlength: "10", value: v ? dataBR(v) : "", "aria-describedby": id + "-erro" });
    var erro = h("div", { class: "erro-data", id: id + "-erro", role: "alert" });
    var nativo = h("input", { type: "date", class: "data-nativa", tabindex: "-1", "aria-hidden": "true", value: v || "" });
    function gravar(iso) { erro.textContent = ""; definir(key, iso, true); aposMudarData(key); }
    txt.addEventListener("input", function () {
      var d = txt.value.replace(/\D/g, "").slice(0, 8);
      txt.value = d.length > 4 ? d.slice(0, 2) + "/" + d.slice(2, 4) + "/" + d.slice(4) : d.length > 2 ? d.slice(0, 2) + "/" + d.slice(2) : d;
      if (!d.length) return gravar(null);
      if (d.length < 8) { erro.textContent = ""; return; }
      var r = validarData(d, key);
      if (r.erro) { erro.textContent = r.erro; return; }
      gravar(r.valor);
    });
    txt.addEventListener("blur", function () {
      var d = txt.value.replace(/\D/g, "");
      if (d.length > 0 && d.length < 8) { erro.textContent = "Data incompleta: digite dd/mm/aaaa."; definir(key, null, true); aposMudarData(key); }
    });
    nativo.addEventListener("change", function () { txt.value = nativo.value ? dataBR(nativo.value) : ""; gravar(nativo.value || null); });
    var cal = h("button", { class: "botao secundario botao-icone", type: "button", "aria-label": "Abrir calendário", title: "Abrir calendário",
      onclick: function () {
        nativo.value = valor(key) || "";
        try { nativo.showPicker(); } catch (e) { nativo.focus(); nativo.click(); }
      } });
    cal.innerHTML = '<svg width="24" height="24" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2">' +
      '<rect x="3" y="5" width="18" height="16"/><path d="M3 10h18M8 3v4M16 3v4"/><path d="M7 14h2M11 14h2M15 14h2M7 17h2M11 17h2" stroke-width="2"/></svg>';
    var hoje = h("button", { class: "botao secundario", type: "button", onclick: function () { txt.value = dataBR(hojeISO()); gravar(hojeISO()); } }, "Hoje");
    return [h("div", { class: "busca campo-data" }, txt, cal, key === "nascimento" ? null : hoje, nativo), erro];
  }

  /** Atualiza o que depende da data sem redesenhar a tela (idade, reavaliação). */
  function aposMudarData(key) {
    if (key === "nascimento") {
      var id = document.getElementById("f-idade");
      if (id && document.activeElement !== id) {
        id.value = E.p.form.idade === null || E.p.form.idade === undefined ? "" : String(E.p.form.idade);
        id.readOnly = !vazio(E.p.extras.nascimento);
      }
    }
  }

  function simNao(q) {
    var v = E.p.extras[q];
    return h("div", { class: "simnao" },
      h("div", { class: "pergunta" }, TEXTOS_FASE1[q], q === "q1" ? dicaQ1() : null),
      h("div", { class: "botoes", role: "group", "aria-label": TEXTOS_FASE1[q] },
        h("button", { class: "chip sim", type: "button", "aria-pressed": String(v === true), onclick: function () { definir(q, v === true ? null : true); } }, "Sim"),
        h("button", { class: "chip nao", type: "button", "aria-pressed": String(v === false), onclick: function () { definir(q, v === false ? null : false); } }, "Não")));
  }

  function dicaQ1() {
    var i = E.p.calc.imc;
    if (i.pendente) return h("div", { class: "dica" }, "IMC pendente (falta " + i.faltando.join(" e ") + "): responda manualmente.");
    if (E.p.extras._q1Manual) return h("div", { class: "dica" }, "IMC " + num1(i.valor) + " · resposta escolhida pela nutricionista.");
    return h("div", { class: "dica" }, "Marcada automaticamente pelo IMC (" + num1(i.valor) + "). Toque para mudar.");
  }

  function escala(key, itens, titulo) {
    var v = C.numero(E.p.extras[key]);
    return h("div", { class: "campo" }, h("div", { class: "rotulo" }, titulo, h("span", { class: "obrig" }, "*")),
      h("div", { class: "escala", role: "group", "aria-label": titulo }, itens.map(function (it, n) {
        return h("button", { class: "chip", type: "button", "aria-pressed": String(v === n), onclick: function () { definir(key, v === n ? null : n); } },
          h("span", { class: "n" }, String(n), h("small", null, it[0])), h("span", { class: "d" }, it[1]));
      })));
  }

  function comparacaoPrimeiroPeso() {
    var p = E.p, pa = C.numero(p.form.pesoAdm), pe = C.numero(p.form.peso);
    if (!p.segundaVisita) {
      var cp = campo("pesoAdm", { dica: "1ª visita: preenchido com o peso atual e guardado na planilha para comparar nas próximas visitas. Corrija se o peso da admissão for outro." });
      cp.id = "calc-peso";
      return cp;
    }
    var corpo;
    if (pa === null) corpo = h("b", null, "—");
    else if (pe === null) corpo = [h("b", { style: "font-size:20px" }, num1(pa) + " kg"), h("div", { class: "dica" }, "Informe o peso atual para comparar.")];
    else {
      var dif = pe - pa, pct = dif * 100 / pa;
      corpo = [h("b", { style: "font-size:20px" }, num1(pa) + " kg"),
        h("div", { style: "margin-top:4px;font-weight:700;color:" + (dif < 0 ? "var(--risco)" : dif > 0 ? "var(--ok)" : "inherit") },
          "Peso atual " + num1(pe) + " kg → " + (dif > 0 ? "+" : "") + num1(dif) + " kg (" + (pct > 0 ? "+" : "") + num1(pct) + "%) desde a 1ª visita")];
    }
    return h("div", { class: "campo", id: "calc-peso" }, h("div", { class: "rotulo" }, "Primeiro peso (guardado na 1ª visita)", h("span", { class: "tag calc" }, "comparação")),
      h("div", { class: "cartao", style: "margin:0" }, corpo));
  }

  /** Atualiza só os cartões calculados, sem mexer no campo em que a pessoa está digitando. */
  function atualizarCalculados() {
    var p = E.p; if (!p) return;
    function trocar(id, novo) {
      var velho = document.getElementById(id);
      if (!velho || velho.contains(document.activeElement)) return;
      velho.replaceWith(novo);
    }
    trocar("calc-imc", indicadorCalc("IMC", p.calc.imc, " kg/m²", null, "calc-imc"));
    trocar("calc-pp", indicadorCalc("%PP (perda de peso)", p.calc.pp, "%", "Fórmula da planilha: (habitual − atual) × 100 ÷ atual.", "calc-pp"));
    trocar("calc-peso", comparacaoPrimeiroPeso());
  }

  function indicadorCalc(rot, r, sufixo, dica, id) {
    return h("div", { class: "campo", id: id || null }, h("div", { class: "rotulo" }, rot, h("span", { class: "tag calc" }, "calculado")),
      h("div", { class: "cartao", style: "margin:0" }, r.pendente ? h("b", { style: "color:var(--alerta)" }, "Pendente" + (r.faltando && r.faltando.length ? " – falta " + r.faltando.join(" e ") : "")) : h("b", { style: "font-size:20px" }, num1(r.valor) + (sufixo || ""))),
      dica ? h("div", { class: "dica" }, dica) : null);
  }

  // ------------------------------------------------------------------ passos
  var PASSO_RENDER = {
    identificacao: function () {
      var p = E.p, id = C.numero(p.form.idade), tri = C.triagemParaIdade(id);
      return [
        campo("prontuario"), campo("nome"),
        campo("nascimento"),
        campo("idade", { somenteLeitura: !vazio(p.extras.nascimento), dica: !vazio(p.extras.nascimento) ? "Calculada pela data de nascimento." : "Ou informe a data de nascimento acima." }),
        tri.id === "strongkids" ? h("div", { class: "aviso info" }, "Paciente com menos de 18 anos: a etapa 3 usa o " + tri.nome + ".") : null,
        campo("sexo"),
        campo("admissao"), campo("visita"),
        campo("servico"), campo("comorbidades")
      ];
    },
    antropometria: function () {
      var p = E.p, estimado = p.extras.metodoPeso === "Estimado";
      return [
        campo("metodoPeso"), campo("tipoPeso", { dica: "Preenchido automaticamente pelo item acima; mude se for peso ajustado ou seco." }),
        h("div", { class: "linha2" }, campo("peso"), campo("altura", { dica: "Em metros (ex.: 1,58). Se digitar 158, o app converte." })),
        campo("tipoAltura"),
        estimado ? h("div", { class: "aviso alerta" }, "Peso estimado: a fórmula usada pela unidade ainda precisa ser validada (há divergência na aba Referências). Informe AJ, CB e CP e digite o peso estimado no campo de peso.") : null,
        estimado ? h("div", { class: "linha2" }, campo("aj"), campo("cb")) : null,
        estimado ? campo("cp") : null,
        indicadorCalc("IMC", p.calc.imc, " kg/m²", null, "calc-imc"),
        comparacaoPrimeiroPeso(),
        campo("pesoHab"),
        indicadorCalc("%PP (perda de peso)", p.calc.pp, "%", "Fórmula da planilha: (habitual − atual) × 100 ÷ atual.", "calc-pp"),
        campo("classPP"),
        !estimado ? h("h2", null, "Outras medidas") : null,
        !estimado ? h("div", { class: "linha2" }, campo("aj"), campo("cb")) : null,
        !estimado ? campo("cp") : null,
        campo("exameFisico"), campo("edema")
      ];
    },
    nrs: function () {
      if (E.p.calc.instrumento.id === "strongkids") return passoStrongkids();
      var p = E.p, n = p.calc.nrs, partes = [h("h2", null, "NRS 2002 · Fase 1 – triagem inicial")];
      C.PERGUNTAS_FASE1.forEach(function (q) { partes.push(simNao(q)); });
      if (n.fase2Necessaria) {
        partes.push(h("h2", null, "Fase 2 – triagem final"));
        partes.push(escala("estado", ESCALA_ESTADO, "Prejuízo do estado nutricional"));
        partes.push(escala("gravidade", ESCALA_GRAVIDADE, "Gravidade da doença (aumento das necessidades)"));
        var id = C.numero(p.form.idade);
        partes.push(h("div", { class: "aviso info" }, id === null ? "Idade pendente: informe na Identificação para saber se soma +1 ponto (≥ 70 anos)." :
          id >= 70 ? "Paciente com " + id + " anos: +1 ponto somado automaticamente." : "Paciente com " + id + " anos: sem ponto extra por idade."));
      } else if (n.status === "pendente") {
        partes.push(h("p", { class: "mudo" }, "Se qualquer resposta for “Sim”, a Fase 2 aparece aqui."));
      }
      var cls = n.risco === true ? "risco" : n.risco === false ? "ok" : "pendente";
      partes.push(h("div", { class: "resultado " + cls, id: "resultado-nrs" },
        n.status === "completo" ? [h("div", { class: "grande" }, "Escore " + n.total), h("div", null, n.soma + " (fase 2)" + (n.pontoIdade ? " + 1 (idade)" : ""))] :
          n.status === "fase1-negativa" ? [h("div", { class: "grande" }, "Escore 0"), h("div", null, "Fase 1 toda negativa")] : h("div", { class: "grande" }, "Pendente"),
        n.resultado ? h("div", { style: "font-size:20px;font-weight:700;margin-top:6px" }, n.risco ? "EM RISCO NUTRICIONAL" : "SEM RISCO NUTRICIONAL") : null,
        n.resultado ? h("div", null, (n.risco ? "Acompanhamento a cada 2 dias" : "Reavaliação semanal") + " · próxima: " + dataBR(p.form.reavaliacao)) :
          h("div", null, "Responda as perguntas acima para calcular.")));
      partes.push(campo("diagNut"));
      return partes;
    },
    dieta: function () {
      return [
        h("div", { class: "aviso info" }, "Os campos marcados “Campo salvo em copa” aparecem no mapa das copeiras assim que a planilha é salva."),
        campo("via"), campo("consistencia"), campo("especificacoes"),
        h("h2", null, "Refeições"), campo("desj"), campo("lm"), campo("alm"), campo("lt"), campo("jant"), campo("ceia"),
        h("h2", null, "Restrições"), campo("alergia"), campo("aversao"),
        h("h2", null, "Suplementação e aceitação"), campo("suplementacao"), campo("aceitacao")
      ];
    },
    controles: function () {
      return [campo("evacuacoes"), campo("obsEvac"), campo("tgi"), campo("tgiDesc"),
        campo("mastigacao"), campo("degluticao"), campo("exames"), campo("obsNutri"), campo("orientAlta")];
    },
    revisar: function (faltando) {
      var p = E.p, mud = alteracoes(), chaves = Object.keys(mud);
      var listaFalta = [];
      Object.keys(faltando).forEach(function (k) { faltando[k].forEach(function (r) { listaFalta.push(r); }); });
      var leitoInf = null;
      if (p.pendencia) {
        leitoInf = h("div", { class: "campo" }, h("label", { for: "leito-informado" }, "Leito onde o paciente está (opcional)"),
          h("select", { id: "leito-informado", onchange: function (ev) { p.leitoInformado = ev.target.value; salvarRascunho(); } },
            h("option", { value: "" }, "Não sei / não está no mapa"),
            E.mapa.blocos.map(function (b) { return h("option", { value: b.leito, selected: p.leitoInformado === b.leito }, b.leito); })));
      }
      var obsF = observacoesFaltando();
      var rotObs = obsF.map(function (c) { return c.rotulo; });
      listaFalta = listaFalta.filter(function (r) { return rotObs.indexOf(r) < 0; }); // já estão no aviso vermelho
      return [
        obsF.length ? h("div", { class: "aviso risco", id: "obs-obrigatorias" }, h("b", null, "Obrigatório para salvar: "),
          obsF.map(function (c) { return c.rotulo; }).join("; ") + ". Escreva a observação ou toque em “Sem observação”.") : null,
        listaFalta.length ? h("div", { class: "aviso alerta" }, h("b", null, "Pendente (" + listaFalta.length + "): "), listaFalta.join("; ") + ". Você pode salvar assim mesmo e completar depois.")
          : (obsF.length ? null : h("div", { class: "aviso ok" }, "Todos os campos obrigatórios estão preenchidos.")),
        leitoInf,
        h("h2", null, p.pendencia ? "O que será registrado em Pendências" : "O que vai mudar na planilha (" + chaves.length + ")"),
        chaves.length ? h("ul", { class: "mudancas" }, chaves.map(function (k) {
          var c = CAMPOS[k];
          return h("li", null, h("b", null, c.rotulo + ": "),
            !p.pendencia && !vazio(mud[k].antes) ? [h("span", { class: "de" }, formatar(c, mud[k].antes)), " → "] : null,
            h("span", null, vazio(mud[k].depois) ? "(apagar)" : formatar(c, mud[k].depois)));
        })) : h("p", { class: "mudo" }, "Nenhum campo do mapa foi alterado."),
        h("p", { class: "dica" }, "Antes de gravar, o app faz um backup da planilha com data e hora. Fórmulas (IMC, %PP, Copa, evoluções) não são tocadas.")
      ];
    }
  };

  var STRONGKIDS = [
    { q: "sk1", titulo: "1. Avaliação nutricional subjetiva: a criança parece ter déficit nutricional ou desnutrição?",
      exemplos: ["redução de gordura subcutânea e/ou da massa muscular", "face emagrecida", "outro sinal"] },
    { q: "sk2", titulo: "2. Doença (com alto risco nutricional) ou cirurgia de grande porte?",
      exemplos: ["anorexia nervosa", "displasia broncopulmonar (até 2 anos)", "doença celíaca", "fibrose cística", "queimaduras", "câncer", "aids",
        "doença inflamatória intestinal", "trauma", "pancreatite", "síndrome do intestino curto", "deficiência mental – paralisia cerebral",
        "doença muscular", "doença metabólica", "doença crônica (cardíaca, renal ou hepática)", "baixo peso para a idade – prematuridade (idade corrigida 6 meses)",
        "pré-operatório ou pós-operatório de cirurgia de grande porte", "outra (classificação pelo médico ou nutricionista)"] },
    { q: "sk3", titulo: "3. Ingestão nutricional e/ou perdas nos últimos dias? (perguntar ao acompanhante, checar prontuário ou enfermagem)",
      exemplos: ["diarreia (≥ 5x ao dia)", "vômito (> 3x/dia)", "dificuldade em se alimentar devido a dor", "intervenção nutricional prévia",
        "diminuição da ingestão alimentar (não considerar jejum por procedimento ou cirurgia)"] },
    { q: "sk4", titulo: "4. Refere perda de peso ou ganho insuficiente nas últimas semanas ou meses?",
      exemplos: ["perda de peso (crianças > 1 ano)", "não ganho de peso (< 1 ano)"] }
  ];

  function passoStrongkids() {
    var p = E.p, n = p.calc.nrs, partes = [h("h2", null, "STRONGkids · impressão do médico ou nutricionista")];
    STRONGKIDS.forEach(function (it) {
      var v = p.extras[it.q], pts = C.PONTOS_STRONGKIDS[it.q];
      partes.push(h("div", { class: "simnao" },
        h("div", { class: "pergunta" }, it.titulo, h("div", { class: "dica" }, "Sim = " + pts + (pts > 1 ? " pontos" : " ponto") + ". Ex.: " + it.exemplos.join("; ") + ".")),
        h("div", { class: "botoes", role: "group", "aria-label": it.titulo },
          h("button", { class: "chip sim", type: "button", "aria-pressed": String(v === true), onclick: function () { definir(it.q, v === true ? null : true); } }, "Sim"),
          h("button", { class: "chip nao", type: "button", "aria-pressed": String(v === false), onclick: function () { definir(it.q, v === false ? null : false); } }, "Não"))));
    });
    var cls = n.status !== "completo" ? "pendente" : n.nivel === "Baixo" ? "ok" : "risco";
    partes.push(h("div", { class: "resultado " + cls, id: "resultado-nrs" },
      n.status === "completo" ? [h("div", { class: "grande" }, "Escore " + n.total), h("div", { style: "font-size:20px;font-weight:700;margin-top:6px" }, "RISCO " + n.nivel.toUpperCase()),
        h("ul", { style: "text-align:left;margin:10px 0 6px" }, n.intervencao.map(function (t) { return h("li", null, t); })),
        h("div", null, "Próxima reavaliação: " + dataBR(p.form.reavaliacao) + " · na planilha: " + n.resultado)]
        : [h("div", { class: "grande" }, "Pendente"), h("div", null, "Responda as 4 perguntas para calcular.")]));
    partes.push(campo("diagNut"));
    return partes;
  }

  function formatar(c, v) {
    if (vazio(v)) return "—";
    if (c.tipo === "data") return dataBR(v);
    if (c.tipo === "numero") return String(v).replace(".", ",");
    return String(v);
  }

  function alteracoes() {
    var p = E.p, mud = {};
    CFG.campos.forEach(function (c) {
      if (iguais(p.form[c.key], p.base[c.key])) return;
      // "Peso Aferido" (rótulo da planilha) e "Peso Aferido:" (opção da lista) são a mesma coisa
      if (c.tipo === "lista" && !vazio(p.base[c.key]) && opcaoEquivalente(p.base[c.key], [String(p.form[c.key] || "")])) return;
      if (!iguais(p.form[c.key], p.base[c.key])) mud[c.key] = { antes: p.base[c.key], depois: vazio(p.form[c.key]) ? null : p.form[c.key] };
    });
    return mud;
  }

  function dadosTriagem() {
    var p = E.p, f = p.form, x = p.extras, n = p.calc.nrs;
    var mudouExtras = Object.keys(x).some(function (k) { return !iguais(x[k], p.extrasBase[k]); });
    var mudouNRS = ["peso", "altura", "triagem", "escoreNRS"].some(function (k) { return !iguais(f[k], p.base[k]); });
    if (!mudouExtras && !mudouNRS && !p.pendencia) return null;
    function sn(v) { return v === true ? "Sim" : v === false ? "Não" : null; }
    return {
      prontuario: f.prontuario, nome: f.nome, visita: f.visita, nascimento: x.nascimento || null,
      idade: C.numero(f.idade), sexo: x.sexo || null, peso: C.numero(f.peso), tipoPeso: f.tipoPeso,
      metodoPeso: x.metodoPeso || null, altura: C.alturaEmMetros(f.altura), tipoAltura: x.tipoAltura || null,
      imc: p.calc.imc.pendente ? "pendente" : Math.round(p.calc.imc.valor * 10) / 10,
      pp: p.calc.pp.pendente ? "pendente" : Math.round(p.calc.pp.valor * 10) / 10,
      q1: sn(x.q1), q2: sn(x.q2), q3: sn(x.q3), q4: sn(x.q4), q5: sn(x.q5),
      estado: C.numero(x.estado), gravidade: C.numero(x.gravidade),
      pontoIdade: n.pontoIdade, escoreTotal: n.status === "pendente" ? "pendente" : n.total,
      resultado: n.resultado || "pendente", reavaliacao: n.resultado ? f.reavaliacao : null,
      instrumento: p.calc.instrumento.curto,
      sk1: sn(x.sk1), sk2: sn(x.sk2), sk3: sn(x.sk3), sk4: sn(x.sk4), nivelRisco: n.nivel || null
    };
  }

  // ------------------------------------------------------------------ salvar / fila
  /** Observações sem texto e sem "Sem observação" (impedem salvar). */
  function observacoesFaltando() {
    return CFG.campos.filter(function (c) { return c.semObservacao && vazio(E.p.form[c.key]); });
  }

  async function salvar() {
    var p = E.p, botao = $("#botao-salvar");
    var obs = observacoesFaltando();
    if (obs.length) {
      var primeiro = obs[0], idx = PASSOS.findIndex(function (ps) { return ps.id === primeiro.secao; });
      p.passo = idx >= 0 ? idx : p.passo; salvarRascunho(); renderPaciente();
      var el = document.getElementById("f-" + primeiro.key);
      if (el) { el.scrollIntoView({ block: "center" }); el.focus(); }
      toast("Preencha “" + primeiro.rotulo + "” ou toque em “Sem observação”.", 4500);
      return;
    }
    var triagem = dadosTriagem(), item;
    if (p.pendencia) {
      if (vazio(p.form.prontuario) || vazio(p.form.nome)) { toast("Para Pendências, informe prontuário e nome completo."); p.passo = 0; renderPaciente(); return; }
      item = { tipo: "pendencia", rotulo: p.form.nome, chave: chaveRascunho(p), corpo: {
        arquivo: E.arquivo, campos: p.form, triagem: triagem, preenchidoPor: LS.ler("usuario"),
        leitoInformado: p.leitoInformado || null } };
    } else {
      var mud = alteracoes();
      if (!Object.keys(mud).length && !triagem) { toast("Nada mudou: não há o que gravar."); return; }
      item = { tipo: "salvar", s: p.s, rotulo: (p.form.nome || "") + " · leito " + p.leito, chave: chaveRascunho(p), corpo: {
        arquivo: E.arquivo, s: p.s, prontuarioEsperado: p.prontuarioEsperado, alteracoes: mud, forcar: [],
        triagem: triagem, preenchidoPor: LS.ler("usuario") } };
    }
    if (botao) { botao.disabled = true; botao.textContent = "Gravando…"; }
    var r = await enviar(item, true);
    if (botao) { botao.disabled = false; botao.textContent = p.pendencia ? "Registrar em Pendências" : "Salvar na planilha"; }
    if (r === "ok") telaSucesso(item, E.ultimaResposta);
    else if (r === "fila") telaInicio();
  }

  /** Envia um item. Retorna "ok", "fila" (guardado para depois), "conflito" ou "erro". */
  async function enviar(item, interativo) {
    try {
      var resp = item.tipo === "pendencia" ? await Dados.pendencia(item.corpo) : await Dados.salvar(item.corpo);
      E.ultimaResposta = resp;
      LS.apagar(item.chave);
      if (resp.bloco && E.mapa) {
        E.mapa.blocos = E.mapa.blocos.map(function (b) { return b.s === resp.bloco.s ? resp.bloco : b; });
        LS.gravar("mapa:" + E.arquivo, E.mapa);
      }
      carregarMapa(true);
      return "ok";
    } catch (e) {
      if (e instanceof ErroRede || (e instanceof ErroApi && e.status === 423)) {
        enfileirar(item, e instanceof ErroApi ? e.message : null);
        if (interativo) toast(e instanceof ErroApi ? e.message : "Sem conexão: a triagem ficou guardada no celular e será enviada automaticamente.", 5000);
        return "fila";
      }
      if (e instanceof ErroApi && e.status === 409) {
        if (!interativo) { item.status = "conflito"; item.conflitos = e.corpo.conflitos; item.mensagem = e.message; return "conflito"; }
        var decisao = await resolverConflitos(e.corpo.conflitos, e.message);
        if (!decisao) return "erro";
        aplicarDecisao(item, decisao);
        return enviar(item, interativo);
      }
      if (interativo) alerta("Não foi possível gravar", e.message || String(e));
      return "erro";
    }
  }

  function aplicarDecisao(item, decisao) {
    decisao.forEach(function (d) {
      if (d.escolha === "meu") {
        if (item.corpo.forcar.indexOf(d.key) < 0) item.corpo.forcar.push(d.key);
      } else {
        delete item.corpo.alteracoes[d.key];
        if (E.p && E.p.s === item.s) { E.p.form[d.key] = d.naPlanilha; E.p.base[d.key] = d.naPlanilha; }
      }
    });
    item.status = null; item.conflitos = null;
  }

  function enfileirar(item, mensagem) {
    var fila = LS.ler("fila", []).filter(function (f) { return f.chave !== item.chave; });
    item.mensagem = mensagem || "Aguardando conexão"; item.criadoEm = new Date().toISOString();
    fila.push(item);
    LS.gravar("fila", fila);
    atualizarStatus();
  }

  var processando = false;
  async function processarFila() {
    var fila = LS.ler("fila", []);
    if (processando || !fila.length) { atualizarStatus(); return; }
    processando = true;
    var restantes = [], enviados = 0;
    for (var i = 0; i < fila.length; i++) {
      var item = fila[i];
      if (item.status === "conflito") { restantes.push(item); continue; }
      var r = await enviar(item, false);
      if (r === "ok") enviados++;
      else if (r === "fila") { restantes = restantes.concat(LS.ler("fila", []).filter(function (f) { return f.chave === item.chave; })); }
      else restantes.push(item);
    }
    LS.gravar("fila", restantes);
    processando = false;
    atualizarStatus();
    if (enviados) { toast(enviados + " triagem(ns) guardada(s) no celular foram gravadas na planilha ✓"); if (E.tela === "inicio") { await carregarMapa(true); if (E.tela === "inicio") telaInicio(); } }
  }

  function mostrarFila() {
    var fila = LS.ler("fila", []), d = $("#dialogo");
    d.innerHTML = "";
    anexar(d, [
      h("h2", { style: "margin-top:0" }, fila.length ? "Guardado no celular, aguardando envio" : "Tudo enviado"),
      fila.length ? h("ul", { class: "mudancas" }, fila.map(function (f, i) {
        return h("li", null, h("b", null, f.rotulo || "Triagem"), h("div", { class: "mudo" }, f.status === "conflito" ? "⚠ " + f.mensagem : f.mensagem),
          f.status === "conflito" ? h("button", { class: "botao", type: "button", onclick: async function () {
            d.close();
            var decisao = await resolverConflitos(f.conflitos, f.mensagem);
            if (!decisao) return;
            aplicarDecisao(f, decisao);
            fila[i] = f; LS.gravar("fila", fila); processarFila();
          } }, "Resolver") : null);
      })) : h("p", { class: "mudo" }, "Não há triagens pendentes de envio. " + (navigator.onLine ? "" : "Você está offline.")),
      h("p", null), h("div", { class: "busca" },
        fila.length ? h("button", { class: "botao", type: "button", onclick: function () { d.close(); processarFila(); } }, "Tentar enviar agora") : null,
        h("button", { class: "botao secundario", type: "button", onclick: function () { d.close(); } }, "Fechar"))
    ]);
    d.showModal();
  }

  function resolverConflitos(conflitos, mensagem) {
    return new Promise(function (resolve) {
      var d = $("#dialogo"), escolhas = {};
      d.innerHTML = "";
      var itens = conflitos.map(function (c) {
        escolhas[c.key] = "planilha";
        var cfg = CAMPOS[c.key] || { rotulo: c.rotulo, tipo: "texto" };
        var bPlan = h("button", { class: "chip", type: "button", "aria-pressed": "true" }, "Manter o da planilha: " + formatar(cfg, c.naPlanilha));
        var bMeu = h("button", { class: "chip", type: "button", "aria-pressed": "false" }, "Usar o meu: " + formatar(cfg, c.noApp));
        bPlan.onclick = function () { escolhas[c.key] = "planilha"; bPlan.setAttribute("aria-pressed", "true"); bMeu.setAttribute("aria-pressed", "false"); };
        bMeu.onclick = function () { escolhas[c.key] = "meu"; bMeu.setAttribute("aria-pressed", "true"); bPlan.setAttribute("aria-pressed", "false"); };
        return h("div", { class: "conflito" }, h("b", null, c.rotulo), h("div", { class: "opcoes" }, bPlan, bMeu));
      });
      anexar(d, [
        h("h2", { style: "margin-top:0" }, "A planilha mudou enquanto você preenchia"),
        h("p", { class: "mudo" }, mensagem || "Escolha o que fica em cada campo:"),
        itens,
        h("div", { class: "busca", style: "margin-top:12px" },
          h("button", { class: "botao", type: "button", onclick: function () {
            d.close();
            resolve(conflitos.map(function (c) { return { key: c.key, escolha: escolhas[c.key], naPlanilha: c.naPlanilha }; }));
          } }, "Confirmar e gravar"),
          h("button", { class: "botao secundario", type: "button", onclick: function () { d.close(); resolve(null); } }, "Cancelar"))
      ]);
      d.showModal();
    });
  }

  function alerta(titulo, msg) {
    var d = $("#dialogo"); d.innerHTML = "";
    anexar(d, [h("h2", { style: "margin-top:0" }, titulo), h("p", null, msg),
      h("button", { class: "botao", type: "button", onclick: function () { d.close(); } }, "Ok")]);
    d.showModal();
  }

  function telaSucesso(item, resp) {
    E.tela = "sucesso";
    var p = E.p, n = p.calc.nrs;
    trocarTela(h("div", null,
      h("div", { class: "aviso ok", style: "font-size:18px" }, h("b", null, "✓ " + (item.tipo === "pendencia" ? "Registrado na aba Pendências" : "Gravado na planilha"))),
      h("div", { class: "cartao" },
        h("p", { style: "margin-top:0" }, h("b", null, p.form.nome || ""), h("br"), item.tipo === "pendencia" ? "Pendência" : "Leito " + p.leito),
        n.resultado ? h("p", null, p.calc.instrumento.curto + ": ", h("b", null, "escore " + n.total + (n.nivel ? " (risco " + n.nivel.toLowerCase() + ")" : "")), " – ",
          h("b", { style: "color:" + (n.risco ? "var(--risco)" : "var(--ok)") }, n.risco ? "em risco" : "sem risco")) : h("p", null, p.calc.instrumento.curto + ": pendente"),
        n.resultado ? h("p", null, "Próxima reavaliação: ", h("b", null, dataBR(p.form.reavaliacao))) : null,
        resp && resp.celulasGravadas ? h("p", { class: "mudo" }, "Células gravadas na aba Nutri: " + resp.celulasGravadas.join(", ")) : null,
        resp && resp.backup ? h("p", { class: "mudo" }, "Backup criado: " + resp.backup) : null),
      h("button", { class: "botao largo", type: "button", onclick: telaInicio }, "Voltar ao mapa do dia")));
    window.scrollTo(0, 0);
  }

  // ------------------------------------------------------------------ mudanças feitas por outras pessoas
  async function verificarMudancasNaPlanilha() {
    if (!E.arquivo || document.hidden || !navigator.onLine) return;
    var antes = E.mapa && E.mapa.versao;
    await carregarMapa(true);
    if (!E.mapa || E.mapa.versao === antes) return;
    if (E.tela === "inicio") {
      // não redesenha enquanto a pessoa digita na busca
      if (document.activeElement && document.activeElement.id === "busca-prontuario") return;
      telaInicio(); return;
    }
    if (E.tela !== "paciente" || !E.p || E.p.pendencia) return;
    var p = E.p, novo = E.mapa.blocos.find(function (b) { return b.s === p.s; });
    if (!novo) return;
    var mudou = [];
    CFG.campos.forEach(function (c) {
      var k = c.key, v = novo.campos[k];
      if (iguais(v, p.base[k])) return;
      // campo que você não mexeu: atualiza. Campo que você editou: o conflito é perguntado ao salvar.
      if (iguais(p.form[k], p.base[k])) { p.form[k] = v; p.base[k] = v; p.atualizadosPelaPlanilha[k] = true; mudou.push(c.rotulo); }
    });
    if (mudou.length) { recalcular(); renderPaciente(true); toast("A planilha foi alterada por outra pessoa: " + mudou.join(", ")); }
  }

  iniciar();
})();
