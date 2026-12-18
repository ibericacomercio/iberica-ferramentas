/* Leitura de código de barras de um quadro da câmera.
   Android (Chrome): usa o leitor do próprio navegador (BarcodeDetector), que é rápido e acha o código em
   qualquer posição. iPhone (Safari) e onde o navegador não tem leitor: usa a ZXing.
   Etiqueta da Ibérica: Code 39, só números, impresso na vertical. 5 primeiros dígitos = código do produto
   (no COP com P na frente); o resto = número do lote, gravado sem a letra. */
(function () {
  var FORMATOS_NATIVOS = ['code_39', 'code_128', 'ean_13', 'ean_8', 'itf'];
  var nativo = null;           // BarcodeDetector, quando existe e lê Code 39
  var usarNativo = false;
  var vezNat = 0;

  window.prepararLeitor = function () {
    if (!('BarcodeDetector' in window) || !window.BarcodeDetector.getSupportedFormats) return Promise.resolve(nomeLeitor());
    return window.BarcodeDetector.getSupportedFormats().then(function (f) {
      var aceitos = FORMATOS_NATIVOS.filter(function (x) { return f.indexOf(x) >= 0; });
      if (aceitos.indexOf('code_39') >= 0) { nativo = new window.BarcodeDetector({ formats: aceitos }); usarNativo = true; }
      return nomeLeitor();
    }).catch(function () { return nomeLeitor(); });
  };
  function nomeLeitor() { return usarNativo ? 'leitor do navegador' : (window.ZXing ? 'ZXing' : 'nenhum'); }

  /* ---------- ZXing ---------- */
  var Z = window.ZXing, leitor = null, giro = document.createElement('canvas'), faixa = document.createElement('canvas'), vez = 0;
  if (Z) {
    var dicas = new Map();
    // só Code 39 e Code 128: com EAN e ITF na lista, a ZXing "achava" códigos que não existem nas barras da etiqueta
    dicas.set(Z.DecodeHintType.POSSIBLE_FORMATS, [Z.BarcodeFormat.CODE_39, Z.BarcodeFormat.CODE_128]);
    dicas.set(Z.DecodeHintType.TRY_HARDER, true);
    leitor = new Z.MultiFormatReader();
    leitor.setHints(dicas);
  }
  function tentar(canvas) {
    var fonte = new Z.HTMLCanvasElementLuminanceSource(canvas), modos = window.__binarizadores || ['H'];
    for (var b = 0; b < modos.length; b++) {
      try {
        // dois jeitos de separar barra de fundo: por região (bom com sombra) e pela linha toda (bom com barra fina)
        var bmp = new Z.BinaryBitmap(modos[b] === 'H' ? new Z.HybridBinarizer(fonte) : new Z.GlobalHistogramBinarizer(fonte));
        // decodeWithState: usa as dicas acima (só código de barras). O decode() sem dicas voltava a aceitar tudo e lia o
        // QR code do site, que as etiquetas novas trazem, no lugar do código de barras (18/12/2026).
        var r = leitor.decodeWithState(bmp);
        // leitura que não é só número (barras lidas pela metade) não vale: segue procurando, sem dar erro na tela
        if (/^\d{6,}$/.test(String(r.getText()).replace(/\*/g, '').trim())) return { texto: r.getText(), formato: Z.BarcodeFormat[r.getBarcodeFormat()] };
      } catch (e) {} finally { leitor.reset(); }
    }
    return null;
  }
  function girar(canvas) {
    giro.width = canvas.height; giro.height = canvas.width;
    var g = giro.getContext('2d', { willReadFrequently: true });
    g.setTransform(1, 0, 0, 1, 0, 0); g.translate(giro.width, 0); g.rotate(Math.PI / 2); g.drawImage(canvas, 0, 0);
    return giro;
  }
  function pedaco(canvas, inicio) {   // faixa de 45% da altura: a ZXing só procura perto do meio da imagem
    faixa.width = canvas.width; faixa.height = Math.round(canvas.height * 0.45);
    faixa.getContext('2d', { willReadFrequently: true }).drawImage(canvas, 0, Math.round(canvas.height * inicio),
      canvas.width, faixa.height, 0, 0, faixa.width, faixa.height);
    return faixa;
  }
  // A ZXing só lê barras quase retas (uns 10° para cada lado). Para o código na diagonal, cada quadro também tenta
  // a imagem girada em dois ângulos, alternando entre ±45°, ±25° e ±65°: em três quadros cobre todas as inclinações.
  var ANGULOS = [[45, -45], [25, -25], [65, -65]], inclinado = document.createElement('canvas'), vezAng = 0;
  function inclinar(canvas, graus) {   // gira sem cortar os cantos: a etiqueta perto da câmera ocupa a tela toda
    var a = graus * Math.PI / 180, c = Math.abs(Math.cos(a)), s = Math.abs(Math.sin(a));
    var w = canvas.width * c + canvas.height * s, h = canvas.width * s + canvas.height * c, k = Math.min(1, 1800 / Math.max(w, h));
    inclinado.width = Math.round(w * k); inclinado.height = Math.round(h * k);
    var g = inclinado.getContext('2d', { willReadFrequently: true });
    g.setTransform(1, 0, 0, 1, 0, 0); g.fillStyle = '#808080'; g.fillRect(0, 0, inclinado.width, inclinado.height);   // cinza: com branco nos cantos a ZXing falha
    g.translate(inclinado.width / 2, inclinado.height / 2); g.rotate(a); g.scale(k, k);
    g.drawImage(canvas, -canvas.width / 2, -canvas.height / 2);
    return inclinado;
  }
  window.lerCanvas = function (canvas) {   // ZXing, síncrono
    if (!leitor) return null;
    var r = tentar(canvas); if (r) return r;
    var deitado = girar(canvas);
    r = tentar(deitado); if (r) return r;
    var par = ANGULOS[vezAng++ % ANGULOS.length];
    r = tentar(inclinar(canvas, par[0])); if (r) return r;
    r = tentar(inclinar(canvas, par[1])); if (r) return r;
    var pos = [0, 0.55, 0.275], p = pos[vez % 3], base = (Math.floor(vez / 3) % 2) ? deitado : canvas;
    vez++;
    return tentar(pedaco(base, p));
  };

  /* ---------- leitura de um quadro: nativo primeiro, ZXing se não houver ---------- */
  window.lerQuadro = function (canvas) {
    if (usarNativo) {
      return nativo.detect(canvas).then(function (achados) {
        if (achados && achados.length) return { texto: achados[0].rawValue, formato: achados[0].format };
        // o leitor do navegador costuma achar em qualquer ângulo; se não achou, tenta o quadro girado 45° (um lado por vez)
        return nativo.detect(inclinar(canvas, (vezNat++ % 2) ? -45 : 45)).then(function (a2) {
          return a2 && a2.length ? { texto: a2[0].rawValue, formato: a2[0].format } : null;
        });
      }).catch(function () { usarNativo = false; return window.lerCanvas(canvas); });
    }
    return Promise.resolve(window.lerCanvas(canvas));
  };

  window.interpretarCodigo = function (texto) {
    var t = String(texto || '').replace(/\*/g, '').trim();
    if (!/^\d{6,}$/.test(t)) return { valido: false, bruto: t };
    return { valido: true, bruto: t, produto: 'P' + t.slice(0, 5), lote: t.slice(5) };   // só os números: a letra do lote (C, D…) não vem no código de barras (Luis, 18/12/2026)
  };
})();
