'use strict';

const fs = require('fs');
const path = require('path');

const CONFIG_PATH = path.join(__dirname, '../config/mosaicConfig.json');

const DEFAULT_CONFIG = {
  escurecimentoFundoGeral: 5,
  escurecimentoBloqueados: 9,
  escalaFinal: 0.40,
  escalaSprite: 0.85,
  margemExterna: 50,
  espacoEntreItens: 12,
  espacoEntreLinhas: 35,
  espacoEntreLinhasGrid: 15,
  alturaNomes: 45,
  MAX_COLS: 12
};

const CONFIG_STEPS = {
  escurecimentoFundoGeral: { step: 1, min: 0, max: 100, short: 'Fundo', desc: 'Escurecimento do fundo (0 = original)' },
  escurecimentoBloqueados: { step: 1, min: 0, max: 100, short: 'Bloqueados', desc: 'Escurecimento de sprites não obtidos' },
  escalaFinal: { step: 0.05, min: 0.10, max: 2.00, short: 'Escala', desc: 'Tamanho geral do mosaico (Ex: 0.40)' },
  escalaSprite: { step: 0.05, min: 0.10, max: 2.00, short: 'Sprite', desc: 'Tamanho da imagem do sprite no card' },
  margemExterna: { step: 5, min: 0, max: 500, short: 'Margem', desc: 'Borda externa da imagem (px)' },
  espacoEntreItens: { step: 2, min: 0, max: 100, short: 'Esp. Itens', desc: 'Espaçamento horizontal entre cartas (px)' },
  espacoEntreLinhas: { step: 5, min: 0, max: 500, short: 'Esp. Categ', desc: 'Espaçamento entre diferentes categorias (px)' },
  espacoEntreLinhasGrid: { step: 5, min: 0, max: 200, short: 'Esp. Grid', desc: 'Espaçamento vertical quando quebra linha (px)' },
  alturaNomes: { step: 5, min: 0, max: 300, short: 'Alt. Texto', desc: 'Espaço reservado para o nome do card (px)' },
  MAX_COLS: { step: 1, min: 1, max: 24, short: 'Colunas', desc: 'Máximo de cartas por linha' }
};

function readConfig() {
  let config = {};

  try {
    if (fs.existsSync(CONFIG_PATH)) {
      const raw = fs.readFileSync(CONFIG_PATH, 'utf8').trim();
      if (raw) config = JSON.parse(raw);
    }
  } catch (error) {
    console.error('[CONFIG MOSAICO] Erro ao ler configuração:', error.message);
  }

  // Completa valores ausentes sem apagar configurações já existentes.
  const merged = { ...DEFAULT_CONFIG, ...config };

  try {
    if (!fs.existsSync(CONFIG_PATH) || JSON.stringify(config) !== JSON.stringify(merged)) {
      fs.mkdirSync(path.dirname(CONFIG_PATH), { recursive: true });
      fs.writeFileSync(CONFIG_PATH, JSON.stringify(merged, null, 2), 'utf8');
    }
  } catch (error) {
    console.error('[CONFIG MOSAICO] Erro ao salvar defaults:', error.message);
  }

  return merged;
}

function writeConfig(data) {
  fs.mkdirSync(path.dirname(CONFIG_PATH), { recursive: true });
  fs.writeFileSync(CONFIG_PATH, JSON.stringify(data, null, 2), 'utf8');
}

function normalizeValue(key, value) {
  const meta = CONFIG_STEPS[key];
  if (!meta) return value;

  let n = Number(value);
  if (!Number.isFinite(n)) n = DEFAULT_CONFIG[key];

  n = Math.max(meta.min, Math.min(meta.max, n));

  // Evita resíduos de ponto flutuante nos valores de escala.
  const decimals = meta.step < 1 ? 2 : 0;
  return Number(n.toFixed(decimals));
}

function formatValue(key, value) {
  if (key === 'escalaFinal' || key === 'escalaSprite') {
    return Number(value).toFixed(2);
  }
  return Number.isInteger(value) ? String(value) : Number(value).toFixed(2);
}

function buildConfigKeyboard(currentConfig) {
  const keyboard = [];

  for (const [key, meta] of Object.entries(CONFIG_STEPS)) {
    const val = normalizeValue(key, currentConfig[key]);
    keyboard.push([
      { text: '➖', callback_data: `mos_dec_${key}` },
      { text: `${meta.short}: ${formatValue(key, val)}`, callback_data: 'noop' },
      { text: '➕', callback_data: `mos_inc_${key}` }
    ]);
  }

  keyboard.push([{ text: '🗑️ Fechar', callback_data: 'el_close' }]);
  return { inline_keyboard: keyboard };
}

module.exports = (bot) => {
  bot.command('configmosaico', async (ctx) => {
    try {
      const config = readConfig();

      let legenda = '⚙️ <b>Configuração do Mosaico</b>\n\nGuia de propriedades:\n\n';
      for (const [, meta] of Object.entries(CONFIG_STEPS)) {
        legenda += `• <b>${meta.short}</b>: <i>${meta.desc}</i>\n`;
      }

      await ctx.reply(legenda, {
        parse_mode: 'HTML',
        reply_markup: buildConfigKeyboard(config)
      });
    } catch (e) {
      console.error('[ERROR] /configmosaico:', e);
    }
  });

  bot.action(/^mos_(inc|dec)_(.+)$/, async (ctx) => {
    const action = ctx.match[1];
    const key = ctx.match[2];
    const meta = CONFIG_STEPS[key];

    if (!meta) {
      await ctx.answerCbQuery('❌ Configuração desconhecida.', { show_alert: true });
      return;
    }

    try {
      const config = readConfig();
      const currentValue = normalizeValue(key, config[key]);
      const delta = action === 'inc' ? meta.step : -meta.step;
      const nextValue = normalizeValue(key, currentValue + delta);

      config[key] = nextValue;
      writeConfig(config);

      await ctx.editMessageReplyMarkup(buildConfigKeyboard(config));
      await ctx.answerCbQuery(`✅ ${meta.short}: ${formatValue(key, nextValue)}`);
    } catch (e) {
      console.error('[ERROR] /configmosaico callback:', e);
      await ctx.answerCbQuery('❌ Não foi possível salvar a configuração.', { show_alert: true }).catch(() => {});
    }
  });
};

module.exports.CONFIG_STEPS = CONFIG_STEPS;
module.exports.DEFAULT_CONFIG = DEFAULT_CONFIG;
