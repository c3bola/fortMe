'use strict';

const Jimp = require('jimp');
const path = require('path');
const fs = require('fs');
const fontManager = require('./fontManager');

const SRC_DIR = path.join(__dirname, '../../../../');
const IMAGES_BASE = path.join(SRC_DIR, 'assets/images');
const BG_BASE = path.join(IMAGES_BASE, 'background');
const SPRITES_BASE = path.join(IMAGES_BASE, 'sprite_original');
const CONFIG_PATH = path.join(__dirname, '../../config/themeConfig.json');

const FALLBACK_COLORS = {
  basico: { gradienteCard: "#1E90FF", gradientePainel: "#1A2B4C", corBorda: "#1E90FF", corProgresso: "#1E90FF" },
  dourado: { gradienteCard: "#FFD700", gradientePainel: "#4A3B10", corBorda: "#FFD700", corProgresso: "#FFB300" },
  trapaceiro: { gradienteCard: "#32CD32", gradientePainel: "#1A4D1A", corBorda: "#32CD32", corProgresso: "#32CD32" },
  hacker: { gradienteCard: "#8A2BE2", gradientePainel: "#2E0F4C", corBorda: "#8A2BE2", corProgresso: "#8A2BE2" }
};

function readTheme() {
  try {
    if (fs.existsSync(CONFIG_PATH)) return JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8'));
  } catch (e) {}
  return { global: {}, categorias: {} };
}

function getThemeProps(theme, catCode) {
  const code = (catCode || '').toLowerCase().trim();
  const catTheme = (theme.categorias && theme.categorias[code]) ? theme.categorias[code] : {};
  const fallback = FALLBACK_COLORS[code] || FALLBACK_COLORS.basico;
  
  return {
    gradienteCard: hexToInt(catTheme.gradienteCard || fallback.gradienteCard),
    gradientePainel: hexToInt(catTheme.gradientePainel || fallback.gradientePainel),
    corBorda: hexToInt(catTheme.corBorda || fallback.corBorda),
    corProgresso: hexToInt(catTheme.corProgresso || fallback.corProgresso)
  };
}

function hexToInt(hexStr) {
  const clean = hexStr.replace('#', '');
  return parseInt(clean + 'FF', 16);
}

function drawBorder(image, x, y, width, height, color, thickness = 2) {
  for (let t = 0; t < thickness; t++) {
    const left = x + t, right = x + width - 1 - t;
    const top = y + t, bottom = y + height - 1 - t;

    for (let px = left; px <= right; px++) {
      image.setPixelColor(color, px, top);
      image.setPixelColor(color, px, bottom);
    }
    for (let py = top; py <= bottom; py++) {
      image.setPixelColor(color, left, py);
      image.setPixelColor(color, right, py);
    }
  }
}

function createCategoryGradient(width, height, hexColor, intensityPct) {
  const img = new Jimp(width, height, 0x00000000);
  const color = Jimp.intToRGBA(hexColor);
  const maxAlpha = Math.round((Math.min(100, Math.max(0, intensityPct)) / 100) * 255);

  img.scan(0, 0, width, height, function(x, y, idx) {
    const ratio = 1 - (x / width); 
    const alpha = Math.round(maxAlpha * ratio);
    this.bitmap.data[idx + 0] = color.r;
    this.bitmap.data[idx + 1] = color.g;
    this.bitmap.data[idx + 2] = color.b;
    this.bitmap.data[idx + 3] = alpha;
  });
  return img;
}

function createGradientCard(size, hexColor) {
  const img = new Jimp(size, size, 0x00000000);
  const color = Jimp.intToRGBA(hexColor);
  const base = { r: 5, g: 8, b: 15, a: 180 }; 

  img.scan(0, 0, size, size, function(x, y, idx) {
    const gradientRatio = 1 - (y / size);
    const intensity = gradientRatio * 0.25;

    this.bitmap.data[idx + 0] = Math.min(255, base.r + (color.r * intensity));
    this.bitmap.data[idx + 1] = Math.min(255, base.g + (color.g * intensity));
    this.bitmap.data[idx + 2] = Math.min(255, base.b + (color.b * intensity));
    this.bitmap.data[idx + 3] = base.a;
  });
  return img;
}

// CORREÇÃO: Nova função de quebra de linha inteligente que evita encostar as palavras
function wrapText(font, text, maxWidth) {
  if (!text) return [];
  const words = String(text).trim().replace(/\s+/g, ' ').split(' ');
  const lines = [];
  let currentLine = words[0];

  for (let i = 1; i < words.length; i++) {
    const word = words[i];
    // Adiciona uma margem de segurança na medição (20px) para garantir que a palavra tem espaço
    if (Jimp.measureText(font, currentLine + " " + word) <= (maxWidth - 20)) {
      currentLine += " " + word;
    } else {
      lines.push(currentLine);
      currentLine = word;
    }
  }
  lines.push(currentLine);
  return lines;
}

// ============================================================================
// RENDERIZADOR DO LAYOUT "CARD VIEW" (Busca de Elemental)
// ============================================================================
async function buildSpriteCardMosaic(data) {
  await fontManager.loadAllFonts(); 
  const theme = readTheme();
  const cfg = {
    escalaSprite: theme.global?.escalaSprite ?? 0.85,
    faltaBrilho: theme.global?.faltaBrilho ?? 40,
    faltaOpacidade: theme.global?.faltaOpacidade ?? 0.5
  };
  
  const COLS = 3; 
  const CARD_W = 280; 
  const CARD_H = 280;
  const GAP_X = 60;
  const GAP_Y = 120; 
  
  const totalItems = data.items.length;
  const rows = Math.ceil(totalItems / COLS);
  const owned = data.items.filter(i => i.hasVariant).length;
  
  const totalWidth = 1100;
  const headerHeight = 150;
  const totalHeight = headerHeight + (rows * (CARD_H + GAP_Y)) + 50;

  const mosaico = new Jimp(totalWidth, totalHeight, 0x0A0F1DFF); 
  
  mosaico.scan(0, 0, 10, totalHeight, function(x, y, idx) {
    this.bitmap.data[idx + 0] = 255;
    this.bitmap.data[idx + 1] = 68;
    this.bitmap.data[idx + 2] = 68;
    this.bitmap.data[idx + 3] = 255;
  });

  const fontTitle = fontManager.getFontBySize(90);
  const fontCategory = fontManager.getFontBySize(34); 
  const fontFallback = fontManager.getFontBySize(64);

  const titleX = 60;
  const titleY = 40;
  mosaico.print(fontTitle, titleX, titleY, data.spriteName.toUpperCase());

  const progressText = `${owned}/${totalItems}`;
  const pWidth = Jimp.measureText(fontTitle, progressText);
  mosaico.print(fontTitle, totalWidth - pWidth - 60, titleY, progressText);

  let crownCache = null;
  const crownPath = path.join(IMAGES_BASE, 'ui', 'coroa.png');
  if (fs.existsSync(crownPath)) {
    crownCache = await Jimp.read(crownPath);
    crownCache.scaleToFit(80, 80); 
  }

  const startX = 60;
  const startY = headerHeight;

  for (let i = 0; i < totalItems; i++) {
    const item = data.items[i];
    const has = item.hasVariant !== false;
    const catStyle = getThemeProps(theme, item.category_code);

    const col = i % COLS;
    const row = Math.floor(i / COLS);

    const xCard = startX + col * (CARD_W + GAP_X);
    const yCard = startY + row * (CARD_H + GAP_Y);

    const cardCanvas = createGradientCard(CARD_W, catStyle.gradienteCard);
    
    if (!has) {
      cardCanvas.greyscale();
      cardCanvas.color([{ apply: 'darken', params: [cfg.faltaBrilho] }]);
      cardCanvas.opacity(cfg.faltaOpacidade);
    }
    
    drawBorder(cardCanvas, 0, 0, CARD_W, CARD_H, has ? catStyle.corBorda : 0x1A2533FF, 4);
    mosaico.composite(cardCanvas, xCard, yCard);

    // CORREÇÃO: Aplica quebra de linha com impressão centralizada do texto de categoria
    const catName = (item.category_name || item.category_code).toUpperCase();
    const wrappedLines = wrapText(fontCategory, catName, CARD_W + GAP_X - 10);
    
    let catY = yCard + CARD_H + 15;
    for (const textLine of wrappedLines) {
      const textWidth = Jimp.measureText(fontCategory, textLine);
      const textX = xCard + (CARD_W - textWidth) / 2;
      mosaico.print(fontCategory, textX, catY, textLine);
      catY += 40;
    }

    let rawImageRef = item.source_filename || item.image || '';
    if (rawImageRef.startsWith('AgACAg')) rawImageRef = '';
    const sourceFileName = rawImageRef ? path.basename(rawImageRef) : `${item.slug}_${(item.category_code || '').toLowerCase()}.png`;
    const spritePath = path.join(SPRITES_BASE, sourceFileName);

    if (fs.existsSync(spritePath)) {
      const sprite = await Jimp.read(spritePath);
      sprite.scaleToFit(CARD_W * 0.85, CARD_H * 0.85);

      if (!has) {
        sprite.greyscale();
        sprite.color([{ apply: 'darken', params: [cfg.faltaBrilho] }]);
        sprite.opacity(cfg.faltaOpacidade);
      }

      const sx = xCard + (CARD_W - sprite.bitmap.width) / 2;
      const sy = yCard + (CARD_H - sprite.bitmap.height) / 2;
      mosaico.composite(sprite, sx, sy);
    } else {
      const fallbackX = xCard + (CARD_W - Jimp.measureText(fontFallback, '?')) / 2;
      const fallbackY = yCard + (CARD_H - 64) / 2;
      mosaico.print(fontFallback, fallbackX, fallbackY, '?');
    }

    if (has && item.isDominated && crownCache) {
      const badgeX = xCard + CARD_W - (crownCache.bitmap.width / 2) - 15;
      const badgeY = yCard - (crownCache.bitmap.height / 2) + 15;
      mosaico.composite(crownCache, badgeX, badgeY);
    }
  }

  return mosaico;
}

// ============================================================================
// RENDERIZADOR CLÁSSICO DE PRATELEIRAS
// ============================================================================
async function buildUnifiedMosaic(bandLayouts) {
  await fontManager.loadAllFonts();
  const theme = readTheme();
  
  const cfg = {
    margemExterna: theme.global?.margemExterna ?? 50,
    espacoItens: theme.global?.espacoEntreItens ?? 15,
    espacoCateg: theme.global?.espacoEntreLinhas ?? 35,
    espacoGrid: theme.global?.espacoGrid ?? 15,
    maxCols: theme.global?.maxCols ?? 8,
    escalaSprite: theme.global?.escalaSprite ?? 0.85,
    escalaFinal: theme.global?.escalaFinal ?? 1.0,
    faltaBrilho: theme.global?.faltaBrilho ?? 40,
    faltaOpacidade: theme.global?.faltaOpacidade ?? 0.5,
    intensidadeGradiente: theme.global?.intensidadeGradiente ?? 20,
    paddingCartasEsq: theme.global?.paddingCartasEsq ?? 15,
    paddingCartasDir: theme.global?.paddingCartasDir ?? 20
  };

  const CARD_SIZE = 140; 
  const CAT_INFO_WIDTH = 280; 
  const HEADER_HEIGHT = 200;

  let maxColsUsed = 1;
  for (const band of bandLayouts) {
    const qty = Array.isArray(band.items) ? band.items.length : 0;
    const colsForThisBand = Math.min(qty, cfg.maxCols);
    if (colsForThisBand > maxColsUsed) maxColsUsed = colsForThisBand;
  }

  const gridWidth = (maxColsUsed * CARD_SIZE) + ((maxColsUsed - 1) * cfg.espacoItens);
  const rowInnerWidth = CAT_INFO_WIDTH + cfg.paddingCartasEsq + gridWidth + cfg.paddingCartasDir;
  const totalWidth = cfg.margemExterna + rowInnerWidth + cfg.margemExterna;

  const fontTitle = fontManager.getFontBySize(90);
  const fontSubtitle = fontManager.getFontBySize(34);
  const fontCategory = fontManager.getFontBySize(34); 
  const fontCount = fontManager.getFontBySize(20);
  const fontFallback = fontManager.getFontBySize(64); 

  let yCurrent = HEADER_HEIGHT;
  const rowLayouts = [];

  for (const band of bandLayouts) {
    const qty = Array.isArray(band.items) ? band.items.length : 0;
    const lines = Math.max(1, Math.ceil(qty / cfg.maxCols));

    const gridHeight = (lines * CARD_SIZE) + ((lines - 1) * cfg.espacoGrid);
    const paddingY = 20;
    const rowHeight = Math.max(180, gridHeight + (paddingY * 2));

    rowLayouts.push({ band, qty, lines, rowHeight, yBase: yCurrent, paddingY });
    yCurrent += rowHeight + cfg.espacoCateg;
  }

  const totalHeight = yCurrent + cfg.margemExterna;
  const mosaico = new Jimp(totalWidth, totalHeight, 0x05070DFF);

  let globalBgPath = path.join(BG_BASE, 'bg-h.png');
  if (fs.existsSync(globalBgPath)) {
    const globalBg = await Jimp.read(globalBgPath);
    globalBg.cover(totalWidth, totalHeight);
    if (theme.global?.escurecimentoFundoGeral > 0) {
      globalBg.color([{ apply: 'darken', params: [theme.global.escurecimentoFundoGeral] }]);
    }
    mosaico.composite(globalBg, 0, 0);
  }

  mosaico.print(fontSubtitle, cfg.margemExterna, 40, 'COLEÇÃO DE');
  mosaico.print(fontTitle, cfg.margemExterna - 5, 70, 'ELEMENTAIS');
  mosaico.print(fontCount, cfg.margemExterna, 160, 'Fortnite Brasil no Telegram');

  let crownCache = null;
  const crownPath = path.join(IMAGES_BASE, 'ui', 'coroa.png');
  if (fs.existsSync(crownPath)) {
    crownCache = await Jimp.read(crownPath);
    crownCache.scaleToFit(45, 45); 
  }

  for (const layout of rowLayouts) {
    const { band, rowHeight, yBase, paddingY, qty } = layout;
    const catStyle = getThemeProps(theme, band.code);
    const owned = band.items.filter(i => i.hasVariant !== false).length;

    const categoryGradientBg = createCategoryGradient(rowInnerWidth, rowHeight, catStyle.gradientePainel, cfg.intensidadeGradiente);
    mosaico.composite(categoryGradientBg, cfg.margemExterna, yBase, {
      mode: Jimp.BLEND_SOURCE_OVER,
      opacitySource: 1.0,
      opacityDest: 1.0
    });
    
    drawBorder(mosaico, cfg.margemExterna, yBase, rowInnerWidth, rowHeight, catStyle.corBorda, 1);

    const infoX = cfg.margemExterna + 20;
    const catName = String(band.name || band.code || '').toUpperCase();
    
    // CORREÇÃO: Limite de largura para o texto e impressão centralizada no painel esquerdo
    const wrappedLines = wrapText(fontCategory, catName, CAT_INFO_WIDTH - 40);
    
    const textBlockHeight = wrappedLines.length * 40; 
    const progressBlockHeight = 45; 
    const totalContentHeight = textBlockHeight + progressBlockHeight;
    
    let catY = yBase + (rowHeight - totalContentHeight) / 2;
    
    for (const textLine of wrappedLines) {
      mosaico.print(fontCategory, infoX, catY, textLine);
      catY += 40;
    }

    const countY = catY;
    mosaico.print(fontCount, infoX, countY, `${owned} / ${qty}`);

    const barWidth = 100;
    const barHeight = 8;
    const progressRatio = qty > 0 ? owned / qty : 0;
    
    const barBg = new Jimp(barWidth, barHeight, 0x1A2533FF);
    const barFill = new Jimp(Math.max(1, barWidth * progressRatio), barHeight, catStyle.corProgresso);
    
    mosaico.composite(barBg, infoX, countY + 28);
    mosaico.composite(barFill, infoX, countY + 28);

    const cardsStartX = cfg.margemExterna + CAT_INFO_WIDTH + cfg.paddingCartasEsq;
    const cardsStartY = yBase + paddingY;

    for (let index = 0; index < band.items.length; index++) {
      const item = band.items[index];
      const has = item.hasVariant !== false;

      const col = index % cfg.maxCols;
      const line = Math.floor(index / cfg.maxCols);

      const xCard = cardsStartX + (col * (CARD_SIZE + cfg.espacoItens));
      const yCard = cardsStartY + (line * (CARD_SIZE + cfg.espacoGrid));

      const cardCanvas = createGradientCard(CARD_SIZE, catStyle.gradienteCard);
      
      if (!has) {
        cardCanvas.greyscale();
        cardCanvas.color([{ apply: 'darken', params: [cfg.faltaBrilho] }]);
        cardCanvas.opacity(cfg.faltaOpacidade);
      }

      drawBorder(cardCanvas, 0, 0, CARD_SIZE, CARD_SIZE, has ? catStyle.corBorda : 0x172338FF, 2);
      mosaico.composite(cardCanvas, xCard, yCard);

      let rawImageRef = item.source_filename || item.image || '';
      if (rawImageRef.startsWith('AgACAg')) rawImageRef = '';
      const sourceFileName = rawImageRef ? path.basename(rawImageRef) : `${item.slug}_${(item.category_code || '').toLowerCase()}.png`;
      const spritePath = path.join(SPRITES_BASE, sourceFileName);

      if (fs.existsSync(spritePath)) {
        const sprite = await Jimp.read(spritePath);
        sprite.scaleToFit(CARD_SIZE * cfg.escalaSprite, CARD_SIZE * cfg.escalaSprite);

        if (!has) {
          sprite.greyscale();
          sprite.color([{ apply: 'darken', params: [cfg.faltaBrilho] }]);
          sprite.opacity(cfg.faltaOpacidade);
        }

        const sx = xCard + (CARD_SIZE - sprite.bitmap.width) / 2;
        const sy = yCard + (CARD_SIZE - sprite.bitmap.height) / 2;
        mosaico.composite(sprite, sx, sy);
      } else {
        const fallbackX = xCard + (CARD_SIZE - Jimp.measureText(fontFallback, '?')) / 2;
        const fallbackY = yCard + (CARD_SIZE - 64) / 2;
        mosaico.print(fontFallback, fallbackX, fallbackY, '?');
      }

      if (has && item.isDominated && crownCache) {
        const badgeX = xCard + CARD_SIZE - (crownCache.bitmap.width / 2) - 8;
        const badgeY = yCard - (crownCache.bitmap.height / 2) + 8;
        mosaico.composite(crownCache, badgeX, badgeY);
      }
    }
  }

  if (Math.abs(cfg.escalaFinal - 1.0) > 0.01) {
    mosaico.scale(cfg.escalaFinal);
  }

  return mosaico;
}

module.exports = {
  buildGridMosaic: async (band) => {
    if (band && band.isSpriteMode) return await buildSpriteCardMosaic(band);
    return await buildUnifiedMosaic([band]);
  },
  buildBandMosaic: async (bandLayouts) => {
    if (bandLayouts[0] && bandLayouts[0].isSpriteMode) return await buildSpriteCardMosaic(bandLayouts[0]);
    return await buildUnifiedMosaic(bandLayouts);
  }
};