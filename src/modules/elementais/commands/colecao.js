'use strict';

const fs = require('fs');
const { ensureUser, ensureBotGroup } = require('../../../utils/databaseUtilsMySQL');
const catalogDb = require('../db/catalogDb');
const collectionDb = require('../db/collectionDb');
const uiService = require('../services/uiService');
const imageService = require('../services/imageService');
const { sendErrorLog } = require('../../../utils/logger');

function getJpegDimensions(filePath) {
  const fd = fs.openSync(filePath, 'r');
  const one = Buffer.alloc(1);
  const two = Buffer.alloc(2);

  try {
    const readByte = () => {
      const bytes = fs.readSync(fd, one, 0, 1, null);
      if (bytes !== 1) throw new Error('JPEG inválido ou incompleto.');
      return one[0];
    };

    const readUInt16BE = () => {
      const bytes = fs.readSync(fd, two, 0, 2, null);
      if (bytes !== 2) throw new Error('JPEG inválido ou incompleto.');
      return two.readUInt16BE(0);
    };

    if (readByte() !== 0xFF || readByte() !== 0xD8) {
      throw new Error('O arquivo não é um JPEG válido.');
    }

    const standaloneMarkers = new Set([0x01, 0xD8, 0xD9, 0xD0, 0xD1, 0xD2, 0xD3, 0xD4, 0xD5, 0xD6, 0xD7]);
    const sofMarkers = new Set([0xC0, 0xC1, 0xC2, 0xC3, 0xC5, 0xC6, 0xC7, 0xC9, 0xCA, 0xCB, 0xCD, 0xCE, 0xCF]);

    while (true) {
      let prefix = readByte();
      while (prefix !== 0xFF) prefix = readByte();

      let marker = readByte();
      while (marker === 0xFF) marker = readByte();

      if (marker === 0x00) continue;
      if (marker === 0xD9) break;
      if (standaloneMarkers.has(marker)) continue;

      const segmentLength = readUInt16BE();
      if (segmentLength < 2) throw new Error('Segmento JPEG inválido.');

      if (sofMarkers.has(marker)) {
        readByte();
        const height = readUInt16BE();
        const width = readUInt16BE();
        return { width, height };
      }

      let remaining = segmentLength - 2;
      const skipBuffer = Buffer.alloc(Math.min(64 * 1024, Math.max(1, remaining)));

      while (remaining > 0) {
        const chunk = Math.min(skipBuffer.length, remaining);
        const bytes = fs.readSync(fd, skipBuffer, 0, chunk, null);
        if (bytes !== chunk) throw new Error('JPEG inválido ou incompleto.');
        remaining -= bytes;
      }
    }
    throw new Error('Dimensões JPEG não encontradas.');
  } finally {
    fs.closeSync(fd);
  }
}

function sanitizeErrorForTelegram(error) {
  const original = error instanceof Error ? error : new Error(String(error));
  const escapeHtml = (value) => String(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const sanitized = new Error(escapeHtml(original.message));
  sanitized.stack = escapeHtml(original.stack || original.message);
  return sanitized;
}

module.exports = (bot) => {
  bot.command('colecao', async (ctx) => {
    const userIdStr = ctx.from?.id?.toString();
    const userName = ctx.from?.first_name || 'Colecionador';
    const replyId = ctx.message?.message_id;
    const args = ctx.message.text.split(/\s+/).slice(1).map(a => a.toLowerCase());

    let tempMsg;
    try {
      tempMsg = await ctx.reply(
        '⏳ <b>Processando sua coleção...</b>\n\nIsso pode levar um tempinho. O bot enviará a imagem assim que ela estiver pronta!',
        { parse_mode: 'HTML', reply_to_message_id: replyId }
      );

      await ensureUser(userIdStr, 1, { first_name: ctx.from.first_name, username: ctx.from.username });
      if (ctx.chat.type !== 'private') await ensureBotGroup(ctx.chat.id.toString(), ctx.chat.title || 'Grupo');

      runCollectionInBackground(ctx, userIdStr, userName, replyId, args, tempMsg).catch(err => {
        console.error('[BACKGROUND ERROR] /colecao:', err);
      });

    } catch (error) {
      console.error('[ERROR] /colecao:', error);
      await sendErrorLog(ctx, 'Falha inicial no comando /colecao', sanitizeErrorForTelegram(error));
    }
  });

  async function runCollectionInBackground(ctx, userIdStr, userName, replyId, args, tempMsg) {
    try {
      const [categories, allVariants, ownedIds] = await Promise.all([
        catalogDb.getElementalCategories(),
        catalogDb.getAllVariants(),
        collectionDb.getUserCollectionIds(userIdStr)
      ]);

      const replyOptions = { parse_mode: 'HTML', reply_to_message_id: replyId };

      if (ownedIds.size === 0) {
        await ctx.telegram.deleteMessage(ctx.chat.id, tempMsg.message_id).catch(() => {});
        return await ctx.reply(`📦 <b>Coleção de ${userName}</b>\n\nVocê ainda não marcou nenhum sprite. Use /elementais para explorar!`, replyOptions);
      }

      let validCategoryCodes = new Set();
      let validSpriteIds = new Set();
      let ignoredArgs = [];
      let filteredNames = [];

      // MOTOR DE BUSCA
      if (args.length > 0) {
        const matchedArgs = new Set();

        for (const arg of args) {
          // Busca em Categorias
          for (const cat of categories) {
            const catCode = cat.code.toLowerCase();
            const catName = cat.name.toLowerCase();
            if (catCode === arg || catName === arg || catCode.includes(arg) || catName.includes(arg)) {
              validCategoryCodes.add(cat.code);
              if (!filteredNames.includes(cat.name)) filteredNames.push(cat.name);
              matchedArgs.add(arg);
            }
          }

          // Busca em Elementais
          for (const v of allVariants) {
            const sprName = (v.sprite_name || '').toLowerCase();
            const sprSlug = (v.slug || '').toLowerCase();
            if (sprSlug === arg || sprName === arg || sprName.includes(arg) || sprSlug.includes(arg)) {
              validSpriteIds.add(v.fk_id_sprite);
              if (!filteredNames.includes(v.sprite_name)) filteredNames.push(v.sprite_name);
              matchedArgs.add(arg);
            }
          }
        }

        ignoredArgs = args.filter(arg => !matchedArgs.has(arg));
      }

      const arrCatCodes = validCategoryCodes.size > 0 ? Array.from(validCategoryCodes) : null;
      const arrSpriteIds = validSpriteIds.size > 0 ? Array.from(validSpriteIds) : null;

      if (args.length > 0 && !arrCatCodes && !arrSpriteIds) {
        await ctx.telegram.deleteMessage(ctx.chat.id, tempMsg.message_id).catch(() => {});
        return await ctx.reply(`❌ Nenhum filtro válido encontrado para: <b>${args.join(', ')}</b>.`, replyOptions);
      }

      const categoryLines = [];
      let totalFiltrado = 0;

      for (const cat of categories) {
        let catVariants = allVariants.filter(v => v.fk_id_category === cat.id_elemental_category);

        // Lógica de Cruzamento: Se tiver Categoria E Sprite (ex: Basico + 8-bit) = Traz apenas a intersecção
        if (arrCatCodes && arrSpriteIds) {
          catVariants = catVariants.filter(v => arrCatCodes.includes(v.category_code) && arrSpriteIds.includes(v.fk_id_sprite));
        } else if (arrCatCodes) {
          catVariants = catVariants.filter(v => arrCatCodes.includes(v.category_code));
        } else if (arrSpriteIds) {
          catVariants = catVariants.filter(v => arrSpriteIds.includes(v.fk_id_sprite));
        }

        if (catVariants.length === 0) continue; 

        const owned = catVariants.filter(v => ownedIds.has(v.id_elemental_variant)).length;
        const total = catVariants.length;
        const bar = uiService.buildProgressBar(owned, total);

        categoryLines.push(`${uiService.catEmoji(cat.code)} <b>${cat.name}</b>  ${bar}  <i>${owned}/${total}</i>`);
        totalFiltrado += owned;
      }

      const cleanNames = filteredNames.map(n => n.charAt(0).toUpperCase() + n.slice(1));
      const titulo = (arrCatCodes || arrSpriteIds) ? `📦 <b>Coleção de ${userName} (${cleanNames.join(', ')})</b>` : `📦 <b>Coleção de ${userName}</b>`;
      let textLegenda = `${titulo}\n\n${categoryLines.join('\n')}\n\n<i>Total exibido: ${totalFiltrado} sprite(s).</i>`;
      
      if (ignoredArgs.length > 0) textLegenda += `\n<tg-spoiler>Ignorados: ${ignoredArgs.join(', ')}</tg-spoiler>`;

      replyOptions.caption = textLegenda;
      
      const mosaicPath = await imageService.generateCollectionMosaic(userIdStr, arrCatCodes, arrSpriteIds);

      await ctx.telegram.deleteMessage(ctx.chat.id, tempMsg.message_id).catch(() => {});

      if (mosaicPath && fs.existsSync(mosaicPath)) {
        const stats = fs.statSync(mosaicPath);
        const { width, height } = getJpegDimensions(mosaicPath);
        const dimensionsSum = width + height;
        const aspectRatio = Math.max(width, height) / Math.min(width, height);

        const isDocument = stats.size > 10 * 1024 * 1024 || width <= 0 || height <= 0 || dimensionsSum > 10000 || aspectRatio > 20;

        await uiService.sendDocumentOrPhoto(ctx, mosaicPath, replyOptions, isDocument, userIdStr);
        fs.unlinkSync(mosaicPath);
      } else {
        await ctx.reply(textLegenda, replyOptions);
      }
      
    } catch (error) {
      console.error('[BACKGROUND ERROR] /colecao:', error.message);
      if (tempMsg) await ctx.telegram.deleteMessage(ctx.chat.id, tempMsg.message_id).catch(() => {});
      await ctx.reply('❌ Ocorreu um erro ao processar a imagem da sua coleção.', { reply_to_message_id: replyId });
      await sendErrorLog(ctx, 'Erro em background no mosaico /colecao', sanitizeErrorForTelegram(error));
    }
  }
};