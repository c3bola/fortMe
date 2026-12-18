'use strict';

const path = require('path');
const fs = require('fs');

const { ensureUser } = require('../../../utils/databaseUtilsMySQL');
const catalogDb = require('../db/catalogDb');
const collectionDb = require('../db/collectionDb');
const socialDb = require('../db/socialDb');

const imageService = require('../services/imageService');
const uiService = require('../services/uiService');
const { sendErrorLog } = require('../../../utils/logger'); 

// ─── HELPERS PARTILHADOS ─────────────────────────────────────────────────────

async function deleteEphemeralOrNormal(ctx) {
  const ephemeralId = ctx.callbackQuery?.message?.ephemeral_message_id;
  if (ephemeralId) {
    return ctx.telegram.callApi('deleteEphemeralMessage', {
      chat_id: ctx.chat.id,
      receiver_user_id: ctx.from.id,
      ephemeral_message_id: ephemeralId
    }).catch(() => {});
  }
  return ctx.deleteMessage().catch(() => {});
}

async function sendEphemeralOrNormalText(ctx, text, keyboard, isEdit, replyId = null) {
  const isGroup = ctx.chat?.type !== 'private';
  const ephemeralId = ctx.callbackQuery?.message?.ephemeral_message_id;
  const userId = ctx.from.id;

  if (isGroup) {
    if (isEdit && ephemeralId) {
      return ctx.telegram.callApi('editEphemeralMessageText', {
        chat_id: ctx.chat.id,
        receiver_user_id: userId,
        ephemeral_message_id: ephemeralId,
        text,
        parse_mode: 'HTML',
        reply_markup: keyboard
      }).catch(() => {});
    } else {
      return ctx.telegram.callApi('sendMessage', {
        chat_id: ctx.chat.id,
        receiver_user_id: userId,
        text: text,
        parse_mode: 'HTML',
        reply_markup: keyboard
      }).catch(err => console.error('[ERROR] sendMessage efêmera:', err.message));
    }
  } else {
    if (isEdit) {
      return ctx.editMessageText(text, { parse_mode: 'HTML', reply_markup: keyboard }).catch(() => {});
    } else {
      return ctx.reply(text, { parse_mode: 'HTML', reply_markup: keyboard, ...(replyId && { reply_to_message_id: replyId }) });
    }
  }
}

async function sendOrEditMedia(ctx, mediaPayload, caption, keyboard, isNewMessage) {
  const isGroup = ctx.chat?.type !== 'private';
  const userId = ctx.from.id;

  if (isGroup) {
    if (!isNewMessage) await deleteEphemeralOrNormal(ctx);
    return ctx.telegram.sendPhoto(ctx.chat.id, mediaPayload, {
      receiver_user_id: userId,
      caption,
      parse_mode: 'HTML',
      reply_markup: keyboard
    }).catch(err => console.error('[ERROR] sendPhoto efêmera:', err.message));
  } else {
    if (isNewMessage) {
      await ctx.deleteMessage().catch(() => {});
      return ctx.replyWithPhoto(mediaPayload, { caption, parse_mode: 'HTML', reply_markup: keyboard });
    } else {
      return ctx.editMessageMedia(
        { type: 'photo', media: mediaPayload, caption: caption, parse_mode: 'HTML' },
        { reply_markup: keyboard }
      ).catch(() => {});
    }
  }
}

// ─── ROTEADOR PRINCIPAL ──────────────────────────────────────────────────────

module.exports = (bot) => {

  const helpers = { deleteEphemeralOrNormal, sendEphemeralOrNormalText, sendOrEditMedia };

  // 1. Regista as Rotas Especializadas
  require('./elementais_lista')(bot, helpers);
  require('./elementais_galeria')(bot, helpers);
  require('./elementais_sprite')(bot, helpers);

  // 2. Controlos Globais Básicos
  bot.action('el_close', async (ctx) => { await deleteEphemeralOrNormal(ctx); });
  bot.action('noop', async (ctx) => { await ctx.answerCbQuery().catch(()=>{}); });

  // 3. Menu Principal (A Porta de Entrada)
  async function handleCatalogCommand(ctx) {
    try {
      if (ctx.chat.type !== 'private') {
        try { await ctx.deleteMessage(); } catch (_) {}
      }

      await ensureUser(ctx.from.id.toString(), 1, {
        first_name: ctx.from.first_name,
        last_name: ctx.from.last_name,
        username: ctx.from.username,
      });

      const keyboard = {
        inline_keyboard: [
          [{ text: '📝 Ver como Lista (Múltipla Seleção)', callback_data: 'el_mode_list' }],
          [{ text: '🖼️ Ver como Galeria (Detalhes & Imagens)', callback_data: 'el_mode_gal' }],
          [{ text: '👾 Ver por Elemental', callback_data: 'el_mode_spr' }],
          [{ text: '🗑️ Fechar', callback_data: 'el_close' }]
        ]
      };

      const mention = `<a href="tg://user?id=${ctx.from.id}">${ctx.from.first_name}</a>`;
      const promptText = `👤 ${mention}\n\n<b>Como você quer explorar seus Elementais?</b>`;

      await sendEphemeralOrNormalText(ctx, promptText, keyboard, false);
      
    } catch (error) {
      console.error('[ERROR] Elementais comando:', error);
      await sendErrorLog(ctx, 'Falha no comando /elementais', error);
    }
  }

  bot.command(['elementais', 'sprites'], handleCatalogCommand);

  bot.action('el_mode_select', async (ctx) => {
    try {
      await ctx.answerCbQuery();
      const keyboard = {
        inline_keyboard: [
          [{ text: '📝 Ver como Lista (Múltipla Seleção)', callback_data: 'el_mode_list' }],
          [{ text: '🖼️ Ver como Galeria (Detalhes & Imagens)', callback_data: 'el_mode_gal' }],
          [{ text: '👾 Ver por Personagem (Ver apenas o elemental)', callback_data: 'el_mode_spr' }],
          [{ text: '🗑️ Fechar', callback_data: 'el_close' }]
        ]
      };
      
      const mention = `<a href="tg://user?id=${ctx.from.id}">${ctx.from.first_name}</a>`;
      const promptText = `👤 ${mention}\n\n<b>Como você quer explorar seus Elementais?</b>`;

      const isPhoto = !!(ctx.callbackQuery?.message?.photo);
      if (isPhoto) {
        await deleteEphemeralOrNormal(ctx);
        await sendEphemeralOrNormalText(ctx, promptText, keyboard, false);
      } else {
        await sendEphemeralOrNormalText(ctx, promptText, keyboard, true);
      }
    } catch (error) {
      await sendErrorLog(ctx, 'Erro ao voltar para seleção de modo', error);
    }
  });

  // 4. Ações Globais: Atualizar o Mosaico
  bot.action('el_updatemosaic', async (ctx) => {
    try {
      await ctx.answerCbQuery('Processando sua coleção completa...');
      await deleteEphemeralOrNormal(ctx);
      
      const userIdStr = ctx.from?.id?.toString();
      const userName = ctx.from?.first_name || 'Colecionador';
      const mosaicPath = await imageService.generateCollectionMosaic(userIdStr);
      
      if (mosaicPath && fs.existsSync(mosaicPath)) {
        const [categories, ownedIds] = await Promise.all([
          catalogDb.getElementalCategories(), collectionDb.getUserCollectionIds(userIdStr)
        ]);

        const categoryLines = [];
        let totalFiltrado = 0;

        for (const cat of categories) {
          const variants = await catalogDb.getVariantsByCategory(cat.id_elemental_category);
          const owned = variants.filter(v => ownedIds.has(v.id_elemental_variant)).length;
          const total = variants.length;
          const bar = uiService.buildProgressBar(owned, total);
          categoryLines.push(`${uiService.catEmoji(cat.code)} <b>${cat.name}</b>  ${bar}  <i>${owned}/${total}</i>`);
          totalFiltrado += owned;
        }

        const textLegenda = `📦 <b>Coleção de ${userName}</b>\n\n${categoryLines.join('\n')}\n\n<i>Total exibido: ${totalFiltrado} sprite(s).</i>`;
        const replyOptions = { parse_mode: 'HTML', caption: textLegenda };
        const isDocument = fs.statSync(mosaicPath).size > 10 * 1024 * 1024;
        
        let sentMsg;
        if (isDocument) {
          sentMsg = await ctx.replyWithDocument({ source: fs.createReadStream(mosaicPath), filename: `colecao_${userIdStr}.jpg` }, replyOptions);
        } else {
          sentMsg = await ctx.replyWithPhoto({ source: fs.createReadStream(mosaicPath) }, replyOptions);
        }
        
        if (sentMsg?.photo && socialDb && socialDb.updateUserElementalConfig) {
          const uploadedFileId = sentMsg.photo[sentMsg.photo.length - 1].file_id;
          await socialDb.updateUserElementalConfig(userIdStr, { collection_image_id: uploadedFileId });
        }
        fs.unlinkSync(mosaicPath);
      }
    } catch (e) {
      await sendErrorLog(ctx, 'Erro ao atualizar mosaico completo', e);
    }
  });

  bot.action('el_ignoraremosaic', async (ctx) => {
    try {
      await ctx.answerCbQuery('Sem problemas! Veja a coleção atualizada com /colecao depois.');
      await deleteEphemeralOrNormal(ctx);
    } catch (_) {}
  });

};