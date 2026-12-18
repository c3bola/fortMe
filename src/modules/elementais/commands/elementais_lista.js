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

  async function sendLocalCategoryMenu(ctx, isEdit) {
    const categories = await catalogDb.getElementalCategories();
    if (categories.length === 0) return sendEphemeralOrNormalText(ctx, '❌ Nenhuma categoria.', null, isEdit);

    const inline_keyboard = categories.map(c => [{ text: `${uiService.catEmoji(c.code)} ${c.name}`, callback_data: `el_cat_${c.id_elemental_category}` }]);
    inline_keyboard.push([{ text: '🖼️ Gerar imagem da coleção', callback_data: 'el_updatemosaic' }]);
    inline_keyboard.push([ { text: '🔙 Voltar aos Modos', callback_data: 'el_mode_select' }, { text: '🗑️ Fechar', callback_data: 'el_close' } ]);

    await sendEphemeralOrNormalText(ctx, '🌟 <b>Modo Lista</b>\n\nEscolha uma categoria para explorar:', { inline_keyboard }, isEdit);
  }

  async function sendLocalSpriteList(ctx, categoryId, isEdit, userId) {
    const [categories, variants] = await Promise.all([ catalogDb.getElementalCategories(), catalogDb.getVariantsByCategory(categoryId) ]);
    const category = categories.find(c => c.id_elemental_category == categoryId);
    if (!category) return sendEphemeralOrNormalText(ctx, '❌ Categoria não encontrada.', { inline_keyboard: [[{ text: '⬅️ Categorias', callback_data: 'el_back_cat' }]] }, isEdit);

    const ownedIds = await collectionDb.getUserCollectionIds(userId);
    const dominatedIds = await collectionDb.getUserDominatedIds(userId);
    const owned = variants.filter(v => ownedIds.has(v.id_elemental_variant)).length;

    const text = `${uiService.catEmoji(category.code)} <b>${category.name}</b>\n<i>${variants.length} sprite(s) — ${owned} na sua coleção</i>\n\nToque no nome para ver a ficha, no ✅ para colecionar, ou na 👑 para dominar:`;

    const spriteButtons = variants.map(v => {
      const has = ownedIds.has(v.id_elemental_variant);
      const isDominated = dominatedIds.has(v.id_elemental_variant);
      return [
        { text: v.sprite_name, callback_data: `el_var_${v.id_elemental_variant}` },
        { text: has ? '✅' : '☑️', callback_data: `el_chk_${v.id_elemental_variant}_${categoryId}` },
        { text: has ? (isDominated ? '👑' : '➖') : '➖', callback_data: `el_dom_${v.id_elemental_variant}_${categoryId}` }
      ];
    });

    spriteButtons.push([{ text: '🖼️ Gerar imagem da coleção', callback_data: 'el_updatemosaic' }]);
    spriteButtons.push([ { text: '⬅️ Categorias', callback_data: 'el_back_cat' }, { text: '🗑️ Fechar', callback_data: 'el_close' } ]);

    await sendEphemeralOrNormalText(ctx, text, { inline_keyboard: spriteButtons }, isEdit);
  }

  bot.action('el_mode_list', async (ctx) => {
    try {
      await ctx.answerCbQuery();
      await sendLocalCategoryMenu(ctx, true);
    } catch (e) { await sendErrorLog(ctx, 'Erro ao abrir modo lista', e); }
  });

  bot.action(/^el_cat_(\d+)$/, async (ctx) => {
    const catId = parseInt(ctx.match[1]);
    const userId = ctx.from?.id?.toString();
    try {
      await ctx.answerCbQuery();
      const isPhoto = !!(ctx.callbackQuery?.message?.photo);
      if (isPhoto) {
        await deleteEphemeralOrNormal(ctx);
        await sendLocalSpriteList(ctx, catId, false, userId);
      } else {
        await sendLocalSpriteList(ctx, catId, true, userId);
      }
    } catch (e) { await sendErrorLog(ctx, 'Erro na lista', e); }
  });

  bot.action(/^el_back_cat$/, async (ctx) => {
    try {
      await ctx.answerCbQuery();
      await sendLocalCategoryMenu(ctx, true);
    } catch (e) { await sendErrorLog(ctx, 'Erro ao voltar', e); }
  });

  bot.action(/^el_chk_(\d+)_(\d+)$/, async (ctx) => {
    const varId = parseInt(ctx.match[1]);
    const catId = parseInt(ctx.match[2]);
    const userId = ctx.from?.id?.toString();
    try {
      const nowOwned = await collectionDb.toggleVariantInCollection(userId, varId);
      if (socialDb && socialDb.updateUserElementalConfig) await socialDb.updateUserElementalConfig(userId, { collection_image_id: null });
      await ctx.answerCbQuery(nowOwned ? '✅ Adicionado à coleção!' : '❌ Removido da coleção.', { show_alert: false });
      await sendLocalSpriteList(ctx, catId, true, userId);
    } catch (e) { await sendErrorLog(ctx, 'Erro ao dar check', e); }
  });

  bot.action(/^el_dom_(\d+)_(\d+)$/, async (ctx) => {
    const varId = parseInt(ctx.match[1]);
    const catId = parseInt(ctx.match[2]);
    const userId = ctx.from?.id?.toString();
    try {
      const isDominated = await collectionDb.toggleVariantDomination(userId, varId);
      await ctx.answerCbQuery(isDominated ? '👑 Sprite dominado com sucesso!' : '⬛ Marcação removida.', { show_alert: false });
      await sendLocalSpriteList(ctx, catId, true, userId);
    } catch (e) {
      if (e.message === 'NOT_IN_COLLECTION') await ctx.answerCbQuery('❌ Você precisa ter o sprite na coleção para dominá-lo!', { show_alert: true });
      else await sendErrorLog(ctx, 'Erro ao dominar', e);
    }
  });

  bot.action(/^el_var_(\d+)$/, async (ctx) => {
    const variantId = parseInt(ctx.match[1]);
    const userId = ctx.from?.id?.toString();
    try {
      await ctx.answerCbQuery();
      const [variant, owned] = await Promise.all([ catalogDb.getVariantById(variantId), collectionDb.hasVariantInCollection(userId, variantId) ]);
      if (!variant) return ctx.answerCbQuery('❌ Sprite não encontrado.', { show_alert: true });

      const caption = uiService.buildVariantCaption(variant);
      const toggleBtn = owned ? { text: '❌ Remover da coleção', callback_data: `el_toggle_${variantId}` } : { text: '✅ Tenho este sprite!', callback_data: `el_toggle_${variantId}` };
      const keyboard = { inline_keyboard: [ [toggleBtn], [{ text: `⬅️ Voltar`, callback_data: `el_cat_${variant.fk_id_category}` }] ] };
      
      const mediaId = variant.telegram_file_id || variant.file_id;
      if (mediaId) {
        await sendOrEditMedia(ctx, mediaId, caption, keyboard, true);
      } else {
        const imagePath = variant.image ? path.join(IMAGES_BASE, 'elementais', path.basename(variant.image)) : null;
        if (imagePath && fs.existsSync(imagePath)) {
          await sendOrEditMedia(ctx, { source: fs.createReadStream(imagePath) }, caption, keyboard, true);
        } else {
          await deleteEphemeralOrNormal(ctx);
          await sendEphemeralOrNormalText(ctx, caption + '\n\n⚠️ <i>Imagem indisponível.</i>', keyboard, false);
        }
      }
    } catch (e) { await sendErrorLog(ctx, 'Erro na ficha visual', e); }
  });

  bot.action(/^el_toggle_(\d+)$/, async (ctx) => {
    const varId = parseInt(ctx.match[1]);
    const userId = ctx.from?.id?.toString();
    try {
      const variant = await catalogDb.getVariantById(varId);
      const nowOwned = await collectionDb.toggleVariantInCollection(userId, varId);
      if (socialDb && socialDb.updateUserElementalConfig) await socialDb.updateUserElementalConfig(userId, { collection_image_id: null });

      const promptKb = { inline_keyboard: [[ { text: '✅ Sim, gerar agora', callback_data: `el_updatemosaic` }, { text: '❌ Deixar para depois', callback_data: `el_ignoraremosaic` } ]]};
      const promptText = '🔄 <b>Sua coleção mudou!</b>\nDeseja gerar a imagem atualizada?';
      
      if (ctx.chat.type !== 'private') await ctx.telegram.callApi('sendMessage', { chat_id: ctx.chat.id, receiver_user_id: userId, text: promptText, parse_mode: 'HTML', reply_markup: promptKb });
      else await ctx.reply(promptText, { parse_mode: 'HTML', reply_markup: promptKb });

      await ctx.answerCbQuery(nowOwned ? `✅ Adicionado!` : `❌ Removido.`, { show_alert: false });

      const caption = uiService.buildVariantCaption(variant);
      const toggleBtn = nowOwned ? { text: '❌ Remover da coleção', callback_data: `el_toggle_${varId}` } : { text: '✅ Tenho este sprite!', callback_data: `el_toggle_${varId}` };
      const keyboard = { inline_keyboard: [ [toggleBtn], [{ text: `⬅️ Voltar`, callback_data: `el_cat_${variant.fk_id_category}` }] ] };

      const mediaId = variant.telegram_file_id || variant.file_id;
      if (mediaId) {
        await sendOrEditMedia(ctx, mediaId, caption, keyboard, false);
      } else {
        const imagePath = variant.image ? path.join(IMAGES_BASE, 'elementais', path.basename(variant.image)) : null;
        if (imagePath && fs.existsSync(imagePath)) await sendOrEditMedia(ctx, { source: fs.createReadStream(imagePath) }, caption, keyboard, false);
      }
    } catch (e) { await sendErrorLog(ctx, 'Erro no toggle ficha', e); }
  });
};