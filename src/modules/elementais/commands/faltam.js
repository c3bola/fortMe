'use strict';

const fs = require('fs');
const { ensureUser, ensureBotGroup } = require('../../../utils/databaseUtilsMySQL');
const catalogDb = require('../db/catalogDb');
const collectionDb = require('../db/collectionDb');
const uiService = require('../services/uiService');
const imageService = require('../services/imageService');
const { sendErrorLog } = require('../../../utils/logger');

module.exports = (bot) => {
  bot.command('faltam', async (ctx) => {
    const userIdStr = ctx.from?.id?.toString();
    const userName = ctx.from?.first_name || 'Colecionador';
    const replyId = ctx.message?.message_id;
    const args = ctx.message.text.split(/\s+/).slice(1).map(a => a.toLowerCase());

    let tempMsg;
    try {
      tempMsg = await ctx.reply(
        '⏳ <b>Analisando a sua jornada...</b>\n\nA geração da imagem pode demorar um pouco. O bot fará isso em background e enviará em instantes!',
        { parse_mode: 'HTML', reply_to_message_id: replyId }
      );

      await ensureUser(userIdStr, 1, { first_name: ctx.from.first_name, username: ctx.from.username });
      if (ctx.chat.type !== 'private') await ensureBotGroup(ctx.chat.id.toString(), ctx.chat.title || 'Grupo');

      runMissingInBackground(ctx, userIdStr, userName, replyId, args, tempMsg).catch(err => {
        console.error('[BACKGROUND ERROR] /faltam:', err);
      });

    } catch (error) {
      console.error('[ERROR] /faltam:', error);
      await sendErrorLog(ctx, 'Falha inicial no comando /faltam', error);
    }
  });

  async function runMissingInBackground(ctx, userIdStr, userName, replyId, args, tempMsg) {
    try {
      const [categories, ownedIds, allVariants] = await Promise.all([
        catalogDb.getElementalCategories(),
        collectionDb.getUserCollectionIds(userIdStr),
        catalogDb.getAllVariants()
      ]);

      let validCategoryCodes = new Set();
      let validSpriteIds = new Set();
      let ignoredArgs = [];
      let filteredNames = [];

      // MOTOR DE BUSCA (Idêntico ao colecao.js)
      if (args.length > 0) {
        const matchedArgs = new Set();

        for (const arg of args) {
          for (const cat of categories) {
            const catCode = cat.code.toLowerCase();
            const catName = cat.name.toLowerCase();
            if (catCode === arg || catName === arg || catCode.includes(arg) || catName.includes(arg)) {
              validCategoryCodes.add(cat.code);
              if (!filteredNames.includes(cat.name)) filteredNames.push(cat.name);
              matchedArgs.add(arg);
            }
          }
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
        return await ctx.reply(`❌ Nenhum filtro válido encontrado para: <b>${args.join(', ')}</b>.`, { parse_mode: 'HTML', reply_to_message_id: replyId });
      }

      let missingActiveVariants = allVariants.filter(v => v.is_active === 1 && !ownedIds.has(v.id_elemental_variant));
      
      // Filtro Cruzado
      if (arrCatCodes && arrSpriteIds) {
        missingActiveVariants = missingActiveVariants.filter(v => arrCatCodes.includes(v.category_code) && arrSpriteIds.includes(v.fk_id_sprite));
      } else if (arrCatCodes) {
        missingActiveVariants = missingActiveVariants.filter(v => arrCatCodes.includes(v.category_code));
      } else if (arrSpriteIds) {
        missingActiveVariants = missingActiveVariants.filter(v => arrSpriteIds.includes(v.fk_id_sprite));
      }

      const missingCount = missingActiveVariants.length;

      if (missingCount === 0) {
        await ctx.telegram.deleteMessage(ctx.chat.id, tempMsg.message_id).catch(() => {});
        return await ctx.reply(
          (arrCatCodes || arrSpriteIds)
            ? `🏆 <b>Incrível, ${userName}!</b> Você já possui todos os elementais do filtro: <b>${filteredNames.join(', ').toUpperCase()}</b>!`
            : `🏆 <b>Incrível, ${userName}! Parabéns!</b>\n\nVocê já obteve 100% dos elementais ativos no momento!\n\nAjude os demais membros da comunidade a completarem as suas coleções! 🤝`,
          { parse_mode: 'HTML', reply_to_message_id: replyId }
        );
      }

      const categoryLines = [];
      for (const cat of categories) {
        if (cat.is_active !== 1) continue;
        const missingInCat = missingActiveVariants.filter(v => v.fk_id_category === cat.id_elemental_category).length;
        if (missingInCat > 0) {
          categoryLines.push(`${uiService.catEmoji(cat.code)} <b>${cat.name}</b>: <i>Faltam ${missingInCat}</i>`);
        }
      }

      const cleanNames = filteredNames.map(n => n.charAt(0).toUpperCase() + n.slice(1));
      const titulo = (arrCatCodes || arrSpriteIds) ? `🎯 <b>Faltam para ${userName} (${cleanNames.join(', ')})</b>` : `🎯 <b>O que falta para ${userName}</b>`;
      let textLegenda = `${titulo}\n\n${categoryLines.join('\n')}\n\n<i>Total: Ainda faltam ${missingCount} sprite(s) ativo(s).</i>`;
      
      if (ignoredArgs.length > 0) textLegenda += `\n<tg-spoiler>Ignorados: ${ignoredArgs.join(', ')}</tg-spoiler>`;

      const replyOptions = { parse_mode: 'HTML', caption: textLegenda, reply_to_message_id: replyId };
      const mosaicPath = await imageService.generateMissingMosaic(userIdStr, arrCatCodes, arrSpriteIds);

      await ctx.telegram.deleteMessage(ctx.chat.id, tempMsg.message_id).catch(() => {});

      if (mosaicPath && fs.existsSync(mosaicPath)) {
        const stats = fs.statSync(mosaicPath);
        const isDocument = stats.size > 10 * 1024 * 1024;
        await uiService.sendDocumentOrPhoto(ctx, mosaicPath, replyOptions, isDocument, userIdStr);
        fs.unlinkSync(mosaicPath);
      } else {
        await ctx.reply(textLegenda, replyOptions);
      }
      
    } catch (error) {
      console.error('[BACKGROUND ERROR] /faltam:', error.message);
      if (tempMsg) await ctx.telegram.deleteMessage(ctx.chat.id, tempMsg.message_id).catch(() => {});
      await ctx.reply('❌ Erro ao compor mosaico dos elementais faltantes.', { reply_to_message_id: replyId });
      await sendErrorLog(ctx, 'Erro em background no mosaico /faltam', error);
    }
  }
};