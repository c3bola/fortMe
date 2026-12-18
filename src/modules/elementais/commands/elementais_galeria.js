'use strict';

const path = require('path');
const fs = require('fs');

const catalogDb = require('../db/catalogDb');
const collectionDb = require('../db/collectionDb');
const socialDb = require('../db/socialDb');
const uiService = require('../services/uiService');
const { sendErrorLog } = require('../../../utils/logger'); 

const IMAGES_BASE = path.join(__dirname, '../../../../assets/images/');

module.exports = (bot, helpers) => {
  const { sendEphemeralOrNormalText, deleteEphemeralOrNormal, sendOrEditMedia } = helpers;

  async function renderGalleryFrame(ctx, categoryId, index, userId, isNewMessage) {
    try {
      const variants = await catalogDb.getVariantsByCategory(categoryId);
      if (variants.length === 0) return ctx.answerCbQuery('❌ Categoria vazia.', { show_alert: true });

      if (index < 0) index = 0;
      if (index >= variants.length) index = variants.length - 1;

      const variant = variants[index];
      const owned = await collectionDb.hasVariantInCollection(userId, variant.id_elemental_variant);
      
      let isDominated = false;
      if(owned) {
          const domIds = await collectionDb.getUserDominatedIds(userId);
          isDominated = domIds.has(variant.id_elemental_variant);
      }

      const maxIdx = variants.length - 1;
      const navRow = [
        { text: '⏮️', callback_data: index === 0 ? 'noop' : `el_gal_${categoryId}_0` },
        { text: '◀️', callback_data: index === 0 ? 'noop' : `el_gal_${categoryId}_${index > 0 ? index - 1 : 0}` },
        { text: `${index + 1} / ${variants.length}`, callback_data: 'noop' },
        { text: '▶️', callback_data: index === maxIdx ? 'noop' : `el_gal_${categoryId}_${index < maxIdx ? index + 1 : maxIdx}` },
        { text: '⏭️', callback_data: index === maxIdx ? 'noop' : `el_gal_${categoryId}_${maxIdx}` }
      ];

      const toggleBtn = owned ? { text: '❌ Remover', callback_data: `el_galtog_${categoryId}_${index}_${variant.id_elemental_variant}` } : { text: '✅ Marcar Obtido', callback_data: `el_galtog_${categoryId}_${index}_${variant.id_elemental_variant}` };
      const domBtn = isDominated ? { text: '⬛ Remover Dominação', callback_data: `el_galdom_${categoryId}_${index}_${variant.id_elemental_variant}` } : { text: '👑 Dominar', callback_data: `el_galdom_${categoryId}_${index}_${variant.id_elemental_variant}` };

      const keyboard = { inline_keyboard: [ navRow, [toggleBtn, domBtn], [ { text: '⬅️ Voltar', callback_data: 'el_mode_gal' }, { text: '🗑️ Fechar', callback_data: 'el_close' } ] ] };
      const caption = uiService.buildVariantCaption(variant);
      const mediaId = variant.telegram_file_id || variant.file_id; 

      if (mediaId) {
        await sendOrEditMedia(ctx, mediaId, caption, keyboard, isNewMessage);
      } else {
        const imagePath = variant.image ? path.join(IMAGES_BASE, 'elementais', path.basename(variant.image)) : null;
        if (imagePath && fs.existsSync(imagePath)) {
          await sendOrEditMedia(ctx, { source: fs.createReadStream(imagePath) }, caption, keyboard, isNewMessage);
        } else {
          if (isNewMessage) await deleteEphemeralOrNormal(ctx);
          await sendEphemeralOrNormalText(ctx, caption + '\n\n⚠️ <i>Imagem indisponível.</i>', keyboard, !isNewMessage);
        }
      }
    } catch (e) { await sendErrorLog(ctx, 'Erro na galeria', e); }
  }

  bot.action('el_mode_gal', async (ctx) => {
    try {
      await ctx.answerCbQuery();
      const categories = await catalogDb.getElementalCategories();
      const keyboard = { inline_keyboard: [] };
      for (let i = 0; i < categories.length; i += 2) {
        const row = [];
        row.push({ text: categories[i].name, callback_data: `el_galcat_${categories[i].id_elemental_category}` });
        if (categories[i+1]) row.push({ text: categories[i+1].name, callback_data: `el_galcat_${categories[i+1].id_elemental_category}` });
        keyboard.inline_keyboard.push(row);
      }
      keyboard.inline_keyboard.push([ { text: '🔙 Voltar aos Modos', callback_data: 'el_mode_select' }, { text: '🗑️ Fechar', callback_data: 'el_close' } ]);

      const txt = '🖼️ <b>Modo Galeria:</b>\nEscolha uma categoria para visualizar as cartas em detalhes.';
      const isPhoto = !!(ctx.callbackQuery?.message?.photo);
      
      if (isPhoto) {
        await deleteEphemeralOrNormal(ctx);
        await sendEphemeralOrNormalText(ctx, txt, keyboard, false);
      } else {
        await sendEphemeralOrNormalText(ctx, txt, keyboard, true);
      }
    } catch (e) { await sendErrorLog(ctx, 'Erro ao abrir modo galeria', e); }
  });

  bot.action(/^el_galcat_(\d+)$/, async (ctx) => {
    const categoryId = parseInt(ctx.match[1]);
    const userId = ctx.from?.id?.toString();
    await ctx.answerCbQuery('Carregando galeria...');
    await renderGalleryFrame(ctx, categoryId, 0, userId, true);
  });

  bot.action(/^el_gal_(\d+)_(\d+)$/, async (ctx) => {
    const categoryId = parseInt(ctx.match[1]);
    const index = parseInt(ctx.match[2]);
    const userId = ctx.from?.id?.toString();
    await ctx.answerCbQuery();
    await renderGalleryFrame(ctx, categoryId, index, userId, false);
  });

  bot.action(/^el_galtog_(\d+)_(\d+)_(\d+)$/, async (ctx) => {
    const categoryId = parseInt(ctx.match[1]);
    const index = parseInt(ctx.match[2]);
    const variantId = parseInt(ctx.match[3]);
    const userId = ctx.from?.id?.toString();

    try {
      const nowOwned = await collectionDb.toggleVariantInCollection(userId, variantId);
      if (socialDb && socialDb.updateUserElementalConfig) await socialDb.updateUserElementalConfig(userId, { collection_image_id: null });
      await ctx.answerCbQuery(nowOwned ? '✅ Adicionado!' : '❌ Removido.', { show_alert: false });

      await renderGalleryFrame(ctx, categoryId, index, userId, false);

      const promptText = '🔄 <b>Sua coleção mudou!</b>\nDeseja gerar a nova imagem da sua coleção com as atualizações?';
      const promptKb = { inline_keyboard: [[ { text: '✅ Sim', callback_data: `el_updatemosaic` }, { text: '❌ Não', callback_data: `el_ignoraremosaic` } ]]};

      if (ctx.chat.type !== 'private') await ctx.telegram.callApi('sendMessage', { chat_id: ctx.chat.id, receiver_user_id: userId, text: promptText, parse_mode: 'HTML', reply_markup: promptKb });
      else await ctx.reply(promptText, { parse_mode: 'HTML', reply_markup: promptKb });
    } catch (e) { await sendErrorLog(ctx, 'Erro no toggle galeria', e); }
  });

  bot.action(/^el_galdom_(\d+)_(\d+)_(\d+)$/, async (ctx) => {
    const categoryId = parseInt(ctx.match[1]);
    const index = parseInt(ctx.match[2]);
    const variantId = parseInt(ctx.match[3]);
    const userId = ctx.from?.id?.toString();

    try {
      const isNowDominated = await collectionDb.toggleVariantDomination(userId, variantId);
      await ctx.answerCbQuery(isNowDominated ? '👑 Sprite dominado!' : '⬛ Dominação removida.', { show_alert: false });
      await renderGalleryFrame(ctx, categoryId, index, userId, false);
    } catch (error) {
      if (error.message === 'NOT_IN_COLLECTION') await ctx.answerCbQuery('❌ Você precisa ter o sprite na coleção!', { show_alert: true });
      else await sendErrorLog(ctx, 'Erro dominação galeria', error);
    }
  });
};