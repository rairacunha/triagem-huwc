/*
 * Camada de dados da DEMONSTRAÇÃO ONLINE (GitHub Pages).
 *
 * Não há servidor: a planilha-modelo (sem pacientes reais, 6 fictícios) é aberta
 * DENTRO do navegador com JSZip e editada célula por célula, com as mesmas regras
 * do servidor de demonstração (servidor/planilha_xml.py e servidor/servico.py):
 *   - grava só nas células de mapeamento.json;
 *   - nunca grava em célula com fórmula;
 *   - preserva estilos, listas suspensas (x14), mesclagens e todas as abas;
 *   - cria as abas "Triagens NRS" e "Pendências".
 * Cada aparelho tem a SUA cópia (salva no próprio navegador). Nada é enviado para a internet.
 * O botão "Baixar planilha" gera o .xlsx preenchido.
 */
(function (raiz) {
  "use strict";
  var CHAVE = "planilhaDemo:v1";
  var M = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
  var zip = null, cfg = null, abas = null, sst = null, versao = 0, carregando = null;

  function ErroApi(status, corpo) { this.name = "ErroApi"; this.status = status; this.corpo = corpo || {}; this.message = (corpo && corpo.erro) || ("Erro " + status); }
  function ErroRede(msg) { this.name = "ErroRede"; this.message = msg; }

  // ------------------------------------------------------------ endereços e datas
  function colNum(c) { var n = 0; for (var i = 0; i < c.length; i++) n = n * 26 + (c.charCodeAt(i) - 64); return n; }
  function numCol(n) { var s = ""; while (n) { var r = (n - 1) % 26; s = String.fromCharCode(65 + r) + s; n = Math.floor((n - 1) / 26); } return s; }
  function separar(e) { var m = /^([A-Z]+)(\d+)$/.exec(e); return [m[1], +m[2]]; }
  function expandir(intervalo) {
    var p = intervalo.split(":"), a = separar(p[0]), b = separar(p[1]), out = [];
    for (var l = a[1]; l <= b[1]; l++) for (var c = colNum(a[0]); c <= colNum(b[0]); c++) out.push(numCol(c) + l);
    return out;
  }
  var EPOCA = Date.UTC(1899, 11, 30);
  function isoParaSerial(iso) { var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso); return (Date.UTC(+m[1], +m[2] - 1, +m[3]) - EPOCA) / 864e5; }
  function serialParaIso(v) { return new Date(EPOCA + Math.floor(v) * 864e5).toISOString().slice(0, 10); }
  function hojeISO() { var d = new Date(); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 10); }
  function br(iso) { return iso ? iso.slice(8, 10) + "/" + iso.slice(5, 7) + "/" + iso.slice(0, 4) : iso; }
  function agoraBR() { var d = new Date(); return br(hojeISO()) + " " + d.toTimeString().slice(0, 8); }
  function esc(s) { return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;"); }

  // ------------------------------------------------------------ pasta (zip na memória)
  async function texto(nome) { return zip.file(nome).async("string"); }
  function definir(nome, t) { zip.file(nome, t); }

  async function mapearAbas() {
    var wb = new DOMParser().parseFromString(await texto("xl/workbook.xml"), "application/xml");
    var rels = new DOMParser().parseFromString(await texto("xl/_rels/workbook.xml.rels"), "application/xml");
    var alvo = {};
    Array.prototype.forEach.call(rels.getElementsByTagName("Relationship"), function (r) { alvo[r.getAttribute("Id")] = r.getAttribute("Target"); });
    var out = {};
    Array.prototype.forEach.call(wb.getElementsByTagNameNS(M, "sheet"), function (s) {
      var rid = s.getAttribute("r:id") || s.getAttributeNS("http://schemas.openxmlformats.org/officeDocument/2006/relationships", "id");
      var t = alvo[rid].replace(/^\//, "");
      out[s.getAttribute("name")] = t.indexOf("xl/") === 0 ? t : "xl/" + t;
    });
    return out;
  }

  async function strings() {
    if (sst) return sst;
    sst = [];
    if (!zip.file("xl/sharedStrings.xml")) return sst;
    var d = new DOMParser().parseFromString(await texto("xl/sharedStrings.xml"), "application/xml");
    Array.prototype.forEach.call(d.getElementsByTagNameNS(M, "si"), function (si) {
      sst.push(Array.prototype.map.call(si.getElementsByTagNameNS(M, "t"), function (t) { return t.textContent; }).join(""));
    });
    return sst;
  }

  async function lerAba(nome) {
    var d = new DOMParser().parseFromString(await texto(abas[nome]), "application/xml"), s = await strings(), out = {};
    Array.prototype.forEach.call(d.getElementsByTagNameNS(M, "c"), function (c) {
      var t = c.getAttribute("t"), f = c.getElementsByTagNameNS(M, "f")[0], v = c.getElementsByTagNameNS(M, "v")[0], val = null;
      if (t === "inlineStr") val = Array.prototype.map.call(c.getElementsByTagNameNS(M, "t"), function (x) { return x.textContent; }).join("");
      else if (!v) val = null;
      else if (t === "s") val = s[+v.textContent];
      else if (t === "str" || t === "e") val = v.textContent;
      else if (t === "b") val = v.textContent === "1";
      else { var n = Number(v.textContent); val = isNaN(n) ? v.textContent : n; }
      if (val === null && !f) return;
      out[c.getAttribute("r")] = { v: val, f: f ? f.textContent : null };
    });
    return out;
  }

  function xmlCelula(end, estilo, valor) {
    var s = estilo !== null && estilo !== undefined ? ' s="' + estilo + '"' : "";
    if (valor === null || valor === undefined || valor === "") return '<c r="' + end + '"' + s + "/>";
    if (typeof valor === "boolean") return '<c r="' + end + '"' + s + ' t="b"><v>' + (valor ? 1 : 0) + "</v></c>";
    if (valor && valor.serial !== undefined) return '<c r="' + end + '"' + s + "><v>" + valor.serial + "</v></c>";
    if (typeof valor === "number") return '<c r="' + end + '"' + s + "><v>" + String(valor) + "</v></c>";
    return '<c r="' + end + '"' + s + ' t="inlineStr"><is><t xml:space="preserve">' + esc(valor) + "</t></is></c>";
  }

  function gravarUma(xml, end, valor) {
    var sp = separar(end), col = sp[0], lin = sp[1];
    var reLinha = new RegExp('<row r="' + lin + '"(?=[\\s>/])[^>]*?(/>|>[\\s\\S]*?</row>)');
    var ml = reLinha.exec(xml);
    if (!ml) {
      var nova = '<row r="' + lin + '">' + xmlCelula(end, null, valor) + "</row>", re = /<row r="(\d+)"/g, m;
      while ((m = re.exec(xml))) if (+m[1] > lin) return xml.slice(0, m.index) + nova + xml.slice(m.index);
      return xml.indexOf("<sheetData/>") >= 0 ? xml.replace("<sheetData/>", "<sheetData>" + nova + "</sheetData>") : xml.replace("</sheetData>", nova + "</sheetData>");
    }
    var linha = ml[0], abertura, corpo;
    if (/\/>$/.test(linha)) { abertura = linha.slice(0, -2) + ">"; corpo = ""; }
    else { var fa = linha.indexOf(">") + 1; abertura = linha.slice(0, fa); corpo = linha.slice(fa, -6); }
    abertura = abertura.replace(/\sspans="[^"]*"/, "");
    var mc = new RegExp('<c r="' + end + '"(?=[\\s>/])[^>]*?(/>|>[\\s\\S]*?</c>)').exec(corpo);
    if (mc) {
      var antiga = mc[0];
      if (/<f[\s>/]/.test(antiga)) throw new ErroApi(500, { erro: "Gravação recusada para proteger a planilha: " + end + " tem fórmula." });
      var ms = /\ss="(\d+)"/.exec(antiga.slice(0, antiga.indexOf(">") + 1));
      corpo = corpo.slice(0, mc.index) + xmlCelula(end, ms ? ms[1] : null, valor) + corpo.slice(mc.index + antiga.length);
    } else {
      var alvo = colNum(col), pos = corpo.length, rc = /<c r="([A-Z]+)\d+"/g, x;
      while ((x = rc.exec(corpo))) if (colNum(x[1]) > alvo) { pos = x.index; break; }
      corpo = corpo.slice(0, pos) + xmlCelula(end, null, valor) + corpo.slice(pos);
    }
    return xml.slice(0, ml.index) + abertura + corpo + "</row>" + xml.slice(ml.index + linha.length);
  }

  async function gravarCelulas(aba, valores) {
    var xml = await texto(abas[aba]);
    Object.keys(valores).forEach(function (e) { xml = gravarUma(xml, e, valores[e]); });
    definir(abas[aba], xml);
    var wb = await texto("xl/workbook.xml");
    if (wb.indexOf("fullCalcOnLoad") < 0) {
      wb = wb.indexOf("<calcPr") >= 0 ? wb.replace("<calcPr", '<calcPr fullCalcOnLoad="1"') : wb.replace("</workbook>", '<calcPr fullCalcOnLoad="1"/></workbook>');
      definir("xl/workbook.xml", wb);
    }
  }

  async function lerTabela(aba) {
    if (!abas[aba]) return [];
    var cel = await lerAba(aba), linhas = {};
    Object.keys(cel).forEach(function (e) { var s = separar(e); (linhas[s[1]] = linhas[s[1]] || {})[colNum(s[0])] = cel[e].v; });
    return Object.keys(linhas).map(Number).sort(function (a, b) { return a - b; }).map(function (l) {
      var mx = Math.max.apply(null, Object.keys(linhas[l]).map(Number)), r = [];
      for (var i = 1; i <= mx; i++) r.push(linhas[l][i] === undefined ? null : linhas[l][i]);
      return r;
    });
  }

  function escreverTabela(aba, linhas) {
    var nc = Math.max.apply(null, linhas.map(function (l) { return l.length; }).concat([1]));
    var rows = linhas.map(function (linha, i) {
      return '<row r="' + (i + 1) + '">' + linha.map(function (v, j) { return v === null || v === undefined || v === "" ? "" : xmlCelula(numCol(j + 1) + (i + 1), null, v); }).join("") + "</row>";
    }).join("");
    var cols = ""; for (var j = 1; j <= nc; j++) cols += '<col min="' + j + '" max="' + j + '" width="22" customWidth="1"/>';
    definir(abas[aba], '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<worksheet xmlns="' + M + '" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
      '<dimension ref="A1:' + numCol(nc) + Math.max(linhas.length, 1) + '"/><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>' +
      '<sheetFormatPr defaultRowHeight="15"/><cols>' + cols + "</cols><sheetData>" + rows + '</sheetData><pageMargins left="0.7" right="0.7" top="0.75" bottom="0.75" header="0.3" footer="0.3"/></worksheet>');
  }

  async function criarAba(aba) {
    var nums = Object.keys(zip.files).map(function (n) { var m = /^xl\/worksheets\/sheet(\d+)\.xml$/.exec(n); return m ? +m[1] : 0; });
    var n = Math.max.apply(null, nums) + 1, caminho = "xl/worksheets/sheet" + n + ".xml";
    var rels = await texto("xl/_rels/workbook.xml.rels");
    var rid = "rId" + (Math.max.apply(null, (rels.match(/Id="rId(\d+)"/g) || []).map(function (x) { return +x.replace(/\D/g, ""); })) + 1);
    definir("xl/_rels/workbook.xml.rels", rels.replace("</Relationships>", '<Relationship Id="' + rid + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet' + n + '.xml"/></Relationships>'));
    var wb = await texto("xl/workbook.xml");
    var sid = Math.max.apply(null, (wb.match(/<sheet [^>]*sheetId="(\d+)"/g) || []).map(function (x) { return +/sheetId="(\d+)"/.exec(x)[1]; })) + 1;
    var pref = /xmlns:(\w+)="http:\/\/schemas\.openxmlformats\.org\/officeDocument\/2006\/relationships"/.exec(wb)[1];
    definir("xl/workbook.xml", wb.replace("</sheets>", '<sheet name="' + esc(aba) + '" sheetId="' + sid + '" ' + pref + ':id="' + rid + '"/></sheets>'));
    var ct = await texto("[Content_Types].xml");
    definir("[Content_Types].xml", ct.replace("</Types>", '<Override PartName="/' + caminho + '" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>'));
    abas[aba] = caminho;
    escreverTabela(aba, []);
  }

  async function acrescentarLinha(aba, cabecalho, valores) {
    if (!abas[aba]) await criarAba(aba);
    var linhas = await lerTabela(aba);
    if (!linhas.length) linhas = [cabecalho];
    else if (cabecalho.length >= linhas[0].length) linhas[0] = cabecalho;
    linhas.push(valores);
    escreverTabela(aba, linhas);
  }

  async function persistir() {
    versao = Date.now();
    try { localStorage.setItem(CHAVE, JSON.stringify({ zip: await zip.generateAsync({ type: "base64", compression: "DEFLATE" }), versao: versao })); }
    catch (e) { /* sem espaço no navegador: a demonstração continua só na memória */ }
  }

  // ------------------------------------------------------------ carregar
  async function garantir() {
    if (zip) return;
    if (carregando) return carregando;
    carregando = (async function () {
      cfg = await (await fetch("mapeamento.json")).json();
      var salvo = null;
      try { salvo = JSON.parse(localStorage.getItem(CHAVE) || "null"); } catch (e) { salvo = null; }
      if (salvo && salvo.zip) { zip = await JSZip.loadAsync(salvo.zip, { base64: true }); versao = salvo.versao; abas = await mapearAbas(); return; }
      var r;
      try { r = await fetch("planilha-modelo.xlsx"); } catch (e) { throw new ErroRede("Sem conexão para baixar a planilha de demonstração."); }
      zip = await JSZip.loadAsync(await r.arrayBuffer());
      abas = await mapearAbas();
      await gravarCelulas(cfg.aba, (function () { var o = {}; o[cfg.celulaData] = { serial: isoParaSerial(hojeISO()) }; return o; })());
      await persistir();
    })();
    try { await carregando; } finally { carregando = null; }
  }

  // ------------------------------------------------------------ regras (como servidor/servico.py)
  var COLUNAS_TRIAGEM = [
    ["registradoEm", "Registrado em"], ["preenchidoPor", "Preenchido por"], ["destino", "Gravado em"], ["prontuario", "Prontuário"],
    ["nome", "Nome"], ["leito", "Leito"], ["visita", "Data da triagem"], ["nascimento", "Data de nascimento"], ["idade", "Idade"],
    ["sexo", "Sexo"], ["peso", "Peso (kg)"], ["tipoPeso", "Tipo de peso"], ["metodoPeso", "Como o peso foi obtido"], ["altura", "Altura (m)"],
    ["tipoAltura", "Tipo de altura"], ["imc", "IMC"], ["pp", "%PP (fórmula da planilha)"], ["q1", "F1: IMC < 20,5?"],
    ["q2", "F1: Perda de peso em 3 meses?"], ["q3", "F1: Redução da ingestão na última semana?"],
    ["q4", "F1: Doença grave, mau estado geral ou UTI?"], ["q5", "Cirurgia de grande porte iniciada/programada?"],
    ["estado", "F2: Prejuízo do estado nutricional (0-3)"], ["gravidade", "F2: Gravidade da doença (0-3)"], ["pontoIdade", "+1 idade ≥ 70"],
    ["escoreTotal", "Escore total"], ["resultado", "Resultado"], ["reavaliacao", "Próxima reavaliação"], ["versaoApp", "Versão do app"],
    ["instrumento", "Instrumento"], ["sk1", "SK1: Parece ter déficit nutricional/desnutrição?"],
    ["sk2", "SK2: Doença de alto risco ou cirurgia de grande porte? (2 pts)"], ["sk3", "SK3: Ingestão reduzida ou perdas nos últimos dias?"],
    ["sk4", "SK4: Perda de peso ou ganho insuficiente?"], ["nivelRisco", "Nível de risco (STRONGkids)"]
  ];
  var EXTRAS = ["nascimento", "sexo", "metodoPeso", "tipoAltura", "q1", "q2", "q3", "q4", "q5", "estado", "gravidade", "sk1", "sk2", "sk3", "sk4"];

  function digitos(v) { if (typeof v === "number" && Number.isInteger(v)) v = String(v); return String(v === null || v === undefined ? "" : v).replace(/\D/g, ""); }
  function end(c, s) { return c.coluna + (s + c.linha); }
  function paraApp(c, v) {
    if (v === null || v === undefined) return null;
    if (c.tipo === "data") return typeof v === "number" ? serialParaIso(v) : String(v);
    if (c.tipo === "numero") return typeof v === "number" ? v : (isNaN(Number(String(v).replace(",", "."))) ? String(v) : Number(String(v).replace(",", ".")));
    if (c.key === "prontuario") return digitos(v) || String(v);
    return String(v);
  }
  function paraPlanilha(c, v) {
    if (v === null || v === undefined || (typeof v === "string" && v.trim() === "")) return null;
    if (c.tipo === "data") return { serial: isoParaSerial(String(v)) };
    if (c.tipo === "numero") return Number(String(v).replace(",", "."));
    return String(v);
  }
  function iguais(c, a, b) {
    var va = a === null || a === undefined || a === "", vb = b === null || b === undefined || b === "";
    if (va && vb) return true;
    if (c.tipo === "numero" && !isNaN(Number(a)) && !isNaN(Number(b))) return Math.abs(Number(a) - Number(b)) < 1e-9;
    return String(a).trim() === String(b).trim();
  }

  async function opcoes() {
    var lista = await lerAba(cfg.abaListas), out = {};
    Object.keys(cfg.listas).forEach(function (k) {
      out[k] = expandir(cfg.listas[k]).map(function (e) { return lista[e] && lista[e].v; })
        .filter(function (v) { return v !== null && v !== undefined && String(v).replace(/[  ]/g, "") !== ""; }).map(String);
    });
    return out;
  }

  function blocos(nutri) {
    return cfg.blocos.map(function (s) {
      var b = { s: s, leito: String((nutri[cfg.colunaLeito + s] || {}).v || ""), campos: {}, formulas: {} };
      cfg.campos.forEach(function (c) { b.campos[c.key] = paraApp(c, (nutri[end(c, s)] || {}).v); });
      return b;
    });
  }

  async function triagens() {
    var linhas = await lerTabela(cfg.abaTriagens);
    if (linhas.length < 2) return {};
    var rk = {}; COLUNAS_TRIAGEM.forEach(function (x) { rk[x[1]] = x[0]; });
    var ch = linhas[0].map(function (h) { return rk[String(h)]; }), ult = {};
    linhas.slice(1).forEach(function (l) {
      var reg = {}; ch.forEach(function (k, i) { if (k) reg[k] = l[i] === undefined ? null : l[i]; });
      var p = digitos(reg.prontuario);
      if (!p) return;
      if (typeof reg.nascimento === "string" && /^\d{2}\/\d{2}\/\d{4}$/.test(reg.nascimento)) reg.nascimento = reg.nascimento.split("/").reverse().join("-");
      var o = {}; EXTRAS.concat(["registradoEm", "preenchidoPor"]).forEach(function (k) { o[k] = reg[k] === undefined ? null : reg[k]; });
      ult[p] = o;
    });
    return ult;
  }

  function linhaTriagem(t, destino) {
    t = Object.assign({}, t, { registradoEm: agoraBR(), destino: destino, versaoApp: "0.2-web" });
    return COLUNAS_TRIAGEM.map(function (x) {
      var v = t[x[0]];
      if (typeof v === "boolean") v = v ? "Sim" : "Não";
      if (["nascimento", "visita", "reavaliacao"].indexOf(x[0]) >= 0 && v && /^\d{4}-\d{2}-\d{2}/.test(v)) v = br(v.slice(0, 10));
      return v === undefined ? null : v;
    });
  }

  function nomeArquivo(nutri) {
    var d = (nutri[cfg.celulaData] || {}).v, iso = typeof d === "number" ? serialParaIso(d) : hojeISO();
    return "TX_" + br(iso).replace(/\//g, ".") + ".xlsx";
  }

  var api = {
    modo: "navegador",

    arquivos: async function () {
      await garantir();
      var nutri = await lerAba(cfg.aba), nome = nomeArquivo(nutri);
      var d = (nutri[cfg.celulaData] || {}).v;
      return { arquivos: [{ arquivo: nome, data: typeof d === "number" ? serialParaIso(d) : null }], padrao: nome, hoje: hojeISO() };
    },

    mapa: async function () {
      await garantir();
      var nutri = await lerAba(cfg.aba), d = (nutri[cfg.celulaData] || {}).v, pend = await lerTabela(cfg.abaPendencias);
      return { arquivo: nomeArquivo(nutri), versao: versao, dataMapa: typeof d === "number" ? serialParaIso(d) : d,
        clinica: (nutri[cfg.celulaClinica] || {}).v, blocos: blocos(nutri), opcoes: await opcoes(), triagens: await triagens(),
        pendencias: Math.max(pend.length - 1, 0), bloqueio: null };
    },

    salvar: async function (dados) {
      await garantir();
      var s = +dados.s, campos = {}, alt = dados.alteracoes || {}, forcar = dados.forcar || [];
      cfg.campos.forEach(function (c) { campos[c.key] = c; });
      if (cfg.blocos.indexOf(s) < 0) throw new ErroApi(400, { erro: "Bloco de leito inválido." });
      var nutri = await lerAba(cfg.aba), bloco = blocos(nutri).filter(function (b) { return b.s === s; })[0];
      var ops = await opcoes();
      Object.keys(alt).forEach(function (k) {
        var c = campos[k], novo = alt[k].depois;
        if (!c) throw new ErroApi(400, { erro: "Campo desconhecido: " + k });
        if (c.tipo === "lista" && novo !== null && novo !== "" && ops[c.lista].indexOf(novo) < 0) throw new ErroApi(400, { erro: "“" + novo + "” não é uma opção válida para " + c.rotulo + "." });
      });
      var conflitos = Object.keys(alt).filter(function (k) {
        var agora = bloco.campos[k];
        return !iguais(campos[k], agora, alt[k].antes) && !iguais(campos[k], agora, alt[k].depois) && forcar.indexOf(k) < 0;
      }).map(function (k) { return { key: k, rotulo: campos[k].rotulo, noApp: alt[k].depois, antesNoApp: alt[k].antes, naPlanilha: bloco.campos[k] }; });
      if (conflitos.length) throw new ErroApi(409, { erro: "Alguém alterou estes campos na planilha enquanto você preenchia.", conflitos: conflitos });
      var valores = {};
      Object.keys(alt).forEach(function (k) { valores[end(campos[k], s)] = paraPlanilha(campos[k], alt[k].depois); });
      if (Object.keys(valores).length) await gravarCelulas(cfg.aba, valores);
      if (dados.triagem) {
        var t = Object.assign({}, dados.triagem, { preenchidoPor: dados.preenchidoPor, leito: bloco.leito });
        await acrescentarLinha(cfg.abaTriagens, COLUNAS_TRIAGEM.map(function (x) { return x[1]; }), linhaTriagem(t, "Nutri – leito " + bloco.leito));
      }
      await persistir();
      nutri = await lerAba(cfg.aba);
      return { ok: true, bloco: blocos(nutri).filter(function (b) { return b.s === s; })[0], celulasGravadas: Object.keys(valores).sort(), backup: null, versao: versao };
    },

    pendencia: async function (dados) {
      await garantir();
      var c = dados.campos || {};
      if (!digitos(c.prontuario) || !String(c.nome || "").trim()) throw new ErroApi(400, { erro: "Para registrar uma pendência, informe prontuário e nome completo." });
      var cab = ["Registrado em", "Preenchido por", "Situação", "Leito informado", "Motivo"].concat(cfg.campos.map(function (x) { return x.rotulo; }));
      var linha = [agoraBR(), dados.preenchidoPor, "Aguardando encaixe no mapa", dados.leitoInformado, "Prontuário e nome não encontrados no mapa do dia"]
        .concat(cfg.campos.map(function (x) {
          var v = c[x.key];
          if (v === null || v === undefined || v === "") return null;
          return x.tipo === "data" ? br(String(v).slice(0, 10)) : x.tipo === "numero" ? Number(String(v).replace(",", ".")) : String(v);
        }));
      await acrescentarLinha(cfg.abaPendencias, cab, linha);
      if (dados.triagem) await acrescentarLinha(cfg.abaTriagens, COLUNAS_TRIAGEM.map(function (x) { return x[1]; }),
        linhaTriagem(Object.assign({}, dados.triagem, { preenchidoPor: dados.preenchidoPor, leito: dados.leitoInformado }), "Pendências"));
      await persistir();
      return { ok: true, backup: null };
    },

    /** Texto da aba de evolução do leito (951…977), com os valores atuais da Nutri. */
    evolucao: async function (arquivo, s) {
      await garantir();
      var alvo = "Nutri!C" + s, aba = null;
      var nomes = Object.keys(abas).filter(function (a) { return /^\d+$/.test(a); });
      for (var i = 0; i < nomes.length && !aba; i++) {
        var cel = await lerAba(nomes[i]);
        if (Object.keys(cel).some(function (e) { return (cel[e].f || "").replace(/\$/g, "") === alvo; })) aba = nomes[i];
      }
      if (!aba) throw new ErroApi(404, { erro: "Este leito não tem aba de evolução na planilha." });
      var nutri = await lerAba(cfg.aba), evo = await lerAba(aba), porLinha = {};
      function valorNutri(endr, prof) {
        var d = nutri[endr];
        if (!d) return null;
        if (!d.f) return d.v;
        if (prof > 3) return null;
        var faltou = false;
        var conta = d.f.replace(/[A-Z]+\d+/g, function (r) {
          var v = valorNutri(r, prof + 1);
          if (typeof v !== "number") { faltou = true; return "0"; }
          return "(" + v + ")";
        });
        if (faltou || !/^[0-9.+\-*/() eE]+$/.test(conta)) return null;
        try { var x = Function('"use strict"; return (' + conta + ");")(); return isFinite(x) ? x : null; } catch (e) { return null; }
      }
      function fmt(v) {
        if (v === null || v === undefined || (typeof v === "string" && v.trim() === "")) return "";
        if (typeof v === "boolean") return v ? "Sim" : "Não";
        if (typeof v === "number") return Number.isInteger(v) ? String(v) : v.toFixed(2).replace(/0+$/, "").replace(/\.$/, "").replace(".", ",");
        return String(v).trim();
      }
      Object.keys(evo).forEach(function (e) {
        var sp = separar(e), f = (evo[e].f || "").replace(/\$/g, ""), m = /^Nutri!([A-Z]+\d+)$/.exec(f);
        var v = m ? valorNutri(m[1], 0) : (f ? null : evo[e].v);
        (porLinha[sp[1]] = porLinha[sp[1]] || {})[colNum(sp[0])] = v;
      });
      var linhas = Object.keys(porLinha).map(Number).sort(function (a, b) { return a - b; }).map(function (l) {
        var cols = porLinha[l], ks = Object.keys(cols).map(Number).sort(function (a, b) { return a - b; });
        return { linha: l, rotulo: fmt(cols[1]), valores: ks.filter(function (k) { return k !== 1; }).map(function (k) { return fmt(cols[k]); }) };
      });
      return { aba: aba, linhas: linhas };
    },

    buscarNoSistemaHospitalar: function (prontuario) { return raiz.SistemaSimulado ? raiz.SistemaSimulado.buscar(prontuario) : Promise.resolve(null); },

    /** Gera o .xlsx preenchido e baixa no aparelho. */
    baixarPlanilha: async function () {
      await garantir();
      var nome = nomeArquivo(await lerAba(cfg.aba));
      var blob = await zip.generateAsync({ type: "blob", compression: "DEFLATE", mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
      var a = document.createElement("a");
      a.href = URL.createObjectURL(blob); a.download = nome;
      document.body.appendChild(a); a.click();
      setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 2000);
      return nome;
    },

    /** Volta a planilha de demonstração ao início (6 pacientes sem triagem). */
    recomecar: async function () {
      try { localStorage.removeItem(CHAVE); } catch (e) { /* */ }
      Object.keys(localStorage).forEach(function (k) { if (/^(rascunho:|mapa:|fila$)/.test(k)) localStorage.removeItem(k); });
      zip = null; sst = null; abas = null;
      await garantir();
    },

    /** Só para os testes automáticos: grava células como se alguém editasse no Excel. */
    _editarComoExcel: async function (valores) { await garantir(); await gravarCelulas(cfg.aba, valores); await persistir(); }
  };

  raiz.Dados = api;
  raiz.ErroRede = ErroRede;
  raiz.ErroApi = ErroApi;
})(this);
