require('dotenv').config();
const Jimp = require('jimp');
const path = require('path');
const fs = require('fs');

const fontManager = require('./src/modules/elementais/utils/canvas/fontManager');
const catalogDb = require('./src/modules/elementais/db/catalogDb');
const collectionDb = require('./src/modules/elementais/db/collectionDb');

async function executarTesteBanco() {
  console.log('⏳ [1/6] Conectando ao Banco e Carregando Fontes...');
  await fontManager.loadAllFonts();

  const userId = '121823278';
  
  const [allVariants, ownedIdsSet] = await Promise.all([
    catalogDb.getAllVariants(),
    collectionDb.getUserCollectionIds(userId)
  ]);

  if (!allVariants || allVariants.length === 0) {
    return console.log('❌ ERRO: Nenhuma variante encontrada no banco de dados.');
  }

  // ─── PAINEL DE CONTROLE (AJUSTE TUDO AQUI) ───────────────────────
  const CONFIG = {
    // Escurecimento do Fundo Principal (Logo do Fortnite)
    escurecimentoFundoGeral: 5, 
    
    // Intensidade das Skins Bloqueadas (Não obtidas)
    escurecimentoBloqueados: 12, 
    
    // Layout Base
    escalaFinal: 0.40,
    escalaSprite: 0.85,
    margemExterna: 50,     
    espacoEntreItens: 12,  // Deixei ligeiramente mais próximos, igual ao original
    espacoEntreLinhas: 35, 
    alturaNomes: 45       
  };

  const MAPA_CATEGORIAS = {
    basico: { card: { x: 0, y: 283, largura: 501, altura: 527 }, header: { x: 0, y: 0, largura: 501, altura: 283 } },
    dourado: { card: { x: 503, y: 283, largura: 501, altura: 527 }, header: { x: 503, y: 0, largura: 501, altura: 283 } },
    cheat: { card: { x: 1006, y: 283, largura: 501, altura: 527 }, header: { x: 1006, y: 0, largura: 501, altura: 283 } }
  };
  // ─────────────────────────────────────────────────────────────────

  const tilesetPath = path.join(__dirname, 'src', 'assets', 'images', 'ui', 'tileset', 'categorias.png');
  // Ajustado para usar o novo arquivo do cadeado
  const cadeadoPath =  path.join(__dirname, 'src', 'assets', 'images', 'ui', 'lock.png'); 
  const outputPath = path.join(__dirname, 'resultado_colecao_db.png');

  try {
    const tileset = await Jimp.read(tilesetPath);
    
    let cadeadoImg = null;
    if (fs.existsSync(cadeadoPath)) {
      cadeadoImg = await Jimp.read(cadeadoPath);
      cadeadoImg.scaleToFit(32, 32); // Tamanho ideal para encaixar na borda inferior
    } else {
      console.log('⚠️ AVISO: lock.png não encontrado na raiz do projeto!');
    }

    const fontNomeCard = fontManager.getFontBySize(34);
    const fontCatTitulo = fontManager.getFontBySize(50); 

    const categoriasOrdem = ['basico', 'dourado', 'cheat'];
    const linhasRenderizaveis = [];
    let maiorQuantidadeItens = 0;

    for (const catCode of categoriasOrdem) {
      const itens = allVariants.filter(v => (v.category_code || '').toLowerCase() === catCode && v.is_active === 1);
      if (itens.length > 0) {
        itens.sort((a, b) => {
          const nomeA = (a.sprite_name || '').toLowerCase();
          const nomeB = (b.sprite_name || '').toLowerCase();
          return nomeA.localeCompare(nomeB);
        });

        if (itens.length > maiorQuantidadeItens) maiorQuantidadeItens = itens.length;
        linhasRenderizaveis.push({ codigo: catCode, itens: itens });
      }
    }

    if (linhasRenderizaveis.length === 0) return console.log('❌ Nenhuma categoria encontrada.');

    console.log('📏 [2/6] Calculando dimensões...');
    const headerTeste = tileset.clone().crop(0, 0, 501, 283).scale(CONFIG.escalaFinal);
    const cardTeste = tileset.clone().crop(0, 283, 501, 527).scale(CONFIG.escalaFinal);

    const alturaLinha = Math.max(headerTeste.bitmap.height, cardTeste.bitmap.height) + CONFIG.alturaNomes;
    const alturaTotal = (alturaLinha * linhasRenderizaveis.length) + (CONFIG.espacoEntreLinhas * (linhasRenderizaveis.length - 1)) + (CONFIG.margemExterna * 2);
    
    const larguraConteudoMax = headerTeste.bitmap.width + (CONFIG.espacoEntreItens * 2) + (maiorQuantidadeItens * cardTeste.bitmap.width) + (Math.max(0, maiorQuantidadeItens - 1) * CONFIG.espacoEntreItens);
    const larguraTotal = CONFIG.margemExterna + larguraConteudoMax + CONFIG.margemExterna;

    const mosaico = new Jimp(larguraTotal, alturaTotal, 0x00000000);

    console.log('🌌 [3/6] Aplicando Fundo Global...');
    let globalBgPath = path.join(__dirname, 'src', 'assets', 'images', 'background', 'bg-h.png'); 
    if (!fs.existsSync(globalBgPath)) globalBgPath = path.join(__dirname, 'src', 'assets', 'images', 'background', 'basico.png');
    
    if (fs.existsSync(globalBgPath)) {
      const globalBg = await Jimp.read(globalBgPath);
      globalBg.cover(larguraTotal, alturaTotal);
      
      if (CONFIG.escurecimentoFundoGeral > 0) {
        globalBg.color([{ apply: 'darken', params: [CONFIG.escurecimentoFundoGeral] }]); 
      }
      mosaico.composite(globalBg, 0, 0);
    }

    console.log('⚙️ [4/6] Processando Layout e Sprites...');
    
    for (let i = 0; i < linhasRenderizaveis.length; i++) {
      const linha = linhasRenderizaveis[i];
      const coords = MAPA_CATEGORIAS[linha.codigo];
      if (!coords) continue;

      const yInicialLinha = CONFIG.margemExterna + (i * (alturaLinha + CONFIG.espacoEntreLinhas));
      const baseYCards = yInicialLinha + CONFIG.alturaNomes;
      const baseYHeader = baseYCards + (cardTeste.bitmap.height - headerTeste.bitmap.height) / 2;

      // ─── 1. HEADER DA LINHA (Colado direto no mosaico) ───
      let headerMoldura = tileset.clone().crop(coords.header.x, coords.header.y, coords.header.largura, coords.header.altura).scale(CONFIG.escalaFinal);
      mosaico.composite(headerMoldura, CONFIG.margemExterna, baseYHeader);

      const headerX = CONFIG.margemExterna;
      const headerW = headerMoldura.bitmap.width;
      const catTexto = linha.codigo.toUpperCase();
      const catWidth = Jimp.measureText(fontCatTitulo, catTexto);

      mosaico.print(fontCatTitulo, headerX + (headerW - catWidth) / 2, baseYHeader + 35, catTexto);

      const shieldPath = path.join(__dirname, 'src', 'assets', 'images', 'ui', `shield_${linha.codigo}.png`);
      if (fs.existsSync(shieldPath)) {
          const shield = await Jimp.read(shieldPath);
          shield.scaleToFit(40, 40);
          mosaico.composite(shield, headerX + (headerW - shield.bitmap.width) / 2, baseYHeader + 85);
      }

      // ─── 2. CARDS DA LINHA ───
      let posicaoXAtual = CONFIG.margemExterna + headerMoldura.bitmap.width + (CONFIG.espacoEntreItens * 2);

      for (const item of linha.itens) {
        let cardMoldura = tileset.clone().crop(coords.card.x, coords.card.y, coords.card.largura, coords.card.altura).scale(CONFIG.escalaFinal);
        
        const hasVariant = ownedIdsSet.has(item.id_elemental_variant);
        const originalFileName = path.basename(item.image || `${item.slug}_${item.category_code}.png`);
        const spritePath = path.join(__dirname, 'src', 'assets', 'images', 'sprite_original', originalFileName);

        if (fs.existsSync(spritePath)) {
          let sprite = await Jimp.read(spritePath);
          sprite.scaleToFit(cardMoldura.bitmap.width * CONFIG.escalaSprite, cardMoldura.bitmap.height * CONFIG.escalaSprite);

          if (!hasVariant) {
            sprite.greyscale();
            if (CONFIG.escurecimentoBloqueados > 0) {
              sprite.color([{ apply: 'darken', params: [CONFIG.escurecimentoBloqueados] }]); 
            }
          }

          const spriteX = (cardMoldura.bitmap.width - sprite.bitmap.width) / 2;
          const spriteY = (cardMoldura.bitmap.height - sprite.bitmap.height) / 2;
          
          cardMoldura.composite(sprite, spriteX, spriteY);

          // ─── ADICIONA O CADEADO COM FUNDO PRETO FUMÊ ───
          if (!hasVariant && cadeadoImg) {
            const lockW = 36;
            const lockH = 26;
            
            // Cria a pílula geométrica de fundo (Preto fumê com opacidade ~70%)
            let lockBg = new Jimp(lockW, lockH, 0x000000AA); 
            // Se quiser arredondar os cantos da pílula perfeitamente, o Jimp básico não tem borda arredondada nativa, 
            // mas um retângulo com bom posicionamento já fica ótimo. Vamos centralizar o cadeado nele:

            let tempLock = cadeadoImg.clone();
            tempLock.scaleToFit(18, 18); // Ícone do cadeado proporcional dentro da pílula

            const iconX = (lockW - tempLock.bitmap.width) / 2;
            const iconY = (lockH - tempLock.bitmap.height) / 2;
            
            lockBg.composite(tempLock, iconX, iconY);

            // Posição final na base do card
            const padX = (cardMoldura.bitmap.width - lockW) / 2;
            const padY = cardMoldura.bitmap.height - lockH; 
            
            cardMoldura.composite(lockBg, padX, padY);
          }
        }

        mosaico.composite(cardMoldura, posicaoXAtual, baseYCards);

        const nomeItem = (item.sprite_name || '').toUpperCase();
        const larguraTexto = Jimp.measureText(fontNomeCard, nomeItem);
        const textoX = posicaoXAtual + (cardMoldura.bitmap.width - larguraTexto) / 2;
        mosaico.print(fontNomeCard, textoX, baseYCards - 35, nomeItem);

        posicaoXAtual += cardMoldura.bitmap.width + CONFIG.espacoEntreItens;
      }
    }

    console.log('💾 [5/6] Salvando arquivo final...');
    await mosaico.writeAsync(outputPath);
    console.log(`✅ [6/6] SUCESSO! Salvo como resultado_colecao_db.png`);
    process.exit(0); 

  } catch (error) {
    console.error('❌ Erro:', error);
    process.exit(1);
  }
}

executarTesteBanco();