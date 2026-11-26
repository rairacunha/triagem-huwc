/*
 * SISTEMA DO HOSPITAL SIMULADO (só para a demonstração).
 * Faz o papel do AGHU: dado um prontuário, devolve os dados do paciente.
 * Todos os pacientes abaixo são FICTÍCIOS. Quando a TI liberar a consulta real,
 * este arquivo sai e Dados.buscarNoSistemaHospitalar() passa a consultar o AGHU.
 */
(function (raiz) {
  "use strict";
  function diasAtras(n) { var d = new Date(); d.setDate(d.getDate() - n); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 10); }
  var PACIENTES = {
    "2000001": { nome: "HELENA TESTE MARTINS", nascimento: "1948-04-02", sexo: "Feminino", leito: "115-956", servico: "TXR",
      diagnostico: "FICTÍCIO – Pós-TX renal, internada para ajuste de imunossupressão" },
    "2000002": { nome: "JOSE TESTE FERREIRA", nascimento: "1979-09-21", sexo: "Masculino", leito: "116-958", servico: "TXH",
      diagnostico: "FICTÍCIO – Avaliação pré-transplante hepático" },
    "2000003": { nome: "LARA TESTE MENEZES", nascimento: "2015-02-11", sexo: "Feminino", leito: "116-959", servico: "TXR",
      diagnostico: "FICTÍCIO – Pediatria, pós-TX renal" }
  };
  raiz.SistemaSimulado = {
    nome: "AGHU (simulado)",
    buscar: function (prontuario) {
      var p = PACIENTES[String(prontuario || "").replace(/\D/g, "")];
      if (!p) return Promise.resolve(null);
      return new Promise(function (ok) { setTimeout(function () { ok(Object.assign({ prontuario: String(prontuario), admissao: diasAtras(1) }, p)); }, 400); });
    }
  };
})(this);
