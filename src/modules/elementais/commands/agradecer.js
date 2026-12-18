'use strict';

const { ensureUser, ensureBotGroup } = require('../../../utils/databaseUtilsMySQL');
const catalogDb = require('../db/catalogDb');
const socialDb = require('../db/socialDb');
const collectionDb = require('../db/collectionDb'); // Importando o collectionDb para manipular a coleção
const uiService = require('../services/uiService');

// Gerenciador de estado em memória para as sessões de agradecimento múltiplo
const multiThanksSessions = new Map();

module.exports = (bot) => {

  bot.command('agradecer', async (ctx) => {
    const replyId = ctx.message?.message_id;

    try {
      if (ctx.chat.type === 'private') {
        return ctx.reply('⚠️ O comando /agradecer deve ser usado em um grupo!', { reply_to_message_id: replyId });
      }

      const repliedMsg = ctx.message?.reply_to_message;
      if (!repliedMsg) {
        return ctx.reply('⚠️ Você precisa responder a uma mensagem da pessoa que te ajudou para usar este comando!\nExemplo: Responda a mensagem dela com <code>/agradecer</code>', { parse_mode: 'HTML', reply_to_message_id: replyId });
      }

      const helperId = repliedMsg.from.id.toString();
      const helpedId = ctx.from.id.toString();
      const groupId = ctx.chat.id.toString();

      if (helperId === helpedId) {
        return ctx.reply('⚠️ Você não pode agradecer a si mesmo!', { reply_to_message_id: replyId });
      }

      if (repliedMsg.from.is_bot) {
        return ctx.reply('⚠️ Bots não precisam de agradecimentos, mas aprecio muito a intenção! 🤖', { reply_to_message_id: replyId });
      }

      await ensureUser(helpedId, 1, { first_name: ctx.from.first_name, username: ctx.from.username });
      await ensureUser(helperId, 1, { first_name: repliedMsg.from.first_name, username: repliedMsg.from.username });
      await ensureBotGroup(groupId, ctx.chat.title || 'Grupo');

      // ==========================================
      // FLUXO ÚNICO: AGRADECIMENTO COM MENU
      // Ignora parâmetros e exibe os botões
      // ==========================================
      
      // Inicializa a sessão para este usuário
      multiThanksSessions.set(helpedId, {
        helperId,
        helperName: repliedMsg.from.first_name,
        helperUsername: repliedMsg.from.username,
        groupId,
        selectedVariants: new Set()
      });

      return await renderMultiCategoryMenu(ctx, helpedId, true, replyId);

    } catch (error) {
      console.error('[ERROR] /agradecer:', error.message);
      await ctx.reply('❌ Erro ao inicializar o agradecimento. Tente novamente mais tarde.', { reply_to_message_id: replyId });
    }
  });


  // =========================================================================
  // ACTIONS DO FLUXO DO MENU MULTIPLO
  // =========================================================================

  async function renderMultiCategoryMenu(ctx, userId, isNew, replyId = null) {
    const session = multiThanksSessions.get(userId);
    if (!session) return ctx.answerCbQuery ? ctx.answerCbQuery('❌ Sessão expirada.', { show_alert: true }) : null;

    const categories = await catalogDb.getElementalCategories();
    const count = session.selectedVariants.size;

    const inline_keyboard = categories.map(c => [{
      text: `${uiService.catEmoji(c.code)} ${c.name}`,
      callback_data: `el_agr_cat_${c.id_elemental_category}_${userId}`
    }]);

    inline_keyboard.push([{ text: `✅ Encerrar (${count} selecionados)`, callback_data: `el_agr_end_${userId}` }]);
    inline_keyboard.push([{ text: '❌ Cancelar', callback_data: `el_agr_cancel_${userId}` }]);

    const text = `🤝 <b>Agradecimento para ${session.helperName}</b>\n\nEscolha a categoria dos elementais que você recebeu:`;

    if (isNew) {
      return ctx.reply(text, { parse_mode: 'HTML', reply_markup: { inline_keyboard }, reply_to_message_id: replyId });
    } else {
      return ctx.editMessageText(text, { parse_mode: 'HTML', reply_markup: { inline_keyboard } });
    }
  }

  // Clica na categoria para ver os elementais
  bot.action(/^el_agr_cat_(\d+)_(\d+)$/, async (ctx) => {
    const categoryId = parseInt(ctx.match[1]);
    const userId = ctx.match[2];

    if (ctx.from.id.toString() !== userId) return ctx.answerCbQuery('⚠️ Este menu não é seu!', { show_alert: true });
    
    const session = multiThanksSessions.get(userId);
    if (!session) return ctx.answerCbQuery('❌ Sessão expirada.', { show_alert: true });

    try {
      const [category, variants] = await Promise.all([
        catalogDb.getCategoryByCode((await catalogDb.getElementalCategories()).find(c => c.id_elemental_category === categoryId).code),
        catalogDb.getVariantsByCategory(categoryId)
      ]);

      const inline_keyboard = variants.map(v => {
        const isSelected = session.selectedVariants.has(v.id_elemental_variant);
        return [
          { text: v.sprite_name, callback_data: `noop` },
          { text: isSelected ? '✅' : '☑️', callback_data: `el_agr_tog_${v.id_elemental_variant}_${categoryId}_${userId}` }
        ];
      });

      inline_keyboard.push([{ text: '⬅️ Voltar', callback_data: `el_agr_back_${userId}` }]);
      inline_keyboard.push([{ text: `✅ Encerrar (${session.selectedVariants.size} selecionados)`, callback_data: `el_agr_end_${userId}` }]);

      const text = `${uiService.catEmoji(category.code)} <b>${category.name}</b>\n\nMarque quais sprites o(a) <b>${session.helperName}</b> te ajudou a conseguir:`;
      
      await ctx.editMessageText(text, { parse_mode: 'HTML', reply_markup: { inline_keyboard } });
      await ctx.answerCbQuery();
    } catch (e) {
      await ctx.answerCbQuery('Erro.', { show_alert: true });
    }
  });

  // Marca/Desmarca um elemental
  bot.action(/^el_agr_tog_(\d+)_(\d+)_(\d+)$/, async (ctx) => {
    const variantId = parseInt(ctx.match[1]);
    const categoryId = parseInt(ctx.match[2]);
    const userId = ctx.match[3];

    if (ctx.from.id.toString() !== userId) return ctx.answerCbQuery('⚠️ Este menu não é seu!', { show_alert: true });
    
    const session = multiThanksSessions.get(userId);
    if (!session) return ctx.answerCbQuery('❌ Sessão expirada.', { show_alert: true });

    if (session.selectedVariants.has(variantId)) {
      session.selectedVariants.delete(variantId);
    } else {
      session.selectedVariants.add(variantId);
    }

    // Recarrega a tela da categoria atual
    ctx.match[1] = categoryId; 
    ctx.match[2] = userId;
    
    try {
      const [category, variants] = await Promise.all([
        catalogDb.getCategoryByCode((await catalogDb.getElementalCategories()).find(c => c.id_elemental_category === categoryId).code),
        catalogDb.getVariantsByCategory(categoryId)
      ]);

      const inline_keyboard = variants.map(v => {
        const isSelected = session.selectedVariants.has(v.id_elemental_variant);
        return [
          { text: v.sprite_name, callback_data: `noop` },
          { text: isSelected ? '✅' : '☑️', callback_data: `el_agr_tog_${v.id_elemental_variant}_${categoryId}_${userId}` }
        ];
      });

      inline_keyboard.push([{ text: '⬅️ Voltar', callback_data: `el_agr_back_${userId}` }]);
      inline_keyboard.push([{ text: `✅ Encerrar (${session.selectedVariants.size} selecionados)`, callback_data: `el_agr_end_${userId}` }]);

      const text = `${uiService.catEmoji(category.code)} <b>${category.name}</b>\n\nMarque quais sprites o(a) <b>${session.helperName}</b> te ajudou a conseguir:`;
      await ctx.editMessageText(text, { parse_mode: 'HTML', reply_markup: { inline_keyboard } });
    } catch (e) {}
  });

  bot.action(/^el_agr_back_(\d+)$/, async (ctx) => {
    const userId = ctx.match[1];
    if (ctx.from.id.toString() !== userId) return ctx.answerCbQuery('⚠️ Este menu não é seu!', { show_alert: true });
    await renderMultiCategoryMenu(ctx, userId, false);
  });

  bot.action(/^el_agr_cancel_(\d+)$/, async (ctx) => {
    const userId = ctx.match[1];
    if (ctx.from.id.toString() !== userId) return ctx.answerCbQuery('⚠️ Este menu não é seu!', { show_alert: true });
    multiThanksSessions.delete(userId);
    await ctx.answerCbQuery('Agradecimento cancelado.');
    await ctx.deleteMessage().catch(()=>{});
  });

  bot.action(/^el_agr_end_(\d+)$/, async (ctx) => {
    const userId = ctx.match[1];
    if (ctx.from.id.toString() !== userId) return ctx.answerCbQuery('⚠️ Este menu não é seu!', { show_alert: true });
    
    const session = multiThanksSessions.get(userId);
    if (!session) return ctx.answerCbQuery('❌ Sessão expirada.', { show_alert: true });

    if (session.selectedVariants.size === 0) {
      return ctx.answerCbQuery('⚠️ Você precisa selecionar pelo menos um sprite antes de encerrar!', { show_alert: true });
    }

    try {
      await ctx.answerCbQuery('Registrando agradecimentos e atualizando sua coleção...');
      
      const variantIds = Array.from(session.selectedVariants);
      
      // 1. Registra os agradecimentos na tabela de logs sociais
      await socialDb.recordMultipleHelps(session.helperId, userId, session.groupId, variantIds);

      // 2. Adiciona os elementais marcados na coleção do usuário que foi ajudado
      let novosAdicionados = 0;
      for (const vId of variantIds) {
        // Verifica se o usuário já possui o elemental para não remover ao invés de adicionar usando a função de "toggle"
        const jaPossui = await collectionDb.hasVariantInCollection(userId, vId);
        if (!jaPossui) {
          await collectionDb.toggleVariantInCollection(userId, vId);
          novosAdicionados++;
        }
      }

      // 3. Monta a mensagem final com menção usando a preferência do helper
      const helperConfig = await socialDb.getUserElementalConfig(session.helperId);
      let mention = session.helperName;
      if (helperConfig.allow_group_mention) {
        mention = session.helperUsername ? `@${session.helperUsername}` : `<a href="tg://user?id=${session.helperId}">${session.helperName}</a>`;
      } else {
        mention = `<b>${session.helperName}</b>`;
      }

      let text = `🎉 <b>Agradecimento Registrado!</b>\n\n`;
      text += `${ctx.from.first_name} registrou que conseguiu <b>${variantIds.length} sprites</b> com a ajuda de ${mention}.\n\n`;
      
      if (novosAdicionados > 0) {
        text += `🌟 <b>${novosAdicionados} novos elementais</b> foram adicionados automaticamente à coleção de ${ctx.from.first_name}!\n\n`;
      } else {
        text += `ℹ️ <i>Todos os elementais marcados já constavam na coleção de ${ctx.from.first_name}.</i>\n\n`;
      }

      text += `Obrigado por fortalecer a comunidade! 🛡️`;
      
      await ctx.editMessageText(text, { parse_mode: 'HTML' });
      multiThanksSessions.delete(userId);

    } catch (error) {
      console.error('[ERROR] el_agr_end:', error.message);
      await ctx.answerCbQuery('❌ Erro ao registrar os agradecimentos e adicionar na coleção.', { show_alert: true });
    }
  });

};