/* Service worker: guarda as telas do app no celular para abrir mesmo sem rede.
 * Os dados da planilha (/api) nunca são guardados aqui: o app salva o rascunho
 * e a última cópia do mapa por conta própria, e só no próprio aparelho. */
var VERSAO = "triagem-web-v8";
var ARQUIVOS = ["./", "index.html", "estilos.css", "calculos.js", "sistema-simulado.js", "dados-navegador.js", "jszip.min.js", "planilha-modelo.xlsx", "app.js",
  "mapeamento.json", "manifest.webmanifest", "icones/icone.svg", "icones/logo-huwc.png", "icones/icone-192.png", "icones/icone-512.png"];

self.addEventListener("install", function (e) {
  e.waitUntil(caches.open(VERSAO).then(function (c) { return c.addAll(ARQUIVOS); }).then(function () { return self.skipWaiting(); }));
});
self.addEventListener("activate", function (e) {
  e.waitUntil(caches.keys().then(function (ks) {
    return Promise.all(ks.filter(function (k) { return k !== VERSAO; }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});
self.addEventListener("fetch", function (e) {
  var url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.pathname.indexOf("/api/") === 0) return; // rede direta
  // rede primeiro (pega versões novas), cache se estiver offline
  e.respondWith(fetch(e.request).then(function (r) {
    var copia = r.clone();
    caches.open(VERSAO).then(function (c) { c.put(e.request, copia); });
    return r;
  }).catch(function () { return caches.match(e.request, { ignoreSearch: true }); }));
});
