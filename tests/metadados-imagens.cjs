const assert = require('node:assert/strict');
const { readFileSync, readdirSync } = require('node:fs');
const { join, relative, resolve } = require('node:path');
const { test } = require('node:test');
const { inflateSync } = require('node:zlib');

const raiz = resolve(__dirname, '..');
const diretoriosGerados = new Set(['.git', '.expo', 'node_modules', 'target']);
const assinaturaPng = Buffer.from('89504e470d0a1a0a', 'hex');
const tiposMetadadosPng = new Set(['caBX', 'eXIf', 'tEXt', 'zTXt', 'iTXt', 'iCCP']);
const mencao = /claude|anthropic|codex|openai|chatgpt|gpt-|copilot|gemini|generated with|co-authored-by|ai-generated|gerado por ia|assistente de ia|\b(?:aider|windsurf|tabnine|codeium|devin|deepseek|qwen|ollama|midjourney|stable diffusion|dall[·. -]?e|adobe firefly|amazon q|roo code|cursor (?:ai|editor|agent))\b/i;

function* imagens(diretorio) {
  for (const entrada of readdirSync(diretorio, { withFileTypes: true })) {
    const caminho = join(diretorio, entrada.name);
    if (entrada.isDirectory() && !diretoriosGerados.has(entrada.name)) {
      yield* imagens(caminho);
    }
    if (entrada.isFile() && /\.(?:png|jpe?g)$/i.test(entrada.name)) {
      yield caminho;
    }
  }
}

function descompactarMetadadosPng(tipo, dados) {
  if (tipo === 'zTXt' || tipo === 'iCCP') {
    return inflateSync(dados.subarray(dados.indexOf(0) + 2));
  }
  if (tipo === 'iTXt') {
    const fimChave = dados.indexOf(0);
    if (dados[fimChave + 1] === 1) {
      const fimIdioma = dados.indexOf(0, fimChave + 3);
      const fimTraducao = dados.indexOf(0, fimIdioma + 1);
      return inflateSync(dados.subarray(fimTraducao + 1));
    }
  }
  return null;
}

function* metadadosPng(imagem) {
  for (let inicio = assinaturaPng.length; inicio + 12 <= imagem.length;) {
    const tamanho = imagem.readUInt32BE(inicio);
    const tipo = imagem.toString('ascii', inicio + 4, inicio + 8);
    const fimDados = inicio + 8 + tamanho;
    assert.ok(fimDados + 4 <= imagem.length, 'Chunk PNG truncado');
    if (tipo === 'IEND') return;
    if (tiposMetadadosPng.has(tipo)) {
      const dados = imagem.subarray(inicio + 8, fimDados);
      yield [tipo, dados];
      const descompactado = descompactarMetadadosPng(tipo, dados);
      if (descompactado) yield [tipo, descompactado];
    }
    inicio = fimDados + 4;
  }
  assert.fail('PNG sem chunk IEND');
}

function* metadadosJpeg(imagem) {
  assert.equal(imagem.readUInt16BE(0), 0xffd8, 'Assinatura JPEG inválida');
  for (let inicio = 2; inicio < imagem.length;) {
    // O marcador pode vir depois dos dados de uma varredura JPEG progressiva.
    const prefixo = imagem.indexOf(0xff, inicio);
    if (prefixo === -1 || prefixo + 1 === imagem.length) break;
    const tipo = imagem[prefixo + 1];
    inicio = prefixo + 2;
    if (tipo === 0xff) {
      inicio--;
      continue;
    }
    if (tipo === 0xd9) return;
    if (tipo === 0 || tipo === 1 || (tipo >= 0xd0 && tipo <= 0xd7)) continue;

    const tamanho = imagem.readUInt16BE(inicio);
    const fim = inicio + tamanho;
    assert.ok(tamanho >= 2 && fim <= imagem.length, 'Segmento JPEG truncado');
    if (tipo >= 0xe0 && tipo <= 0xef) {
      yield ['APP' + (tipo - 0xe0), imagem.subarray(inicio + 2, fim)];
    }
    if (tipo === 0xfe) yield ['COM', imagem.subarray(inicio + 2, fim)];
    inicio = fim;
  }
  assert.fail('JPEG sem marcador EOI');
}

function temMencao(dados) {
  if (mencao.test(dados.toString('utf8')) || mencao.test(dados.toString('latin1'))) return true;

  // EXIF e XMP podem carregar texto UTF-16 nos dois alinhamentos de byte.
  for (const alinhamento of [0, 1]) {
    const tamanho = dados.length - alinhamento;
    if (tamanho < 2) continue;
    const pares = dados.subarray(alinhamento, alinhamento + tamanho - tamanho % 2);
    if (mencao.test(pares.toString('utf16le'))) return true;
    if (mencao.test(Buffer.from(pares).swap16().toString('utf16le'))) return true;
  }
  return false;
}

test('imagens do repositório não contêm menções proibidas nos metadados', () => {
  const ocorrencias = [];
  for (const caminho of imagens(raiz)) {
    const imagem = readFileSync(caminho);
    const png = /\.png$/i.test(caminho);
    if (png) assert.ok(imagem.subarray(0, 8).equals(assinaturaPng), relative(raiz, caminho));
    const metadados = png ? metadadosPng(imagem) : metadadosJpeg(imagem);
    const tipos = new Set();
    for (const [tipo, dados] of metadados) {
      if (temMencao(dados)) tipos.add(tipo);
    }
    for (const tipo of tipos) ocorrencias.push(relative(raiz, caminho) + ' [' + tipo + ']');
  }
  assert.deepEqual(ocorrencias.sort(), [], 'Imagens com menção proibida nos metadados');
});
